import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { mkdtemp, mkdir, writeFile, rm, readdir, symlink, chmod } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

// Fixture-driven tests for scripts/check-registry.sh. Each case builds a throwaway Git repo in
// the OS temp dir, stages its files, and runs the real script there. Nothing touches the
// network or this machine's npm config: HOME, the user and global npmrc, and the deny-list are
// all pointed into the fixture, inherited npm_config_* variables are dropped, npm's builtin
// config is replaced by an empty one (see isolatedNpm), and a package.json above each fixture
// repo stops npm's project-root search there.
// REGISTRY_GUARD_BASH picks the shell (default /bin/bash, which is bash 3.2 on macOS).
// REGISTRY_GUARD_SCRIPT runs another copy of the script (used to prove the tests bite).

const run = promisify(execFile);
const script =
  process.env.REGISTRY_GUARD_SCRIPT ||
  path.join(import.meta.dirname, "../../scripts/check-registry.sh");
const bash = process.env.REGISTRY_GUARD_BASH || "/bin/bash";

// Placeholders only: never a real private host or scope.
const PRIVATE = "https://npm.private.example";
const SCOPE = "@acme";
const PUBLIC = "https://registry.npmjs.org";
// Nothing the fixtures use to stand for a private host, scope or secret may reach stderr.
const LEAK = /npm\.private\.example|git\.private\.example|acme|LEAKMARKER/i;

const baseEnv = Object.fromEntries(
  Object.entries(process.env).filter(
    ([k]) => !/^npm_config_/i.test(k) && !/^GIT_(DIR|INDEX_FILE|WORK_TREE)$/.test(k),
  ),
);

const onPath = (name) => {
  for (const dir of (process.env.PATH || "").split(path.delimiter)) {
    const file = path.join(dir, name);
    if (dir && existsSync(file)) return file;
  }
  throw new Error(`${name} is not on PATH`);
};

// Shared by every case, removed after the run.
const shared = await mkdtemp(path.join(tmpdir(), "registry-guard-shared-"));
after(() => rm(shared, { recursive: true, force: true }));

// npm reads a "builtin" config from <npm root>/npmrc, and no setting redirects it. This builds a
// copy of npm's root out of symlinks, without that file, and puts an npm on PATH that runs it with
// --preserve-symlinks, so npm resolves its root (and the builtin npmrc) inside the copy.
async function isolatedNpm() {
  const root = path.dirname(path.dirname(realpathSync(onPath("npm"))));
  if (!existsSync(path.join(root, "bin", "npm-cli.js"))) throw new Error(`no npm-cli.js in ${root}`);
  const copy = path.join(shared, "npm");
  await mkdir(copy);
  for (const entry of await readdir(root)) {
    if (entry !== "npmrc") await symlink(path.join(root, entry), path.join(copy, entry));
  }
  const bin = path.join(shared, "bin");
  await mkdir(bin);
  const cli = path.join(copy, "bin", "npm-cli.js");
  await writeFile(
    path.join(bin, "npm"),
    `#!/bin/sh\nexec "${process.execPath}" --preserve-symlinks --preserve-symlinks-main "${cli}" "$@"\n`,
  );
  await chmod(path.join(bin, "npm"), 0o755);
  return `${bin}${path.delimiter}${process.env.PATH}`;
}
const PATH = await isolatedNpm();

// A PATH with node, git and the tools the script uses, but no npm.
async function pathWithoutNpm() {
  const bin = path.join(shared, "no-npm-bin");
  await mkdir(bin);
  await symlink(process.execPath, path.join(bin, "node"));
  for (const tool of ["git", "cat", "sed", "grep", "head", "cut", "find", "tr", "dirname", "sort"]) {
    await symlink(onPath(tool), path.join(bin, tool));
  }
  return bin;
}
const NO_NPM_PATH = await pathWithoutNpm();

/**
 * Build a fixture repo. If building it fails, its directory is removed before the error is thrown.
 * @param {object} spec
 * @param {Record<string, unknown>} [spec.files] tracked (staged) files; objects are JSON-encoded
 * @param {Record<string, unknown>} [spec.untracked] files written but not staged (node_modules)
 * @param {string} [spec.userNpmrc] contents of the user-level npmrc
 * @param {string} [spec.denylist] contents of the deny-list (absent when undefined)
 * @param {Record<string, string>} [spec.env] extra environment for the script
 */
async function fixture({ files = {}, untracked = {}, userNpmrc = "", denylist, env: extra = {} } = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), "registry-guard-"));
  try {
    return await build(dir, { files, untracked, userNpmrc, denylist, extra });
  } catch (err) {
    await rm(dir, { recursive: true, force: true });
    throw err;
  }
}

async function build(dir, { files, untracked, userNpmrc, denylist, extra }) {
  const repo = path.join(dir, "repo");
  const home = path.join(dir, "home");
  await mkdir(repo);
  await mkdir(home);
  // npm walks up from the repo looking for a project root; stop it here, inside the fixture.
  await writeFile(path.join(dir, "package.json"), "{}\n");
  const write = async (rel, content) => {
    const file = path.join(repo, rel);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, typeof content === "string" ? content : JSON.stringify(content, null, 2));
  };
  for (const [rel, content] of Object.entries(files)) await write(rel, content);
  for (const [rel, content] of Object.entries(untracked)) await write(rel, content);
  await writeFile(path.join(home, "user.npmrc"), userNpmrc);
  await writeFile(path.join(home, "global.npmrc"), "");
  if (denylist !== undefined) await writeFile(path.join(home, "denylist"), denylist);
  const env = {
    ...baseEnv,
    PATH,
    HOME: home,
    NPM_CONFIG_USERCONFIG: path.join(home, "user.npmrc"),
    NPM_CONFIG_GLOBALCONFIG: path.join(home, "global.npmrc"),
    GIT_DENYLIST: path.join(home, "denylist"),
    GIT_CONFIG_GLOBAL: path.join(home, "gitconfig"),
    GIT_CONFIG_NOSYSTEM: "1",
    ...extra,
  };
  await run("git", ["init", "-q"], { cwd: repo, env });
  const tracked = Object.keys(files);
  if (tracked.length) await run("git", ["add", "-f", "--", ...tracked], { cwd: repo, env });
  return {
    repo,
    home,
    env,
    git: (...args) => run("git", args, { cwd: repo, env }),
    async check(...args) {
      try {
        const { stderr } = await run(bash, [script, ...args.filter(Boolean)], { cwd: repo, env });
        return { code: 0, stderr };
      } catch (err) {
        if (typeof err.code !== "number") throw err;
        return { code: err.code, stderr: err.stderr };
      }
    },
    cleanup: () => rm(dir, { recursive: true, force: true }),
  };
}

// Runs fn against a fixture and always removes it.
async function withFixture(spec, fn) {
  const repo = await fixture(spec);
  try {
    return await fn(repo);
  } finally {
    await repo.cleanup();
  }
}

const pkg = (extra = {}) => ({ name: "fixture", version: "1.0.0", ...extra });
const lock = (packages) => ({
  name: "fixture",
  version: "1.0.0",
  lockfileVersion: 3,
  requires: true,
  packages: { "": { name: "fixture", version: "1.0.0" }, ...packages },
});
const fromRegistry = (name, host = PUBLIC) => ({
  version: "1.0.0",
  resolved: `${host}/${name}/-/${name}-1.0.0.tgz`,
  integrity: "sha512-AAAA",
});

// Tracked-file cases run in the CI mode (no argument) and the pre-commit mode (--staged).
const FILE_MODES = [undefined, "--staged"];

const fileCases = [
  // Existing behaviour
  ["a clean repo passes", 0, {
    "package.json": pkg({ dependencies: { a: "^1.0.0" } }),
    "package-lock.json": lock({ "node_modules/a": fromRegistry("a") }),
    ".npmrc": `registry=${PUBLIC}/\n`,
  }],
  ["publishConfig.registry outside the public registry fails", 1, {
    "package.json": pkg({ publishConfig: { registry: `${PRIVATE}/` } }),
  }],
  ["a tarball dependency on a private host fails", 1, {
    "package.json": pkg({ dependencies: { a: `${PRIVATE}/a/-/a-1.0.0.tgz` } }),
  }],
  ["a nested override pointing at a private host fails", 1, {
    "package.json": pkg({ overrides: { a: { b: `${PRIVATE}/b/-/b-1.0.0.tgz` } } }),
  }],
  ["a GitHub git+https dependency passes", 0, {
    "package.json": pkg({ dependencies: { cli: "git+https://github.com/npm/cli.git#v1.0.27" } }),
  }],
  ["a lockfile resolving from a private host fails", 1, {
    "package-lock.json": lock({ "node_modules/a": fromRegistry("a", PRIVATE) }),
  }],
  ["an .npmrc with anything but the public registry fails", 1, {
    ".npmrc": `registry=${PUBLIC}/\n${SCOPE}:registry=${PRIVATE}/\n`,
  }],
  // Scoped registries inside publishConfig
  ["a scoped publishConfig registry fails", 1, {
    "package.json": pkg({ publishConfig: { [`${SCOPE}:registry`]: `${PRIVATE}/` } }),
  }],
  // URL schemes and hosts are case-insensitive
  ["an upper-case HTTPS tarball on a private host fails", 1, {
    "package.json": pkg({ dependencies: { a: "HTTPS://npm.private.example/a/-/a-1.0.0.tgz" } }),
  }],
  ["an upper-case public registry tarball passes", 0, {
    "package.json": pkg({ dependencies: { a: "HTTPS://REGISTRY.NPMJS.ORG/a/-/a-1.0.0.tgz" } }),
  }],
  // Every GitHub git spec form is allowed; other hosts are not
  ["GitHub git specs in every form pass", 0, {
    "package.json": pkg({
      dependencies: {
        a: "git+ssh://git@github.com:npm/cli.git#v1.0.27",
        b: "git://github.com/npm/cli.git",
        c: "ssh://git@github.com/npm/cli.git",
        d: "git+ssh://git@github.com/npm/cli.git",
        e: "https://codeload.github.com/npm/cli/tar.gz/v1.0.27",
      },
    }),
  }],
  ["a git+ssh spec on another host fails", 1, {
    "package.json": pkg({ dependencies: { a: "git+ssh://git@git.private.example:team/a.git" } }),
  }],
  ["an ssh spec on a look-alike GitHub host fails", 1, {
    "package.json": pkg({ dependencies: { a: "ssh://git@github.com.private.example/team/a.git" } }),
  }],
  // npm workspaces write link entries without a file: prefix
  ["a workspace link entry in package-lock.json passes", 0, {
    "package.json": pkg({ workspaces: ["pkgs/*"] }),
    "package-lock.json": lock({
      "node_modules/w": { resolved: "pkgs/w", link: true },
      "pkgs/w": { version: "1.0.0" },
    }),
  }],
  ["a link entry does not excuse a private URL", 1, {
    "package-lock.json": lock({
      "node_modules/w": { resolved: `${PRIVATE}/w/-/w-1.0.0.tgz`, link: true },
    }),
  }],
  ["an upper-case private lockfile URL fails", 1, {
    "package-lock.json": lock({ "node_modules/a": fromRegistry("a", "HTTPS://npm.private.example") }),
  }],
  // The public registry is the public registry with or without a trailing slash
  ["publishConfig.registry without a trailing slash passes", 0, {
    "package.json": pkg({ publishConfig: { registry: PUBLIC } }),
  }],
  // Dependency specs are an allow-list: registry specs, npm aliases to them, local paths,
  // GitHub shortcuts, and URLs on the public registry or GitHub. Anything else carrying a host
  // fails, whatever its scheme.
  ...[
    "gitlab:team/a",
    "bitbucket:team/a",
    "git+ftp://npm.private.example/a.git",
    "git+file://git.private.example/a.git",
    "ftp://npm.private.example/a.tgz",
    "git@git.private.example:team/a.git",
    "  https://npm.private.example/a/-/a-1.0.0.tgz",
    "git+ssh://git@github.com:22@npm.private.example/team/a.git",
    "ssh://git@github.com:22@npm.private.example/team/a.git",
    "https://registry.npmjs.org@npm.private.example/a/-/a-1.0.0.tgz",
    "https://github.com.private.example/team/a",
    "file://npm.private.example/a.tgz",
    "//npm.private.example/a.tgz",
    "npm.private.example/team",
    "github:npm.private.example/team",
    "npm:a@https://npm.private.example/a/-/a-1.0.0.tgz",
    "npm:@acme/a@git+ssh://git@git.private.example/a.git",
    "npm:https://npm.private.example/a.tgz",
  ].map((spec) => [`the dependency spec ${JSON.stringify(spec)} fails`, 1, {
    "package.json": pkg({ dependencies: { a: spec } }),
  }, /^ {2}dependencies\.a$/m]),
  ["a non-GitHub hosted-git shortcut in a nested override fails", 1, {
    "package.json": pkg({ overrides: { a: { b: "gitlab:team/b" } } }),
  }, /^ {2}overrides\.a\.b$/m],
  ["a bundled dependency that is not a package name fails", 1, {
    "package.json": pkg({ bundleDependencies: ["a", `${PRIVATE}/b.tgz`] }),
  }, /^ {2}bundleDependencies\.1$/m],
  ["every registry, alias, local and GitHub spec form passes", 0, {
    "package.json": pkg({
      dependencies: {
        a1: "latest", a2: "next", a3: "^1 || ~2", a4: ">=1 <2", a5: "1.x", a6: "*", a7: "",
        a8: "v1.2.3", a9: "1.0.0-beta.1", a10: "=1.0.0", a11: "~1.2.3-rc.1+build.5",
        b1: "npm:@scope/pkg@^1", b2: "npm:lodash", b3: "npm:lodash@latest", b4: "npm:Legacy_Name@1.0.0",
        c1: "file:../local", c2: "file:pkgs/a.tgz", c3: "link:../x", c4: "workspace:*",
        c5: "workspace:^", c6: "./local", c7: "../local", c8: "~/local", c9: "/abs/path",
        c10: "file:///abs/path", c11: "portal:../p",
        d1: "github:npm/cli", d2: "github:npm/cli#v1.0.0", d3: "npm/cli", d4: "npm/cli#semver:^1",
        d5: "gist:11081aaa281", d6: "git@github.com:npm/cli.git", d7: "GitHub:npm/cli",
        e1: `${PUBLIC}/a/-/a-1.0.0.tgz`, e2: "https://github.com/npm/cli/archive/v1.tar.gz",
        e3: "https://codeload.github.com/npm/cli/tar.gz/v1.0.27",
        e4: "git+ssh://git@github.com:npm/cli.git#v1.0.27", e5: "git+ssh://git@github.com:22/npm/cli.git",
        e6: "  git+https://github.com/npm/cli.git",
      },
      overrides: { a: "$a", b: { ".": "1.0.0", c: "$@scope/c" } },
      bundleDependencies: ["a1", "@scope/b"],
    }),
  }],
  ["bundleDependencies: true passes", 0, {
    "package.json": pkg({ bundleDependencies: true }),
  }],
  // The tracked .npmrc is parsed the way npm reads it, but may still only set the public registry
  ...[
    ["without a trailing slash", `registry=${PUBLIC}\n`],
    ["with spaces around =", `registry = ${PUBLIC}/\n`],
    ["with CRLF line endings", `registry=${PUBLIC}/\r\n`],
    ["with comment and blank lines", `; managed\n# public only\n\n  \nregistry=${PUBLIC}/\n`],
    ["with a double-quoted value", `registry="${PUBLIC}/"\n`],
    ["with a single-quoted value", `registry='${PUBLIC}/'\n`],
    ["with an upper-case host", "registry=HTTPS://REGISTRY.NPMJS.ORG/\n"],
  ].map(([how, text]) => [`an .npmrc naming the public registry ${how} passes`, 0, {
    "package.json": pkg(),
    ".npmrc": text,
  }]),
  ...[
    ["a scoped registry", `${SCOPE}:registry=${PRIVATE}/\r\n`],
    ["an auth token", `registry=${PUBLIC}/\r\n//npm.private.example/:_authToken=LEAKMARKER\r\n`],
    ["an environment variable", "registry=${NPM_REGISTRY}\n"],
    ["another registry", `registry = "${PRIVATE}/"\n`],
    ["a look-alike host", `registry=${PUBLIC}.private.example/\n`],
    ["another key", "always-auth = true\n"],
  ].map(([what, text]) => [`an .npmrc with ${what} fails`, 1, {
    "package.json": pkg(),
    ".npmrc": text,
  }, /registry guard: \.npmrc may only contain registry=/]),
  // Only an entry's own resolved field is a resolved URL: a dependency named "resolved" is not
  ["a dependency named resolved in the lockfile root entry passes", 0, {
    "package-lock.json": {
      ...lock({ "node_modules/resolved": fromRegistry("resolved") }),
      packages: {
        "": { name: "fixture", version: "1.0.0", dependencies: { resolved: "^1.0.0" } },
        "node_modules/resolved": fromRegistry("resolved"),
        "node_modules/b": { ...fromRegistry("b"), dependencies: { resolved: "^1.0.0" } },
      },
    },
  }],
  ["a dependency named resolved in a lockfile v1 tree passes", 0, {
    "package-lock.json": {
      name: "fixture", version: "1.0.0", lockfileVersion: 1,
      dependencies: {
        resolved: fromRegistry("resolved"),
        b: { ...fromRegistry("b"), requires: { resolved: "^1.0.0" } },
      },
    },
  }],
  // Lockfile v1 entries name their source in version or from, not only in resolved
  ...[
    ["a URL in version", { a: { version: `${PRIVATE}/a/-/a-1.0.0.tgz` } }, "dependencies\\.a"],
    ["a non-GitHub shortcut in from", { a: { version: "1.0.0", from: "gitlab:team/a" } }, "dependencies\\.a"],
    ["a name@URL from", { a: { version: "1.0.0", from: "a@git+ssh://git@git.private.example/a.git" } }, "dependencies\\.a"],
    ["a nested URL in version", {
      b: { ...fromRegistry("b"), dependencies: { c: { version: `${PRIVATE}/c.tgz` } } },
    }, "dependencies\\.b\\.dependencies\\.c"],
  ].map(([what, dependencies, where]) => [`a lockfile v1 entry with ${what} fails`, 1, {
    "package-lock.json": { name: "fixture", version: "1.0.0", lockfileVersion: 1, dependencies },
  }, new RegExp(`^ {2}${where}$`, "m")]),
  ["lockfile v1 versions and froms on the allowed sources pass", 0, {
    "package-lock.json": {
      name: "fixture", version: "1.0.0", lockfileVersion: 1,
      dependencies: {
        a: fromRegistry("a"),
        b: { version: "github:npm/cli#0123abc", from: "github:npm/cli" },
        c: { version: "git+ssh://git@github.com/npm/cli.git#0123abc", from: "c@git+ssh://git@github.com/npm/cli.git" },
        d: { version: "file:../d" },
        e: { version: "npm:lodash@4.17.21", resolved: `${PUBLIC}/lodash/-/lodash-4.17.21.tgz` },
        f: { version: "git+https://github.com/npm/cli.git#0123abc", from: "git+https://github.com/npm/cli.git" },
        g: { version: "1.0.0", from: `${SCOPE}/g@^1.0.0` },
      },
    },
  }],
  // npm-shrinkwrap.json is a package-lock.json under another name
  ["an npm-shrinkwrap.json resolving from a private host fails", 1, {
    "npm-shrinkwrap.json": lock({ "node_modules/a": fromRegistry("a", PRIVATE) }),
  }, /npm-shrinkwrap\.json resolves packages outside/],
  ["a public npm-shrinkwrap.json passes", 0, {
    "npm-shrinkwrap.json": lock({ "node_modules/a": fromRegistry("a") }),
  }],
  // yarn.lock and pnpm-lock.yaml: a line-based scan of their resolved/tarball/registry/repo URLs
  ["a yarn.lock resolving from a private host fails", 1, {
    "yarn.lock": `a@^1.0.0:\n  version "1.0.0"\n  resolved "${PRIVATE}/a/-/a-1.0.0.tgz#abc"\n`,
  }, /yarn\.lock resolves packages outside[^\n]*\n {2}line 3$/m],
  ["a public yarn.lock passes", 0, {
    "yarn.lock": `a@^1.0.0:\n  version "1.0.0"\n  resolved "${PUBLIC}/a/-/a-1.0.0.tgz#abc"\n` +
      `cli@npm/cli:\n  resolved "https://codeload.github.com/npm/cli/tar.gz/0123abc"\n`,
  }],
  ["a pnpm-lock.yaml with a private tarball fails", 1, {
    "app/pnpm-lock.yaml": `packages:\n  a@1.0.0:\n    resolution: {integrity: sha512-AAAA, tarball: ${PRIVATE}/a.tgz}\n`,
  }, /app\/pnpm-lock\.yaml resolves packages outside[^\n]*\n {2}line 3$/m],
  ["a pnpm-lock.yaml with a private registry setting fails", 1, {
    "pnpm-lock.yaml": `settings:\n  registry: ${PRIVATE}/\n`,
  }, /pnpm-lock\.yaml resolves packages outside/],
  ["a pnpm-lock.yaml with a git repo on another host fails", 1, {
    "pnpm-lock.yaml": "packages:\n  a@1.0.0:\n    resolution: {commit: abc, repo: https://git.private.example/a.git, type: git}\n",
  }, /pnpm-lock\.yaml resolves packages outside/],
  ["a public pnpm-lock.yaml passes", 0, {
    "pnpm-lock.yaml": "lockfileVersion: '9.0'\npackages:\n  a@1.0.0:\n    resolution: {integrity: sha512-AAAA}\n" +
      `  b@1.0.0:\n    resolution: {tarball: ${PUBLIC}/b/-/b-1.0.0.tgz}\n` +
      "  c@1.0.0:\n    resolution: {commit: abc, repo: https://github.com/npm/cli.git, type: git}\n" +
      "  d@file:d:\n    resolution: {directory: d, type: directory}\n",
  }],
  ["a lockfile link escaping the repo fails", 1, {
    "app/package-lock.json": lock({ "node_modules/w": { resolved: "../../w", link: true } }),
  }, /app\/package-lock\.json resolves packages[^\n]*\n {2}node_modules\/w$/m],
  ["a lockfile link to a sibling inside the repo passes", 0, {
    "app/package-lock.json": lock({ "node_modules/w": { resolved: "../shared/w", link: true } }),
  }],
  // Paths git would C-quote (non-ASCII bytes) or that hold spaces are still checked
  ["a private lockfile under a non-ASCII directory fails", 1, {
    "café/package-lock.json": lock({ "node_modules/a": fromRegistry("a", PRIVATE) }),
  }, /café\/package-lock\.json resolves packages/],
  ["a private package.json under a non-ASCII directory fails", 1, {
    "café/package.json": pkg({ dependencies: { a: `${PRIVATE}/a.tgz` } }),
  }, /café\/package\.json points at/],
  ["an .npmrc under a non-ASCII directory with another key fails", 1, {
    "café/.npmrc": "always-auth=true\n",
  }, /café\/\.npmrc may only contain/],
  ["a private package.json under a directory with spaces fails", 1, {
    "my app/package.json": pkg({ dependencies: { a: `${PRIVATE}/a.tgz` } }),
  }, /my app\/package\.json points at/],
  // Scope names are redacted wherever a failing entry is located
  ["a scoped lockfile entry is located without naming its scope", 1, {
    "package-lock.json": lock({ [`node_modules/${SCOPE}/a`]: fromRegistry(`${SCOPE}/a`, PRIVATE) }),
  }, /^ {2}node_modules\/@…\/a$/m],
  ["a scoped dependency is located without naming its scope", 1, {
    "package.json": pkg({ dependencies: { [`${SCOPE}/a`]: "git@git.private.example:team/a.git" } }),
  }, /^ {2}dependencies\.@…\/a$/m],
  ["a scoped override is located without naming its scope", 1, {
    "package.json": pkg({ overrides: { [`${SCOPE}/a`]: { [`${SCOPE}/b`]: "gitlab:team/b" } } }),
  }, /^ {2}overrides\.@…\/a\.@…\/b$/m],
  ["a file under a scoped directory is named without the scope", 1, {
    [`packages/${SCOPE}/a/package.json`]: pkg({ dependencies: { a: `${PRIVATE}/a.tgz` } }),
  }, /packages\/@…\/a\/package\.json points at/],
  // Unparsable JSON fails closed without echoing the file
  ["an unparsable package.json fails", 1, {
    "package.json": '{ "name": "fixture", "token": "LEAKMARKER" ',
  }],
  ["an unparsable package-lock.json fails", 1, {
    "package-lock.json": '{ "lockfileVersion": 3, "token": "LEAKMARKER" ',
  }],
];

const installedCases = [
  ["a public installed tree passes", 0, {
    untracked: { "node_modules/.package-lock.json": lock({ "node_modules/a": fromRegistry("a") }) },
  }],
  ["a private installed tree fails", 1, {
    untracked: {
      "node_modules/.package-lock.json": lock({ "node_modules/a": fromRegistry("a", PRIVATE) }),
    },
  }],
  ["a private scoped installed package fails without naming its scope", 1, {
    untracked: {
      "node_modules/.package-lock.json": lock({ [`node_modules/${SCOPE}/a`]: fromRegistry(`${SCOPE}/a`, PRIVATE) }),
    },
  }],
  ["a scoped user registry fails", 1, {
    userNpmrc: `${SCOPE}:registry=${PRIVATE}/\n`,
  }],
  // npm workspaces
  ["an installed workspace link passes", 0, {
    untracked: {
      "node_modules/.package-lock.json": lock({ "node_modules/w": { resolved: "pkgs/w", link: true } }),
    },
  }],
  // The installed scan covers the node_modules next to each tracked package.json, at any depth,
  // and nothing else
  ["a private install next to a deeply nested tracked package fails", 1, {
    files: { "package.json": pkg(), "a/b/c/d/e/package.json": pkg() },
    untracked: {
      "a/b/c/d/e/node_modules/.package-lock.json": lock({ "node_modules/x": fromRegistry("x", PRIVATE) }),
    },
  }],
  ["a private install in an untracked nested checkout is not this repo's", 0, {
    untracked: {
      "vendor/other/package.json": pkg(),
      "vendor/other/node_modules/.package-lock.json": lock({ "node_modules/x": fromRegistry("x", PRIVATE) }),
    },
  }],
  ["a private install under an ignored directory is skipped", 0, {
    files: { "package.json": pkg(), ".gitignore": "build/\n", "build/package.json": pkg() },
    untracked: {
      "build/node_modules/.package-lock.json": lock({ "node_modules/x": fromRegistry("x", PRIVATE) }),
    },
  }],
  // Workspace links must stay inside the repo
  ...[
    ["an absolute path", "/srv/w"],
    ["a path escaping the repo", "../w"],
    ["a path escaping the repo through a subdirectory", "pkgs/../../w"],
    ["a Windows absolute path", "C:\\w"],
  ].map(([what, resolved]) => [`an installed link to ${what} fails`, 1, {
    untracked: { "node_modules/.package-lock.json": lock({ "node_modules/w": { resolved, link: true } }) },
  }]),
  ["an installed link from a nested package to a sibling inside the repo passes", 0, {
    files: { "package.json": pkg(), "app/package.json": pkg() },
    untracked: {
      "app/node_modules/.package-lock.json": lock({ "node_modules/w": { resolved: "../shared/w", link: true } }),
    },
  }],
  // The public registry is the public registry with or without a trailing slash
  ["a user registry without a trailing slash passes", 0, {
    userNpmrc: `registry=${PUBLIC}\n`,
  }],
];

test("tracked files", { concurrency: 8 }, async (t) => {
  // Collect and await the subtests: Node 22 cancels any still running when this function returns.
  const runs = [];
  for (const [name, expected, files, message] of fileCases) {
    for (const mode of FILE_MODES) {
      runs.push(t.test(`${name} (${mode ?? "all"})`, async () => {
        const repo = await fixture({ files });
        try {
          const { code, stderr } = await repo.check(mode);
          assert.equal(code, expected, stderr);
          if (message) assert.match(stderr, message);
          assert.doesNotMatch(stderr, LEAK, "no private host, scope or value printed");
        } finally {
          await repo.cleanup();
        }
      }));
    }
  }
  await Promise.all(runs);
});

test("installed modules and npm config", { concurrency: 8 }, async (t) => {
  const runs = [];
  for (const [name, expected, spec] of installedCases) {
    for (const mode of [undefined, "--staged", "--installed"]) {
      runs.push(t.test(`${name} (${mode ?? "all"})`, async () => {
        const repo = await fixture({ ...spec, files: spec.files ?? { "package.json": pkg() } });
        try {
          const { code, stderr } = await repo.check(mode);
          assert.equal(code, expected, stderr);
          assert.doesNotMatch(stderr, LEAK, "no private host, scope or value printed");
        } finally {
          await repo.cleanup();
        }
      }));
    }
  }
  await Promise.all(runs);
});

test("an unparsable package.json reports one clean line naming the file", async () => {
  const repo = await fixture({
    files: { "app/package.json": '{ "name": "fixture", "token": "LEAKMARKER" ' },
  });
  try {
    const { code, stderr } = await repo.check();
    assert.equal(code, 1, stderr);
    const lines = stderr.trim().split("\n");
    assert.equal(lines.length, 1, stderr);
    assert.match(lines[0], /app\/package\.json/);
    assert.doesNotMatch(stderr, /LEAKMARKER|SyntaxError|\bat /);
  } finally {
    await repo.cleanup();
  }
});

test("the scoped-registry message names the config level, not the scope", async () => {
  const repo = await fixture({
    files: { "package.json": pkg() },
    userNpmrc: `${SCOPE}:registry=${PRIVATE}/\n@other:registry=${PRIVATE}/\n`,
  });
  try {
    const { code, stderr } = await repo.check("--installed");
    assert.equal(code, 1, stderr);
    assert.doesNotMatch(stderr, /acme|@other/i);
    assert.match(stderr, /2 scoped registry entries \(user config\)/);
  } finally {
    await repo.cleanup();
  }
});

test("npm config is checked when package.json lives only in a subdirectory", async () => {
  const repo = await fixture({
    files: { "app/package.json": pkg() },
    userNpmrc: `${SCOPE}:registry=${PRIVATE}/\n`,
  });
  try {
    const { code, stderr } = await repo.check("--installed");
    assert.equal(code, 1, stderr);
  } finally {
    await repo.cleanup();
  }
});

test("fixtures run an npm whose builtin config and project root are inside the fixture", async () => {
  await withFixture({ files: { "app/package.json": pkg() } }, async (repo) => {
    const { stdout } = await run("npm", ["config", "ls"], { cwd: repo.repo, env: repo.env });
    const builtin = stdout.match(/^; "builtin" config from (.*)$/m);
    if (builtin) assert.ok(builtin[1].startsWith(shared), stdout);
    const prefix = stdout.match(/^; npm local prefix = (.*)$/m);
    assert.ok(prefix, stdout);
    assert.equal(realpathSync(prefix[1]), realpathSync(path.dirname(repo.repo)), stdout);
  });
});

// Each check on its own, asserting on the message that names it: a fixture that trips two checks
// would keep exiting 1 with either of them disabled.
test("each check fires on its own and says which one it is", { concurrency: 8 }, async (t) => {
  const cases = [
    ["a tracked .npmrc with a non-registry key", ["", "--staged"], {
      files: { "package.json": pkg(), ".npmrc": `registry=${PUBLIC}/\n//npm.private.example/:_authToken=LEAKMARKER\n` },
    }, /registry guard: \.npmrc may only contain registry=/],
    ["a plain registry in the user npm config", ["", "--staged", "--installed"], {
      files: { "package.json": pkg() },
      userNpmrc: `registry=${PRIVATE}/\n`,
    }, /^ {2}registry \(user config\)$/m],
  ];
  const runs = [];
  for (const [name, modes, spec, message] of cases) {
    for (const mode of modes) {
      runs.push(t.test(`${name} (${mode || "all"})`, () => withFixture(spec, async (repo) => {
        const { code, stderr } = await repo.check(mode);
        assert.equal(code, 1, stderr);
        assert.match(stderr, message);
        assert.equal((stderr.match(/^registry guard:/gm) || []).length, 1, `only one check fires: ${stderr}`);
        assert.doesNotMatch(stderr, LEAK);
      })));
    }
  }
  await Promise.all(runs);
});

test("the deny-list", { concurrency: 8 }, async (t) => {
  const denylist = "# a comment line, ignored\nsecret-host\n";
  const message = async (repo, text) => {
    const file = path.join(repo.home, "COMMIT_EDITMSG");
    await writeFile(file, text);
    return file;
  };
  const cases = [
    ["a commit message naming a deny-listed term fails", 1, async (repo) =>
      repo.check("--message", await message(repo, "fix: talk to SECRET-HOST\n")),
      /deny-listed text found in the commit message/],
    ["a clean commit message passes", 0, async (repo) =>
      repo.check("--message", await message(repo, "fix: a clean subject\n"))],
    ["a deny-listed term in a message comment line passes", 0, async (repo) =>
      repo.check("--message", await message(repo, "fix: clean\n# secret-host\n"))],
    ["a staged change naming a deny-listed term fails", 1, async (repo) => {
      await writeFile(path.join(repo.repo, "notes.txt"), "uses secret-host\n");
      await repo.git("add", "notes.txt");
      return repo.check("--staged");
    }, /deny-listed text found in staged changes/],
    ["the deny-list does not apply in CI mode", 0, async (repo) => {
      await writeFile(path.join(repo.repo, "notes.txt"), "uses secret-host\n");
      await repo.git("add", "notes.txt");
      return repo.check();
    }],
    ["the deny-list does not apply with --installed", 0, async (repo) => {
      await writeFile(path.join(repo.repo, "notes.txt"), "uses secret-host\n");
      await repo.git("add", "notes.txt");
      return repo.check("--installed");
    }],
  ];
  const runs = [];
  for (const [name, expected, act, msg] of cases) {
    runs.push(t.test(name, () => withFixture({ files: { "package.json": pkg() }, denylist }, async (repo) => {
      const { code, stderr } = await act(repo);
      assert.equal(code, expected, stderr);
      if (msg) assert.match(stderr, msg);
    })));
  }
  runs.push(t.test("a missing deny-list is skipped", () =>
    withFixture({ files: { "package.json": pkg() } }, async (repo) => {
      const file = path.join(repo.home, "COMMIT_EDITMSG");
      await writeFile(file, "fix: secret-host\n");
      const { code, stderr } = await repo.check("--message", file);
      assert.equal(code, 0, stderr);
    })));
  await Promise.all(runs);
});

test("without npm on PATH", { concurrency: 8 }, async (t) => {
  const cases = [
    // CI and --installed exist to check the installed tree and npm's config: fail closed.
    ["CI mode fails closed", undefined, 1],
    ["--installed fails closed", "--installed", 1],
    // Pre-commit still checks the staged files; with no npm here, no npm config can reach them.
    ["--staged passes with a notice", "--staged", 0],
  ];
  const runs = [];
  for (const [name, mode, expected] of cases) {
    runs.push(t.test(name, () => withFixture(
      { files: { "package.json": pkg() }, env: { PATH: NO_NPM_PATH } },
      async (repo) => {
        const { code, stderr } = await repo.check(mode);
        assert.equal(code, expected, stderr);
        assert.match(stderr, /^registry guard: npm not found/m);
        assert.equal(stderr.trim().split("\n").length, 1, stderr);
      },
    )));
  }
  await Promise.all(runs);
});

// Each hint names a fix that works at the level reported: the environment outranks every .npmrc,
// and a project-level entry is fixed in the project .npmrc, not in ~/.npmrc.
test("npm config hints match the level they report", { concurrency: 8 }, async (t) => {
  const cases = [
    ["a registry set in the environment", {
      env: { npm_config_registry: `${PRIVATE}/` },
    }, /^ {2}registry \(env config\)$/m, /npm_config_registry/, /project \.npmrc|~\/\.npmrc/],
    ["a registry set in the project .npmrc", {
      untracked: { ".npmrc": `registry=${PRIVATE}/\n` },
    }, /^ {2}registry \(project config\)$/m, /in the project \.npmrc/, /~\/\.npmrc|npm_config_registry/],
    ["a registry set in the user config", {
      userNpmrc: `registry=${PRIVATE}/\n`,
    }, /^ {2}registry \(user config\)$/m, /user config.*or in the project \.npmrc/s, /npm_config_registry/],
    ["a scoped registry in the project .npmrc", {
      untracked: { ".npmrc": `${SCOPE}:registry=${PRIVATE}/\n` },
    }, /^ {2}1 scoped registry entry \(project config\)$/m, /from the project \.npmrc/, /~\/\.npmrc|user config/],
    ["a scoped registry in the user config", {
      userNpmrc: `${SCOPE}:registry=${PRIVATE}/\n`,
    }, /^ {2}1 scoped registry entry \(user config\)$/m, /~\/\.npmrc, or the file NPM_CONFIG_USERCONFIG names/, /from the project \.npmrc/],
  ];
  const runs = [];
  for (const [name, spec, finding, hint, wrongHint] of cases) {
    runs.push(t.test(name, () => withFixture({ files: { "package.json": pkg() }, ...spec }, async (repo) => {
      const { code, stderr } = await repo.check("--installed");
      assert.equal(code, 1, stderr);
      assert.match(stderr, finding);
      assert.match(stderr, hint);
      assert.doesNotMatch(stderr, wrongHint);
      assert.doesNotMatch(stderr, LEAK);
    })));
  }
  await Promise.all(runs);
});

// A tracked file missing from the working tree (deleted without git rm, sparse checkout) is
// reported in one line and the remaining files are still checked.
test("tracked files missing from the working tree", { concurrency: 8 }, async (t) => {
  const runs = [];
  for (const missing of ["package-lock.json", "package.json", ".npmrc", "yarn.lock", "app/npm-shrinkwrap.json"]) {
    runs.push(t.test(missing, () => withFixture({
      files: {
        "package.json": pkg(),
        "package-lock.json": lock({ "node_modules/a": fromRegistry("a") }),
        ".npmrc": `registry=${PUBLIC}/\n`,
        "yarn.lock": "",
        "app/npm-shrinkwrap.json": lock({}),
        "z/package.json": pkg({ dependencies: { a: `${PRIVATE}/a.tgz` } }),
      },
    }, async (repo) => {
      await rm(path.join(repo.repo, missing));
      const { code, stderr } = await repo.check();
      assert.equal(code, 1, stderr);
      const escaped = missing.replace(/[.]/g, "\\.");
      assert.match(stderr, new RegExp(`^registry guard: ${escaped} is tracked but missing from the working tree`, "m"));
      assert.match(stderr, /^registry guard: z\/package\.json points at/m, "later files are still checked");
      assert.doesNotMatch(stderr, /No such file|cat:/);
      // The pre-commit mode reads the index, so the same file is checked there and passes.
      const staged = await repo.check("--staged");
      assert.doesNotMatch(staged.stderr, /missing from the working tree/);
    })));
  }
  await Promise.all(runs);
});

test("an installed tree is named by its path from the repo root", async () => {
  await withFixture({
    files: { "package.json": pkg(), "app/package.json": pkg() },
    untracked: {
      "node_modules/.package-lock.json": lock({ "node_modules/a": fromRegistry("a", PRIVATE) }),
      "app/node_modules/.package-lock.json": lock({ "node_modules/a": fromRegistry("a", PRIVATE) }),
    },
  }, async (repo) => {
    const { code, stderr } = await repo.check("--installed");
    assert.equal(code, 1, stderr);
    assert.match(stderr, /^registry guard: node_modules\/\.package-lock\.json lists/m);
    assert.match(stderr, /^registry guard: app\/node_modules\/\.package-lock\.json lists/m);
  });
});
