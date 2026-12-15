import { test } from "node:test";
import assert from "node:assert/strict";
import { positionAt } from "../../src/assets/js/drills/timeline.mjs";

// Two repeats of a three-block exercise at 120 bpm: a 4 s count-in, then a block every 0.5 s,
// the last of each pass held for two beats, and a second of tail after the final block.
const render = {
  countInBeats: 8,
  durationSeconds: 9,
  blocks: [
    { repeat: 0, index: 0, startSeconds: 4 },
    { repeat: 0, index: 1, startSeconds: 4.5 },
    { repeat: 0, index: 2, startSeconds: 5 },
    { repeat: 1, index: 0, startSeconds: 6 },
    { repeat: 1, index: 1, startSeconds: 6.5 },
    { repeat: 1, index: 2, startSeconds: 7 },
  ],
};

test("is counting in until the first block starts, with no block under the cursor", () => {
  for (const t of [0, 2, 3.999])
    assert.deepEqual(positionAt(render, t), { phase: "count-in", repeat: 0, index: -1, progress: 0 });
});

test("puts the cursor on the block whose start has passed", () => {
  assert.deepEqual(pick(positionAt(render, 4)), ["playing", 0, 0]);
  assert.deepEqual(pick(positionAt(render, 4.49)), ["playing", 0, 0]);
  assert.deepEqual(pick(positionAt(render, 4.5)), ["playing", 0, 1]);
  assert.deepEqual(pick(positionAt(render, 5.9)), ["playing", 0, 2]);
  assert.deepEqual(pick(positionAt(render, 6)), ["playing", 1, 0]);
  assert.deepEqual(pick(positionAt(render, 8.9)), ["playing", 1, 2]);
});

test("ends when the render does", () => {
  assert.deepEqual(pick(positionAt(render, 9)), ["ended", 1, 2]);
  assert.deepEqual(pick(positionAt(render, 30)), ["ended", 1, 2]);
});

test("measures progress over the played part, not the count-in", () => {
  assert.equal(positionAt(render, 4).progress, 0);
  assert.equal(positionAt(render, 6.5).progress, 0.5);
  assert.equal(positionAt(render, 9).progress, 1);
});

const pick = (p) => [p.phase, p.repeat, p.index];
