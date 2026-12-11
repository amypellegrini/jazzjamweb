#!/usr/bin/env bash
# Registry guard: keep private package-registry details out of this repository.
#
# Fails when:
#   1. a package-lock.json resolves any package from somewhere other than
#      https://registry.npmjs.org/, a GitHub git URL, a local file: path, or a workspace link
#   2. an .npmrc sets anything other than registry=https://registry.npmjs.org/
#   3. a package.json sets a publishConfig registry (plain or @scope:registry) outside the
#      public registry, or names a dependency, override or resolution by a URL outside the
#      public registry or GitHub
#   4. an installed node_modules (its .package-lock.json) holds a package resolved from
#      outside the public registry, or npm's effective config here points a registry or a
#      scope at another host (a scoped ~/.npmrc entry beats the project .npmrc)
#   5. (hooks only) a staged change matches a pattern in the local, untracked
#      deny-list at ${GIT_DENYLIST:-$HOME/.config/git/denylist}
#      (one extended regex per line, matched case-insensitively; # comments)
#
# A package.json or lockfile that is not a JSON object fails too. Checks 1-4 print where a
# problem is (file, key path, config level), never a registry URL or a scoped registry key.
#
# Usage:
#   scripts/check-registry.sh            check every tracked file (CI)
#   scripts/check-registry.sh --staged   check the staged version of files (pre-commit)
#   scripts/check-registry.sh --message <file>   check a commit message (commit-msg)
#   scripts/check-registry.sh --installed        check node_modules and npm config only
#
# Checks 1-3 run on tracked (or staged) files. Check 4 runs in every mode but --message: its
# node_modules half finds nothing to check where nothing is installed (the CI guard job), while
# its npm-config half always runs, against the runner's own npm config in CI.
set -euo pipefail

mode="${1:-all}"
allowed='https://registry.npmjs.org/'
status=0

list_files() {
  if [ "$mode" = "--message" ] || [ "$mode" = "--installed" ]; then
    return 0 # a message gets only the deny-list; --installed checks no tracked files
  elif [ "$mode" = "--staged" ]; then
    git diff --cached --name-only --diff-filter=ACMR
  else
    git ls-files
  fi
}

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
#   the / or :, so a look-alike github.com.example host does not pass.
#   isPublicRegistry: a registry setting naming the public registry, in any case, with or without
#   the trailing slash.
js_lib='
const allowedUrl = (s) => new RegExp("^(https://registry\\.npmjs\\.org/" +
  "|(git\\+)?ssh://git@github\\.com[:/]" +
  "|git(\\+https)?://github\\.com/" +
  "|https://(codeload\\.)?github\\.com/)", "i").test(s);
const isPublicRegistry = (s) =>
  String(s).trim().replace(/\/+$/, "").toLowerCase() === "https://registry.npmjs.org";
const hasScheme = (s) => /^[a-z][a-z0-9+.-]*:|^\/\//i.test(s);
const readJson = () => {
  let v;
  try { v = JSON.parse(require("fs").readFileSync(0, "utf8")); } catch {}
  if (v && typeof v === "object" && !Array.isArray(v)) return v;
  console.log("!invalid"); process.exit(0);
};
'

# Reads a package-lock.json (or node_modules/.package-lock.json) on stdin and prints the path of
# every entry resolved outside the allowed sources; URLs are not printed. Accepted: allowedUrl,
# file: paths, and workspace links (link: true with a relative path and no scheme).
lock_outside_registry() {
  node -e "$js_lib"'
    const out = [];
    const walk = (where, v) => {
      if (!v || typeof v !== "object") return;
      const r = v.resolved;
      if (typeof r === "string" && !(allowedUrl(r) || /^file:/i.test(r) ||
          (v.link === true && !hasScheme(r)))) out.push(where);
      for (const [k, x] of Object.entries(v)) if (x && typeof x === "object") walk(k, x);
    };
    walk("(root)", readJson());
    console.log(out.join("\n"));'
}

while IFS= read -r f; do
  [ -n "$f" ] || continue
  case "$f" in
    package-lock.json | */package-lock.json)
      bad=$(read_file "$f" | lock_outside_registry)
      if invalid_json "$bad" "$f"; then
        :
      elif [ -n "$bad" ]; then
        echo "registry guard: $f resolves packages outside $allowed:" >&2
        printf '%s\n' "$bad" | sed 's/^/  /' | head -5 >&2
        echo "  Regenerate it with: npm install --registry=$allowed" >&2
        status=1
      fi
      ;;
    package.json | */package.json)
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
            if (/^(https?|git\+https?|git\+ssh|git|ssh):/i.test(v) && !allowedUrl(v)) out.push(where);
          } else if (v && typeof v === "object") {
            for (const [k, x] of Object.entries(v)) walk(where + "." + k, x);
          }
        };
        for (const key of ["dependencies", "devDependencies", "optionalDependencies",
                           "peerDependencies", "bundleDependencies", "overrides", "resolutions"])
          walk(key, pkg[key]);
        console.log(out.join("\n"));')
      if invalid_json "$bad" "$f"; then
        :
      elif [ -n "$bad" ]; then
        echo "registry guard: $f points at a registry outside $allowed:" >&2
        printf '%s\n' "$bad" | sed 's/^/  /' | head -5 >&2
        status=1
      fi
      ;;
    .npmrc | */.npmrc)
      bad=$(read_file "$f" | grep -vE '^[[:space:]]*(#.*)?$' | grep -vxF "registry=$allowed" || true)
      if [ -n "$bad" ]; then
        echo "registry guard: $f may only contain registry=$allowed" >&2
        status=1
      fi
      ;;
  esac
done < <(list_files)

# 4. What is installed here, and where npm would fetch from.
if [ "$mode" != "--message" ]; then
  root=$(git rev-parse --show-toplevel)
  while IFS= read -r lock; do
    bad=$(lock_outside_registry < "$lock")
    if invalid_json "$bad" "${lock#"$root"/}"; then
      :
    elif [ -n "$bad" ]; then
      echo "registry guard: ${lock#"$root"/} lists packages installed from outside $allowed" >&2
      echo "  Reinstall with: npm ci --registry=$allowed" >&2
      status=1
    fi
  done < <(find "$root" -maxdepth 4 -path '*/node_modules/.package-lock.json' \
             -not -path '*/node_modules/*/node_modules/*' 2>/dev/null)
  # Neither values nor scoped key names are printed: a value may name a private host and a scope
  # a private organisation. The decision uses the effective config (--json); the plain listing
  # only attributes each key to the config level that sets it (user, project, env, ...).
  # It runs from the repo root whether or not a package.json is there: the user, global and env
  # levels apply to every npm run in this checkout. It is never skipped silently.
  if ! command -v npm >/dev/null 2>&1; then
    echo "registry guard: npm not found, so npm's effective config was not checked" >&2
  elif ! cfg_json=$(cd "$root" && npm config ls --json 2>/dev/null); then
    echo "registry guard: could not read npm's effective config (npm config ls failed)" >&2
    status=1
  else
    cfg_text=$(cd "$root" && npm config ls 2>/dev/null || true)
    bad=$(CFG_JSON="$cfg_json" CFG_TEXT="$cfg_text" node -e "$js_lib"'
      let c;
      try { c = JSON.parse(process.env.CFG_JSON); } catch { console.log("!invalid"); process.exit(0); }
      const level = {};
      let cur = "unknown";
      for (const line of (process.env.CFG_TEXT || "").split("\n")) {
        const h = line.match(/^; "([^"]+)" config from/);
        if (h) cur = h[1];
        const m = line.match(/^"?([^";=\s][^"=\s]*)"? = /);
        if (m) level[m[1]] = cur;
      }
      const scoped = new Map();
      for (const [k, v] of Object.entries(c)) {
        if (!/(^|:)registry$/.test(k) || isPublicRegistry(v)) continue;
        const at = (level[k] || "unknown") + " config";
        if (k === "registry") console.log("registry (" + at + ")");
        else scoped.set(at, (scoped.get(at) || 0) + 1);
      }
      for (const [at, n] of scoped)
        console.log(n + " scoped registry entr" + (n === 1 ? "y" : "ies") + " (" + at + ")");')
    if invalid_json "$bad" "npm's effective config"; then
      :
    elif [ -n "$bad" ]; then
      echo "registry guard: npm's effective config here uses a registry other than $allowed:" >&2
      printf '%s\n' "$bad" | sed 's/^/  /' >&2
      if printf '%s\n' "$bad" | grep -q '^registry '; then
        echo "  Set registry=$allowed at the level named, or in the project .npmrc." >&2
      fi
      if printf '%s\n' "$bad" | grep -q 'scoped'; then
        echo "  Scoped (@scope:registry) entries cannot be overridden from this repo, since the" >&2
        echo "  project .npmrc may only hold the registry= line. Remove them at the level named" >&2
        echo "  (user config: ~/.npmrc, or the file NPM_CONFIG_USERCONFIG names)." >&2
      fi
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
