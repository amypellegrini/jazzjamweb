import { test } from "node:test";
import assert from "node:assert/strict";
import { COUNT_IN_STOPS, countInAt, positionAt, secondsAt, timesThrough } from "../../src/assets/js/drills/timeline.mjs";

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

test("takes a point a rounding error short of a block for that block", () => {
  // A third of the way is the second block here, whichever way the sums round.
  const thirds = { durationSeconds: 7, blocks: [1, 3, 5].map((startSeconds, index) => ({ repeat: 0, index, startSeconds })) };
  for (const p of [1 / 3, 1 / 3 - 1e-15, 1 / 3 + 1e-15]) assert.equal(positionAt(thirds, secondsAt(thirds, p)).index, 1);
  assert.equal(positionAt(thirds, secondsAt(thirds, 1 / 3 - 1e-6)).index, 0);
});

test("counts the repeats played from their start to their end, and no part of one", () => {
  const played = (from, to) => timesThrough(render, from).upTo(to);
  assert.equal(played(0, 9), 2, "with the count-in");
  assert.equal(played(0, Infinity), 2, "the ring after the music adds none");
  assert.equal(played(4, 9), 2, "from the first block");
  assert.equal(played(0, 5.999), 0, "stopped a moment before the end of the first");
  assert.equal(played(0, 6), 1);
  assert.equal(played(0, 8.9), 1);
  assert.equal(played(4.001, 9), 1, "its first moment left out");
  assert.equal(played(6, 9), 1, "from exactly where the second starts");
  assert.equal(played(secondsAt(render, 0.4) + 1e-12, 9), 1, "or a rounding error past it");
  assert.equal(played(6.1, 9), 0);
  assert.equal(played(9, Infinity), 0, "from the end");
});

test("counts none that a jump forward skipped part of, and replayed ones again", () => {
  const played = (from, ...jumps) => {
    const through = timesThrough(render, from);
    const end = jumps.pop();
    for (const [at, to] of jumps) through.jump(at, to);
    return through.upTo(end);
  };
  assert.equal(played(0, [4.2, 5], 9), 1, "within a repeat");
  assert.equal(played(0, [5, 6], 9), 1, "over the end of one, to the start of the next");
  assert.equal(played(0, [5, 6.2], 9), 0, "into the next");
  assert.equal(played(0, [6.2, 9], 9), 1, "to the end");
  assert.equal(played(0, [1, 9], 9), 0, "from the count-in to the end");
  assert.equal(played(0, [1, 4], 9), 2, "from the count-in to the start of the music");
  assert.equal(played(0, [1, 4.5], 9), 1, "from the count-in into the first");
  assert.equal(played(0, [8.9, 4], 9), 3, "back to the start: the first again, and then the second");
  assert.equal(played(0, [6.2, 5], 9), 2, "back into the first: its end again is no repeat");
  assert.equal(played(0, [8.5, 4], [8.5, 4], 8.5), 3, "twice back");
});

test("counts a repeat once when a jump back inside it replays a part", () => {
  const through = timesThrough(render, 0);
  through.jump(5.5, 4.8);
  assert.equal(through.upTo(6), 1, "nothing of it was skipped");
  through.jump(8, 7);
  assert.equal(through.upTo(9), 2);
  // One that did not start at its start is not whole for it, unless it is played from there.
  const late = timesThrough(render, 4.5);
  late.jump(5.5, 4.8);
  assert.equal(late.upTo(6), 0);
  late.jump(5.9, 4);
  assert.equal(late.upTo(6), 1);
});

test("does not count the last repeat twice when it is left after its end", () => {
  const through = timesThrough(render, 0);
  through.jump(Infinity, 7); // the music ran out under a held handle
  assert.equal(through.upTo(9), 2);
  const ringing = timesThrough(render, 0);
  ringing.jump(9.5, 7);
  assert.equal(ringing.upTo(9), 2);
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
