import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import yaml from "js-yaml";

// Migrations reach production with the deploy (amypellegrini/jazzjamweb#169). The deploy
// workflow only runs on main, so it cannot be exercised from a PR; these tests pin its shape:
// the migrate job applies supabase/migrations/ to production before the Worker deploys, the
// Worker deploy waits on it (a failed migration stops it), and the pre-push guard runs before
// any push. The PR-time job applies every migration to a throwaway Supabase database.
const root = path.join(import.meta.dirname, "../..");
const workflow = (name) => yaml.load(readFileSync(path.join(root, ".github/workflows", name), "utf8"));
const deploy = workflow("deploy.yml");
const ci = workflow("ci.yml");

const runs = (job) => job.steps.filter((s) => s.run).map((s) => s.run);
const cliVersion = (job) => job.steps.find((s) => s.uses?.startsWith("supabase/setup-cli@"))?.with?.version;
const indexOfRun = (job, pattern) => job.steps.findIndex((s) => pattern.test(s.run ?? ""));

test("the deploy has a migrate job that runs after the tests pass", () => {
  const migrate = deploy.jobs.migrate;
  assert.ok(migrate, "deploy.yml has no migrate job");
  assert.deepEqual([migrate.needs].flat(), ["test"]);
});

test("the Worker deploy waits on the migrate job, so a failed migration stops it", () => {
  const needs = [deploy.jobs["deploy-cloudflare"].needs].flat();
  assert.ok(needs.includes("migrate"), `deploy-cloudflare needs ${JSON.stringify(needs)}`);
});

test("the migrate job pushes the migrations to production, without a prompt", () => {
  const push = runs(deploy.jobs.migrate).find((r) => /supabase db push/.test(r));
  assert.ok(push, "the migrate job never runs supabase db push");
  assert.match(push, /--remote/);
  assert.match(push, /--yes/);
  assert.doesNotMatch(push, /--include-all|--dry-run/);
});

test("the history guard runs before the push", () => {
  const migrate = deploy.jobs.migrate;
  const guard = indexOfRun(migrate, /supabase migration list --remote[^\n|]*--output-format json[^\n]*\|\s*node scripts\/supabase\/check-migration-history\.mjs/);
  const push = indexOfRun(migrate, /supabase db push/);
  assert.ok(guard >= 0, "the migrate job never pipes the remote history into the guard");
  assert.ok(guard < push, "the guard must run before the push");
});

test("the migrate job reads its credentials by name and never runs two at once", () => {
  const migrate = deploy.jobs.migrate;
  assert.equal(migrate.env.SUPABASE_ACCESS_TOKEN, "${{ secrets.SUPABASE_ACCESS_TOKEN }}");
  assert.equal(migrate.env.SUPABASE_DB_PASSWORD, "${{ secrets.SUPABASE_DB_PASSWORD }}");
  assert.equal(migrate.env.SUPABASE_PROJECT_REF, "${{ vars.SUPABASE_PROJECT_REF }}");
  assert.equal(migrate.concurrency?.["cancel-in-progress"], false);
});

test("pull requests apply every migration to a throwaway Supabase database", () => {
  const job = ci.jobs.migrations;
  assert.ok(job, "ci.yml has no migrations job");
  assert.ok(runs(job).some((r) => /supabase db start/.test(r)), "the migrations job never runs supabase db start");
  assert.ok(existsSync(path.join(root, "supabase/config.jsonc")), "supabase db start needs supabase/config.jsonc");
});

test("the PR check and the deploy use the same pinned Supabase CLI", () => {
  const pr = cliVersion(ci.jobs.migrations);
  assert.match(pr ?? "", /^\d+\.\d+\.\d+$/, "pin an exact CLI version");
  assert.equal(cliVersion(deploy.jobs.migrate), pr);
});
