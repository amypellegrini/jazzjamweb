import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

// The block chords article is retired: no Render Assets run renders or narrates it. Its page is
// not a trigger, no step narrates anything under src/articles, and the sheet music script, which
// renders every example (the article's included) when given none, is only ever run with the
// planner's targets.
const workflow = readFileSync(path.join(import.meta.dirname, "../../.github/workflows/render-assets.yml"), "utf8");

test("the article's page does not trigger a render", () => {
  assert.doesNotMatch(workflow, /^\s*- "src\/articles\//m);
});

test("no step narrates the article", () => {
  const pages = [...workflow.matchAll(/page="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(pages, ["_gated", "_site"].map((dir) => `${dir}/courses/block-chords/$slug/index.html`));
  for (const line of workflow.split("\n").filter((l) => l.includes("narrate.py ")))
    assert.match(line, /narrate\.py "\$page"/, line);
  assert.doesNotMatch(workflow, /src\/articles\/block-chords\/index\.html/);
});

test("the sheet music script only runs with the planner's targets", () => {
  const runs = workflow.split("\n").filter((l) => /^\s*(run: )?python3? scripts\/sheet-music\/block-chords\.py/.test(l));
  assert.ok(runs.length > 0, "the workflow renders sheet music");
  for (const line of runs) assert.match(line, /block-chords\.py "\$\{targets\[@\]\}"$/, line);
});
