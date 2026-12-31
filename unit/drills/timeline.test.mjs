import { test } from "node:test";
import assert from "node:assert/strict";
import { COUNT_IN_STOPS, countInAt, positionAt, secondsAt } from "../../src/assets/js/drills/timeline.mjs";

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

test("finds the moment of the render at a point of the played part, the other way round", () => {
  assert.equal(secondsAt(render, 0), 4); // the first block, never the count-in
  assert.equal(secondsAt(render, 0.5), 6.5);
  assert.equal(secondsAt(render, 1), 9);
  for (const p of [0, 0.123, 0.4, 0.999]) assert.ok(Math.abs(positionAt(render, secondsAt(render, p)).progress - p) < 1e-9);
});

test("counts 1... 2... 1, 2, 3, 4 on the clicks of the count-in", () => {
  // At 120 bpm the clicks fall on beats 0, 2, 4, 5, 6 and 7: every 0.5 s from the third on.
  const clicks = [[0, 1], [1, 2], [2, 1], [2.5, 2], [3, 3], [3.5, 4]];
  clicks.forEach(([at, number], i) => {
    const next = clicks[i + 1]?.[0] ?? 4;
    for (const t of [at, next - 0.001]) {
      const { passed, number: shown } = countInAt(render, t);
      assert.deepEqual([passed, shown], [i + 1, number], `at ${t} s`);
    }
  });
});

test("moves the count-in bar steadily, past each stop on its click, to its end on the first block", () => {
  assert.deepEqual([0, 1, 2, 2.5, 3, 3.5].map((t) => countInAt(render, t).progress), COUNT_IN_STOPS);
  assert.equal(countInAt(render, 1.5).progress, 0.375);
  assert.ok(countInAt(render, 3.999).progress < 1);
  for (const t of [4, 8]) {
    const { progress, passed, number } = countInAt(render, t);
    assert.deepEqual([progress, passed, number], [1, 6, null]);
  }
});

test("counts at the render's own tempo", () => {
  const slow = { ...render, blocks: [{ repeat: 0, index: 0, startSeconds: 8 }] };
  assert.equal(countInAt(slow, 1.9).number, 1);
  assert.equal(countInAt(slow, 2).number, 2);
  assert.equal(countInAt(slow, 4).progress, 0.5);
});

test("has no count to show for a count-in that is not the app's eight beats", () => {
  assert.equal(countInAt({ ...render, countInBeats: 4 }, 1), null);
});

const pick = (p) => [p.phase, p.repeat, p.index];
