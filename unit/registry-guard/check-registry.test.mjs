import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

// Fixture-driven tests for scripts/check-registry.sh. Each case builds a throwaway Git repo in
// the OS temp dir, stages its files, and runs the real script there. Nothing touches the
// network or this machine's npm config: HOME, the user and global npmrc, and the deny-list are
// all pointed into the fixture, and inherited npm_config_* variables are dropped.
// REGISTRY_GUARD_BASH picks the shell (default /bin/bash, which is bash 3.2 on macOS).

const run = promisify(execFile);
const script = path.join(import.meta.dirname, "../../scripts/check-registry.sh");
const bash = process.env.REGISTRY_GUARD_BASH || "/bin/bash";

// Placeholders only: never a real private host or scope.
const PRIVATE = "https://npm.private.example";
const SCOPE = "@acme";
const PUBLIC = "https://registry.npmjs.org";

const baseEnv = Object.fromEntries(
  Object.entries(process.env).filter(
    ([k]) => !/^npm_config_/i.test(k) && !/^GIT_(DIR|INDEX_FILE|WORK_TREE)$/.test(k),
  ),
);

/**
 * Build a fixture repo.
 * @param {object} spec
 * @param {Record<string, unknown>} [spec.files] tracked (staged) files; objects are JSON-encoded
 * @param {Record<string, unknown>} [spec.untracked] files written but not staged (node_modules)
 * @param {string} [spec.userNpmrc] contents of the user-level npmrc
 */
async function fixture({ files = {}, untracked = {}, userNpmrc = "" } = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), "registry-guard-"));
  const repo = path.join(dir, "repo");
  const home = path.join(dir, "home");
  await mkdir(repo);
  await mkdir(home);
  const write = async (rel, content) => {
    const file = path.join(repo, rel);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, typeof content === "string" ? content : JSON.stringify(content, null, 2));
  };
  for (const [rel, content] of Object.entries(files)) await write(rel, content);
  for (const [rel, content] of Object.entries(untracked)) await write(rel, content);
  await writeFile(path.join(home, "user.npmrc"), userNpmrc);
  await writeFile(path.join(home, "global.npmrc"), "");
  const env = {
    ...baseEnv,
    HOME: home,
    NPM_CONFIG_USERCONFIG: path.join(home, "user.npmrc"),
    NPM_CONFIG_GLOBALCONFIG: path.join(home, "global.npmrc"),
    GIT_DENYLIST: path.join(home, "no-denylist"),
    GIT_CONFIG_GLOBAL: path.join(home, "gitconfig"),
    GIT_CONFIG_NOSYSTEM: "1",
  };
  await run("git", ["init", "-q"], { cwd: repo, env });
  const tracked = Object.keys(files);
  if (tracked.length) await run("git", ["add", "--", ...tracked], { cwd: repo, env });
  return {
    async check(mode) {
      const args = mode ? [script, mode] : [script];
      try {
        const { stderr } = await run(bash, args, { cwd: repo, env });
        return { code: 0, stderr };
      } catch (err) {
        if (typeof err.code !== "number") throw err;
        return { code: err.code, stderr: err.stderr };
      }
    },
    cleanup: () => rm(dir, { recursive: true, force: true }),
  };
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
  ["a scoped user registry fails", 1, {
    userNpmrc: `${SCOPE}:registry=${PRIVATE}/\n`,
  }],
  // npm workspaces
  ["an installed workspace link passes", 0, {
    untracked: {
      "node_modules/.package-lock.json": lock({ "node_modules/w": { resolved: "pkgs/w", link: true } }),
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
  for (const [name, expected, files] of fileCases) {
    for (const mode of FILE_MODES) {
      runs.push(t.test(`${name} (${mode ?? "all"})`, async () => {
        const repo = await fixture({ files });
        try {
          const { code, stderr } = await repo.check(mode);
          assert.equal(code, expected, stderr);
          assert.doesNotMatch(stderr, /npm\.private\.example|LEAKMARKER/i, "no values printed");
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
        const repo = await fixture({ files: { "package.json": pkg() }, ...spec });
        try {
          const { code, stderr } = await repo.check(mode);
          assert.equal(code, expected, stderr);
          assert.doesNotMatch(stderr, /npm\.private\.example/i, "no values printed");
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
