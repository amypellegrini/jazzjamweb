import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import yaml from "js-yaml";

// Render Assets commits back to the branch with GITHUB_TOKEN as github-actions[bot]. GitHub holds
// the pull_request runs such a push would start as action_required until a person approves them
// (amypellegrini/jazzjamweb#168). So Render Assets also starts CI, Registry guard and Shared
// Content on its own commit by workflow_dispatch: the one GITHUB_TOKEN event that does start a
// workflow, with no approval. The dispatched runs report on the branch head, which is the PR's
// head commit, so they are the PR's checks. The held runs may still show beside them; nothing
// requires them (no branch protection).
const root = path.join(import.meta.dirname, "../..");
const workflow = (name) => yaml.load(readFileSync(path.join(root, ".github/workflows", name), "utf8"));
const render = workflow("render-assets.yml");
const job = render.jobs.render;
const stepIndex = (name) => job.steps.findIndex((s) => s.name === name);
const commitStep = job.steps[stepIndex("Commit rendered assets")];
const dispatchStep = job.steps[stepIndex("Run the PR checks on the rendered commit")];

const checks = ["ci.yml", "registry-guard.yml", "shared-content.yml"];

for (const file of checks) {
  test(`${file} can be started by workflow_dispatch`, () => {
    assert.ok(Object.hasOwn(workflow(file).on, "workflow_dispatch"), `${file} has no workflow_dispatch trigger`);
  });
}

test("Render Assets may dispatch workflows and look up the branch's pull request", () => {
  assert.equal(render.permissions.contents, "write");
  assert.equal(render.permissions.actions, "write");
  assert.equal(render.permissions["pull-requests"], "read");
});

test("the bot's commit carries no instruction to skip workflow runs", () => {
  // The repo squash-merges with the commit messages in the body, so a skip instruction here would
  // reach main's squash commit and skip Deploy, Registry guard and Shared Content there.
  assert.match(commitStep.run, /commit -m "chore\(assets\): render sheet music and narration"/);
  for (const marker of ["[skip ci]", "[ci skip]", "[no ci]", "[skip actions]", "[actions skip]", "skip-checks: true"])
    assert.ok(!commitStep.run.toLowerCase().includes(marker), `the bot's commit message carries ${marker}`);
});

test("the commit step says whether it pushed", () => {
  assert.equal(commitStep.id, "commit");
  assert.match(commitStep.run, /git push origin "HEAD:\$\{GITHUB_REF_NAME\}"\n\s*echo "pushed=true" >> "\$GITHUB_OUTPUT"/);
});

test("after its push, Render Assets dispatches CI, Registry guard and Shared Content on its branch", () => {
  assert.ok(dispatchStep, "no step dispatches the PR checks");
  assert.ok(stepIndex("Run the PR checks on the rendered commit") > stepIndex("Commit rendered assets"));
  assert.equal(dispatchStep.if, "steps.commit.outputs.pushed == 'true'");
  assert.equal(dispatchStep.env.GH_TOKEN, "${{ github.token }}");
  for (const file of checks)
    assert.match(dispatchStep.run, new RegExp(`gh workflow run ${file.replace(".", "\\.")} --ref "\\$GITHUB_REF_NAME"`), file);
});

test("Shared Content is dispatched against the pull request's base branch, main when there is none", () => {
  assert.match(dispatchStep.run, /gh pr list --head "\$GITHUB_REF_NAME"[^\n]*--json baseRefName/);
  assert.match(dispatchStep.run, /gh workflow run shared-content\.yml --ref "\$GITHUB_REF_NAME" -f base="\$base"/);
});

test("a dispatched Shared Content judges the branch head against the base it is given", () => {
  const shared = workflow("shared-content.yml");
  assert.equal(shared.on.workflow_dispatch.inputs.base.default, "main");
  const range = shared.jobs["no-hand-edits"].steps.find((s) => s.id === "range");
  assert.equal(range.env.DISPATCH_BASE, "${{ inputs.base }}");
  assert.equal(range.env.DISPATCH_HEAD, "${{ github.sha }}");
  assert.match(range.run, /if \[ "\$EVENT" = "pull_request" \] \|\| \[ "\$EVENT" = "workflow_dispatch" \]; then/);
});
