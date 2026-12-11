#!/usr/bin/env bash
# Registry guard: keep private package-registry details out of this repository.
#
# Fails when:
#   1. a package-lock.json resolves any package from somewhere other than
#      https://registry.npmjs.org/, a GitHub git URL, or a local file: path
#   2. an .npmrc sets anything other than registry=https://registry.npmjs.org/
#   3. a package.json sets publishConfig.registry, or names a dependency, override or
#      resolution by a URL outside the public registry or GitHub
#   4. an installed node_modules (its .package-lock.json) holds a package resolved from
#      outside the public registry, or npm's effective config here points a registry or a
#      scope at another host (a scoped ~/.npmrc entry beats the project .npmrc)
#   5. (hooks only) a staged change matches a pattern in the local, untracked
#      deny-list at ${GIT_DENYLIST:-$HOME/.config/git/denylist}
#      (one extended regex per line, matched case-insensitively; # comments)
#
# Usage:
#   scripts/check-registry.sh            check every tracked file (CI)
#   scripts/check-registry.sh --staged   check the staged version of files (pre-commit)
#   scripts/check-registry.sh --message <file>   check a commit message (commit-msg)
#   scripts/check-registry.sh --installed        check node_modules and npm config only
#
# Checks 1-3 run on tracked (or staged) files; check 4 runs in every mode but --message, on
# whatever is installed in this checkout, and is skipped where nothing is installed (CI).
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

while IFS= read -r f; do
  [ -n "$f" ] || continue
  case "$f" in
    package-lock.json | */package-lock.json)
      bad=$(read_file "$f" | grep -oE '"resolved": *"[^"]*"' |
        grep -vE '"resolved": *"(https://registry\.npmjs\.org/|git\+(ssh://git@|https://)github\.com/|file:)' || true)
      if [ -n "$bad" ]; then
        echo "registry guard: $f resolves packages outside $allowed:" >&2
        printf '%s\n' "$bad" | sed 's/^/  /' | head -5 >&2
        echo "  Regenerate it with: npm install --registry=$allowed" >&2
        status=1
      fi
      ;;
    package.json | */package.json)
      bad=$(read_file "$f" | node -e '
        // GitHub git specs: git+ssh:// and ssh:// (with / or the scp-style :), git+https://,
        // git://, and GitHub tarball URLs. The host must end at the / or :, so a look-alike
        // github.com.example host does not pass.
        const allowed = new RegExp("^(https://registry\\.npmjs\\.org/" +
          "|(git\\+)?ssh://git@github\\.com[:/]" +
          "|git(\\+https)?://github\\.com/" +
          "|https://(codeload\\.)?github\\.com/)", "i");
        const pkg = JSON.parse(require("fs").readFileSync(0, "utf8"));
        const out = [];
        // publishConfig may name a registry for every package or per scope (@x:registry).
        // Scoped keys are counted, not printed: the scope may name a private organisation.
        let scoped = 0;
        for (const [k, v] of Object.entries(pkg.publishConfig || {})) {
          if (!/(^|:)registry$/.test(k) || v === "https://registry.npmjs.org/") continue;
          if (k === "registry") out.push("publishConfig.registry");
          else scoped++;
        }
        if (scoped) out.push("publishConfig: " + scoped + " scoped registry entr" + (scoped === 1 ? "y" : "ies"));
        const walk = (where, v) => {
          if (typeof v === "string") {
            if (/^(https?|git\+https?|git\+ssh|git|ssh):/i.test(v) && !allowed.test(v)) out.push(where);
          } else if (v && typeof v === "object") {
            for (const [k, x] of Object.entries(v)) walk(where + "." + k, x);
          }
        };
        for (const key of ["dependencies", "devDependencies", "optionalDependencies",
                           "peerDependencies", "bundleDependencies", "overrides", "resolutions"])
          walk(key, pkg[key]);
        console.log(out.join("\n"));')
      if [ -n "$bad" ]; then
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
    bad=$(grep -oE '"resolved": *"[^"]*"' "$lock" |
      grep -vE '"resolved": *"(https://registry\.npmjs\.org/|git\+(ssh://git@|https://)github\.com/|file:)' || true)
    if [ -n "$bad" ]; then
      echo "registry guard: ${lock#"$root"/} lists packages installed from outside $allowed" >&2
      echo "  Reinstall with: npm ci --registry=$allowed" >&2
      status=1
    fi
  done < <(find "$root" -maxdepth 4 -path '*/node_modules/.package-lock.json' \
             -not -path '*/node_modules/*/node_modules/*' 2>/dev/null)
  # Only key names are printed: the values may name a private host.
  if [ -f "$root/package.json" ] && command -v npm >/dev/null 2>&1; then
    bad=$(cd "$root" && npm config ls --json 2>/dev/null | node -e '
      const c = JSON.parse(require("fs").readFileSync(0, "utf8") || "{}");
      for (const [k, v] of Object.entries(c))
        if (/(^|:)registry$/.test(k) && v !== "https://registry.npmjs.org/") console.log(k);' || true)
    if [ -n "$bad" ]; then
      echo "registry guard: npm's effective config here uses a registry other than $allowed for:" >&2
      printf '%s\n' "$bad" | sed 's/^/  /' >&2
      echo "  Set registry=$allowed in the project .npmrc and remove the scoped entries." >&2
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
