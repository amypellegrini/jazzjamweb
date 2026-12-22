import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import yaml from "js-yaml";

// Cloudflare is the only host of jazzjam.app (amypellegrini/jazzjamweb#185). The deploy
// workflow only runs on main, so these tests pin its shape instead.
const root = path.join(import.meta.dirname, "../..");
const deploy = yaml.load(readFileSync(path.join(root, ".github/workflows/deploy.yml"), "utf8"));

test("the deploy publishes to Cloudflare only", () => {
  assert.deepEqual(Object.keys(deploy.jobs), ["test", "migrate", "deploy-cloudflare"]);
  assert.equal(deploy.name, "Deploy");
});

test("the deploy's token can only read the repository", () => {
  assert.deepEqual(deploy.permissions, { contents: "read" });
});

test("no CNAME file claims the domain for another host", () => {
  assert.equal(existsSync(path.join(root, "CNAME")), false);
});
