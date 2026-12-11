#!/usr/bin/env bash
# Registry guard: keep private package-registry details out of this repository.
#
# Fails when:
#   1. a package-lock.json or npm-shrinkwrap.json resolves any package from somewhere other than
#      https://registry.npmjs.org/, a GitHub git URL, a local file: path, or a workspace link
#      (resolved fields, and v1 version/from fields); or a yarn.lock or pnpm-lock.yaml has a
#      resolved, tarball, registry or repo URL outside those. The yarn and pnpm lockfiles are
#      scanned line by line, not parsed, so only those keys are covered; yarn's own mirror
#      (registry.yarnpkg.com) counts as outside, and .yarnrc / .yarnrc.yml / pnpm settings
#      files are not checked.
#   2. an .npmrc sets anything other than registry=https://registry.npmjs.org/ (comments, blank
#      lines, CRLF, spaces around =, quotes and a missing trailing slash are tolerated)
#   3. a package.json sets a publishConfig registry (plain or @scope:registry) outside the
#      public registry, or gives a dependency, override or resolution a spec that is not on the
#      allow-list (specAllowed below): a non-GitHub git host or hosted-git shortcut (gitlab:,
#      bitbucket:) fails in any form, as does any URL outside the public registry or GitHub
#   4. an installed node_modules (its .package-lock.json) of this repo's own packages (the
#      root's, and the one next to each tracked package.json at any depth, unless git ignores
#      that directory) holds a package resolved from outside the public registry or a link out
#      of the repo, or npm's effective config here points a registry or a
#      scope at another host (a scoped ~/.npmrc entry beats the project's registry= line for
#      that scope)
#   5. (hooks only) a staged change matches a pattern in the local, untracked
#      deny-list at ${GIT_DENYLIST:-$HOME/.config/git/denylist}
#      (one extended regex per line, matched case-insensitively; # comments)
#
# A package.json or lockfile that is not a JSON object fails too. Checks 1-4 print where a
# problem is (file, key path, config level), never a registry URL or a scoped registry key; a
# scope in a printed path or key is shown as @…/ (node_modules/@…/a, dependencies.@…/a).
#
# Usage:
#   scripts/check-registry.sh            check every tracked file (CI)
#   scripts/check-registry.sh --staged   check the staged version of files (pre-commit)
#   scripts/check-registry.sh --message <file>   check a commit message (commit-msg)
#   scripts/check-registry.sh --installed        check node_modules and npm config only
#
# Checks 1-3 run on tracked (or staged) files. Check 4 runs in every mode but --message: its
# node_modules half finds nothing to check where nothing is installed (the CI guard job), while
# its npm-config half always runs, against the runner's own npm config in CI. Without npm on
# PATH that half cannot run: CI and --installed then fail; --staged only says so.
set -euo pipefail

mode="${1:-all}"
allowed='https://registry.npmjs.org/'
status=0

# NUL-delimited, so git never C-quotes a path (it does for non-ASCII bytes, which would then
# match no pattern below and be skipped).
list_files() {
  if [ "$mode" = "--message" ] || [ "$mode" = "--installed" ]; then
    return 0 # a message gets only the deny-list; --installed checks no tracked files
  elif [ "$mode" = "--staged" ]; then
    git diff --cached --name-only -z --diff-filter=ACMR
  else
    git ls-files -z
  fi
}

# The same redaction for file paths, which can hold a scope directory too.
ellipsis=$(printf '\342\200\246')
redact() { printf '%s' "$1" | LC_ALL=C sed "s#@[^/]*/#@$ellipsis/#g"; }

read_file() {
  if [ "$mode" = "--staged" ]; then git show ":$1"; else cat "$1"; fi
}

# The node checks print !invalid when their input is not JSON. Fail closed, naming only the file:
# a parser error would quote the offending source line.
invalid_json() { # <bad> <label>
  [ "$1" = "!invalid" ] || return 1
  echo "registry guard: $2 is not a valid JSON object, so it could not be checked" >&2
  status=1
}

# JavaScript shared by every check that runs under node, so the sources they accept cannot drift.
#   allowedUrl: the public registry, or a GitHub git spec in any form npm accepts
#   (git+ssh:// and ssh:// with / or the scp-style :, git+https://, git://, and GitHub tarball
#   URLs). Schemes and hosts match case-insensitively, as npm treats them; the host must end at
#   the / (or, for ssh, at a :port or scp path with no @ before the next /), so neither a
#   look-alike github.com.example host nor a github.com:22@other.host userinfo trick passes.
#   isPublicRegistry: a registry setting naming the public registry, in any case, with or without
#   the trailing slash.
#   specAllowed: an allow-list of what a dependency spec may be: a semver range, version or
#   dist-tag (no : / @ #, so no host); an npm: alias whose target is one of those; a local path
#   (file:, link:, portal:, workspace:, ./, ../, ~/, /) with no host; a "$name" override
#   reference; a GitHub shortcut (github:owner/repo, gist:id, bare owner/repo, whose owner is a
#   valid GitHub name); an scp-style git@github.com:owner/repo; or an allowedUrl. Anything else,
#   such as gitlab:, bitbucket:, ftp://, git+file:// or another host in any form, fails.
js_lib='
const allowedUrl = (s) => new RegExp("^(https://registry\\.npmjs\\.org/" +
  "|(git\\+)?ssh://git@github\\.com(:[^@/\\s]*)?/" +
  "|git(\\+https)?://github\\.com/" +
  "|https://(codeload\\.)?github\\.com/)", "i").test(s);
const isPublicRegistry = (s) =>
  String(s).trim().replace(/\/+$/, "").toLowerCase() === "https://registry.npmjs.org";
// A scope may name a private organisation: every location printed shows @…/ in its place.
const redact = (s) => String(s).replace(/@[^\/]*\//g, "@\u2026/");
const hasScheme = (s) => /^[a-z][a-z0-9+.-]*:|^\/\//i.test(s);
const registrySpec = (s) => /^[\w.!~*()^<>=|+\s-]*$/.test(s);
const PKG_NAME = /^(@[a-z0-9][\w.~-]*\/)?[a-z0-9][\w.~-]*$/i;
const localRest = (r) => /^\/\/(localhost)?\//i.test(r) ||
  (!/^[\/\\]{2}/.test(r) && !/^[a-z][a-z0-9+.-]+:/i.test(r));
const localSpec = (s) => {
  const m = /^(file|link|portal|workspace):([\s\S]*)$/i.exec(s);
  if (m) return localRest(m[2]);
  return /^(\.|~\/|[\/\\](?![\/\\])|[a-z]:[\/\\](?![\/\\]))/i.test(s);
};
const githubShortcut = (s) =>
  /^((github:)?[a-z0-9-]+\/[\w.-]+|gist:([a-z0-9-]+\/)?[a-z0-9]+)(#.*)?$/i.test(s) ||
  /^git@github\.com:[^@\/\s]+\//i.test(s);
const specAllowed = (raw) => {
  const s = String(raw).trim();
  if (registrySpec(s) || localSpec(s) || githubShortcut(s) || allowedUrl(s)) return true;
  if (/^\$(@[^\s\/:@]+\/)?[^\s\/:@]+$/.test(s)) return true;
  const alias = /^npm:([\s\S]*)$/i.exec(s);
  if (!alias) return false;
  const at = alias[1].indexOf("@", 1);
  const name = at < 0 ? alias[1] : alias[1].slice(0, at);
  return PKG_NAME.test(name) && registrySpec(at < 0 ? "" : alias[1].slice(at + 1));
};
const readJson = () => {
  let v;
  try { v = JSON.parse(require("fs").readFileSync(0, "utf8")); } catch {}
  if (v && typeof v === "object" && !Array.isArray(v)) return v;
  console.log("!invalid"); process.exit(0);
};
'

# Reads a package-lock.json (or node_modules/.package-lock.json) on stdin and prints the location
# of every entry resolved outside the allowed sources; URLs are not printed. Accepted: allowedUrl,
# file: paths, and workspace links (link: true with a relative path, no scheme, that stays inside
# the repo; LOCK_BASE is the lockfile's project directory relative to the repo root). The lockfile
# is walked by its structure, so only an entry's own resolved field is read: each entry of
# "packages" (v2, v3) and each entry of the nested "dependencies" tree (v1, v2), never the
# dependency maps inside an entry, where a package may be named "resolved". Tree entries also have
# their version and from checked against specAllowed.
lock_outside_registry() {
  node -e "$js_lib"'
    const lock = readJson();
    const out = [];
    // A link is a path relative to the lockfile\x27s project (LOCK_BASE, from the repo root): it
    // may not be absolute or lead out of the repo.
    const path = require("path").posix;
    const base = process.env.LOCK_BASE || ".";
    const linkOk = (r) => {
      if (hasScheme(r) || /^[\/\\]/.test(r)) return false;
      const to = path.normalize(path.join(base, r.replace(/\\/g, "/")));
      return to !== ".." && !to.startsWith("../");
    };
    const entryOk = (v) => {
      const r = v.resolved;
      return typeof r !== "string" || allowedUrl(r) || /^file:/i.test(r) ||
        (v.link === true && linkOk(r));
    };
    // A v1 tree entry may carry its source in version (a URL, git spec or alias) or in from
    // (a spec, or name@spec), not only in resolved.
    const sourceOk = (v) => {
      if (typeof v.version === "string" && !specAllowed(v.version)) return false;
      if (typeof v.from !== "string" || specAllowed(v.from)) return true;
      const m = /^((?:@[^\/@\s]+\/)?[^\/@\s:]+)@([\s\S]*)$/.exec(v.from);
      return Boolean(m && specAllowed(m[2]));
    };
    const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
    if (isObj(lock.packages))
      for (const [k, v] of Object.entries(lock.packages))
        if (isObj(v) && !entryOk(v)) out.push(k === "" ? "(root)" : k);
    const tree = (where, deps) => {
      if (!isObj(deps)) return;
      for (const [name, v] of Object.entries(deps)) {
        if (!isObj(v)) continue;
        if (!entryOk(v) || !sourceOk(v)) out.push(where + name);
        tree(where + name + ".dependencies.", v.dependencies);
      }
    };
    tree("dependencies.", lock.dependencies);
    console.log(out.map(redact).join("\n"));'
}

while IFS= read -r -d '' f; do
  [ -n "$f" ] || continue
  case "$f" in
    package-lock.json | */package-lock.json | npm-shrinkwrap.json | */npm-shrinkwrap.json) kind=lock ;;
    yarn.lock | */yarn.lock | pnpm-lock.yaml | */pnpm-lock.yaml) kind=textlock ;;
    package.json | */package.json) kind=package ;;
    .npmrc | */.npmrc) kind=npmrc ;;
    *) continue ;;
  esac
  shown=$(redact "$f")
  # Tracked but deleted without git rm, or outside a sparse checkout: say so, check the rest.
  if [ "$mode" != "--staged" ] && [ ! -f "$f" ]; then
    echo "registry guard: $shown is tracked but missing from the working tree, so it was not checked" >&2
    status=1
    continue
  fi
  case "$kind" in
    lock)
      bad=$(read_file "$f" | LOCK_BASE=$(dirname "$f") lock_outside_registry)
      if invalid_json "$bad" "$shown"; then
        :
      elif [ -n "$bad" ]; then
        echo "registry guard: $shown resolves packages outside $allowed:" >&2
        printf '%s\n' "$bad" | sed 's/^/  /' | head -5 >&2
        echo "  Regenerate it with: npm install --registry=$allowed" >&2
        status=1
      fi
      ;;
    textlock)
      # Not parsed: a line-based scan of the URLs after resolved, tarball, registry and repo keys
      # (yarn v1 "resolved", pnpm "resolution: {tarball: ...}" and "repo:" for git, "registry:").
      bad=$(read_file "$f" | node -e "$js_lib"'
        const text = require("fs").readFileSync(0, "utf8");
        const out = [];
        const key = /(?:^|[\s{,"\x27])(resolved|tarball|registry|repo)["\x27]?\s*:?\s*["\x27]?([^"\x27\s,}]+)/g;
        text.split(/\r?\n/).forEach((line, i) => {
          for (const m of line.matchAll(key))
            if (!(allowedUrl(m[2]) || /^(file|link):/i.test(m[2]))) { out.push("line " + (i + 1)); break; }
        });
        console.log(out.join("\n"));')
      if [ -n "$bad" ]; then
        echo "registry guard: $shown resolves packages outside $allowed:" >&2
        printf '%s\n' "$bad" | sed 's/^/  /' | head -5 >&2
        status=1
      fi
      ;;
    package)
      bad=$(read_file "$f" | node -e "$js_lib"'
        const pkg = readJson();
        const out = [];
        // publishConfig may name a registry for every package or per scope (@x:registry).
        // Scoped keys are counted, not printed: the scope may name a private organisation.
        let scoped = 0;
        for (const [k, v] of Object.entries(pkg.publishConfig || {})) {
          if (!/(^|:)registry$/.test(k) || isPublicRegistry(v)) continue;
          if (k === "registry") out.push("publishConfig.registry");
          else scoped++;
        }
        if (scoped) out.push("publishConfig: " + scoped + " scoped registry entr" + (scoped === 1 ? "y" : "ies"));
        const walk = (where, v) => {
          if (typeof v === "string") {
            if (!specAllowed(v)) out.push(where);
          } else if (v && typeof v === "object") {
            for (const [k, x] of Object.entries(v)) walk(where + "." + k, x);
          }
        };
        for (const key of ["dependencies", "devDependencies", "optionalDependencies",
                           "peerDependencies", "overrides", "resolutions"])
          walk(key, pkg[key]);
        // bundleDependencies lists package names, not specs.
        for (const key of ["bundleDependencies", "bundledDependencies"])
          if (Array.isArray(pkg[key]))
            pkg[key].forEach((n, i) => { if (!PKG_NAME.test(String(n))) out.push(key + "." + i); });
        console.log(out.map(redact).join("\n"));')
      if invalid_json "$bad" "$shown"; then
        :
      elif [ -n "$bad" ]; then
        echo "registry guard: $shown points at a registry outside $allowed:" >&2
        printf '%s\n' "$bad" | sed 's/^/  /' | head -5 >&2
        status=1
      fi
      ;;
    npmrc)
      # Read as npm reads it (CRLF, ; and # comments, blank lines, spaces around =, quoted
      # values, with or without the trailing slash); any key but registry, or a registry other
      # than the public one, fails. Only line numbers are printed.
      bad=$(read_file "$f" | node -e "$js_lib"'
        const text = require("fs").readFileSync(0, "utf8");
        const out = [];
        text.split(/\r?\n/).forEach((raw, i) => {
          const line = raw.trim();
          if (line === "" || /^[;#]/.test(line)) return;
          const m = /^registry\s*=\s*(.*)$/.exec(line);
          const value = m && m[1].replace(/^(["\x27])(.*)\1$/, "$2");
          if (!m || !isPublicRegistry(value)) out.push(i + 1);
        });
        if (out.length) console.log("line" + (out.length > 1 ? "s " : " ") + out.join(", "));')
      if [ -n "$bad" ]; then
        echo "registry guard: $shown may only contain registry=$allowed ($bad)" >&2
        status=1
      fi
      ;;
  esac
done < <(list_files)

# The repo root and the directory of each tracked package.json outside node_modules, NUL-delimited.
own_package_dirs() {
  printf '.\0'
  git -C "$1" ls-files -z | while IFS= read -r -d '' f; do
    case "$f" in
      node_modules/* | */node_modules/*) ;;
      */package.json) printf '%s\0' "${f%/package.json}" ;;
    esac
  done
}

# 4. What is installed here, and where npm would fetch from.
if [ "$mode" != "--message" ]; then
  root=$(git rev-parse --show-toplevel)
  # The node_modules of this repo's own packages: the root's, and the one next to each tracked
  # package.json at any depth, unless git ignores that directory. An untracked or ignored
  # checkout nested in the tree is not this repo's install.
  while IFS= read -r -d '' dir; do
    if [ "$dir" = . ]; then lock="$root/node_modules/.package-lock.json"
    else lock="$root/$dir/node_modules/.package-lock.json"; fi
    [ -f "$lock" ] || continue
    if [ "$dir" != "." ] && git -C "$root" check-ignore -q --no-index "$dir/"; then continue; fi
    bad=$(LOCK_BASE="$dir" lock_outside_registry < "$lock")
    shown=$(redact "${lock#"$root"/}")
    if invalid_json "$bad" "$shown"; then
      :
    elif [ -n "$bad" ]; then
      echo "registry guard: $shown lists packages installed from outside $allowed" >&2
      echo "  Reinstall with: npm ci --registry=$allowed" >&2
      status=1
    fi
  done < <(own_package_dirs "$root")
  # Neither values nor scoped key names are printed: a value may name a private host and a scope
  # a private organisation. The decision uses the effective config (--json); the plain listing
  # only attributes each key to the config level that sets it (user, project, env, ...).
  # It runs from the repo root whether or not a package.json is there: the user, global and env
  # levels apply to every npm run in this checkout. It is never skipped silently.
  # Without npm the config check cannot run. CI and --installed exist to run it, so they fail
  # closed; pre-commit still checked the staged files, and no npm here means no npm config can
  # have shaped them, so it only notes the gap.
  if ! command -v npm >/dev/null 2>&1; then
    if [ "$mode" = "--staged" ]; then
      echo "registry guard: npm not found, so npm's effective config was not checked" >&2
    else
      echo "registry guard: npm not found, so npm's effective config could not be checked" >&2
      status=1
    fi
  elif ! cfg_json=$(cd "$root" && npm config ls --json 2>/dev/null); then
    echo "registry guard: could not read npm's effective config (npm config ls failed)" >&2
    status=1
  else
    cfg_text=$(cd "$root" && npm config ls 2>/dev/null || true)
    # Prints each finding, then a hint for each level found that names a fix working at that
    # level: the environment outranks every .npmrc, the project .npmrc outranks the user,
    # global and builtin ones, and no level's registry= line overrides a scoped entry.
    bad=$(CFG_JSON="$cfg_json" CFG_TEXT="$cfg_text" ALLOWED="$allowed" node -e "$js_lib"'
      let c;
      try { c = JSON.parse(process.env.CFG_JSON); } catch { console.log("!invalid"); process.exit(0); }
      const allowed = process.env.ALLOWED;
      const level = {};
      let cur = "unknown";
      for (const line of (process.env.CFG_TEXT || "").split("\n")) {
        const h = line.match(/^; "([^"]+)" config from/);
        if (h) cur = h[1];
        const m = line.match(/^"?([^";=\s][^"=\s]*)"? = /);
        if (m) level[m[1]] = cur;
      }
      const plain = [];
      const scoped = new Map();
      for (const [k, v] of Object.entries(c)) {
        if (!/(^|:)registry$/.test(k) || isPublicRegistry(v)) continue;
        const at = level[k] || "unknown";
        if (k === "registry") plain.push(at);
        else scoped.set(at, (scoped.get(at) || 0) + 1);
      }
      const where = {
        user: "the user config (~/.npmrc, or the file NPM_CONFIG_USERCONFIG names)",
        global: "the global config ($PREFIX/etc/npmrc, or the file NPM_CONFIG_GLOBALCONFIG names)",
        builtin: "the builtin config (the npmrc in npm\u2019s own install directory)",
      };
      const lines = [];
      for (const at of plain) lines.push("  registry (" + at + " config)");
      for (const [at, n] of scoped)
        lines.push("  " + n + " scoped registry entr" + (n === 1 ? "y" : "ies") + " (" + at + " config)");
      for (const at of plain) {
        if (at === "env") lines.push("  Unset npm_config_registry (or set it to " + allowed + "): the environment outranks every .npmrc.");
        else if (at === "project") lines.push("  Set registry=" + allowed + " in the project .npmrc.");
        else if (where[at]) lines.push("  Set registry=" + allowed + " in " + where[at] + ", or in the project .npmrc, which outranks it.");
        else lines.push("  Set registry=" + allowed + " at the level named.");
      }
      for (const at of scoped.keys()) {
        if (at === "env") lines.push("  Unset the npm_config_@scope:registry variables: the environment outranks every .npmrc.");
        else if (at === "project") lines.push("  Remove the scoped (@scope:registry) entries from the project .npmrc, which may only hold the registry= line.");
        else lines.push("  Remove the scoped (@scope:registry) entries from " + (where[at] || "the level named") +
          ". The project .npmrc cannot override them: its registry= line does not apply to a scope with its own registry, and it may hold nothing else.");
      }
      console.log(lines.join("\n"));')
    if invalid_json "$bad" "npm's effective config"; then
      :
    elif [ -n "$bad" ]; then
      echo "registry guard: npm's effective config here uses a registry other than $allowed:" >&2
      printf '%s\n' "$bad" >&2
      status=1
    fi
  fi
fi

denylist="${GIT_DENYLIST:-$HOME/.config/git/denylist}"
if [ "$mode" != "all" ] && [ "$mode" != "--installed" ] && [ -f "$denylist" ]; then
  patterns=$(grep -vE '^[[:space:]]*(#.*)?$' "$denylist" || true)
  if [ -n "$patterns" ]; then
    if [ "$mode" = "--message" ]; then
      text=$(grep -v "^#" "$2" || true)
      what="the commit message"
    else
      text=$(git diff --cached -U0 --no-color | grep -E '^\+' || true)
      what="staged changes"
    fi
    hits=$(printf '%s\n' "$text" | grep -iEf <(printf '%s\n' "$patterns") || true)
    if [ -n "$hits" ]; then
      echo "registry guard: deny-listed text found in $what ($denylist):" >&2
      printf '%s\n' "$hits" | cut -c1-160 | head -5 | sed 's/^/  /' >&2
      status=1
    fi
  fi
fi

exit "$status"
