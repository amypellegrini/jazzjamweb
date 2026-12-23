import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { swung } from "../../src/assets/js/drills/swing.mjs";
import { isStraight, onsets } from "../../src/assets/js/drills/musicxml.mjs";
import { createStandinFetch, STANDIN_ENDPOINT } from "../../src/assets/js/drills/standin.mjs";
import { fetchRender } from "../../src/assets/js/drills/render-api.mjs";
import { positionAt } from "../../src/assets/js/drills/timeline.mjs";

// The Drills box plays swung at every tempo (amypellegrini/jazzjamweb#177), at the ratio of the
// engine behind the render endpoint: the offbeat eighth two thirds of the way into its beat. The
// score here is an exercise of the course in eighths, two bars of six eighths and a quarter.
const written = await readFile(
  path.join(import.meta.dirname, "../../src/assets/articles/block-chords/exercise-m7-diatonic.musicxml"),
  "utf8",
);
const straight = written.replace(
  '<sound tempo="92"/>',
  '<sound tempo="92"><swing><straight/></swing></sound>',
);
const stems = [];
const ask = (xml, tempo, repeats = 1) => {
  const fetch = createStandinFetch({
    createObjectURL: (blob) => `blob:standin/${stems.push(blob) - 1}`,
    fetchScore: async () => new Response(xml),
  });
  const score = "/assets/courses/block-chords/drills/x/C.musicxml";
  return fetchRender({ endpoint: STANDIN_ENDPOINT, fetch }, { score, tempo, repeats });
};
const COUNT_IN = 8;
const PASS = 8;
const barBeats = (offbeat) => [0, offbeat, 1, 1 + offbeat, 2, 2 + offbeat, 3];
const passBeats = (offbeat) => [0, 4].flatMap((bar) => barBeats(offbeat).map((b) => bar + b));
const same = (a, b) => {
  assert.equal(a.length, b.length);
  a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < 1e-9, `block ${i}: ${x}, expected ${b[i]}`));
};

test("moves the offbeat eighth to two thirds of the beat and leaves the beat alone", () => {
  same([0, 0.5, 1, 1.5, 2].map(swung), [0, 2 / 3, 1, 5 / 3, 2]);
});

test("spreads what falls inside an eighth in proportion, as the engine does", () => {
  same([0.25, 0.75].map(swung), [1 / 3, 5 / 6]);
});

for (const tempo of [40, 92, 160, 240])
  test(`swings every repeat of a drill at ${tempo} bpm`, async () => {
    const render = await ask(written, tempo, 4);
    same(
      render.blocks.map((b) => (b.startSeconds * tempo) / 60),
      [0, 1, 2, 3].flatMap((r) => passBeats(2 / 3).map((b) => COUNT_IN + r * PASS + b)),
    );
    // The beat itself does not move: the run is as long as it is written.
    same([(render.durationSeconds * tempo) / 60], [COUNT_IN + 4 * PASS]);
  });

test("moves the cursor on to an offbeat block when it sounds, not where it is written", async () => {
  const render = await ask(written, 60); // a second a beat
  assert.equal(positionAt(render, COUNT_IN + 0.6).index, 0);
  assert.equal(positionAt(render, COUNT_IN + 0.67).index, 1);
});

test("sounds each block in the piano stem at its swung time", async () => {
  const render = await ask(written, 60);
  const view = new DataView(await stems[Number(render.stems.piano.split("/").at(-1))].arrayBuffer());
  const rate = view.getUint32(24, true);
  const samples = new Int16Array(view.buffer, 44);
  const peak = (from, to) =>
    samples.subarray(Math.round(from * rate), Math.round(to * rate)).reduce((m, s) => Math.max(m, Math.abs(s)), 0);
  // A tone decays from its start, so a new one makes the sound louder than it was just before.
  for (const beat of [2 / 3, 5 / 3, 8 / 3]) {
    const at = COUNT_IN + beat;
    assert.ok(peak(at, at + 0.05) > 1.5 * peak(at - 0.07, at - 0.02), `a new block at beat ${beat}`);
    const even = COUNT_IN + Math.floor(beat) + 0.5;
    assert.ok(peak(even, even + 0.05) < peak(even - 0.07, even - 0.02), `none on the even eighth before it`);
  }
});

test("plays a score marked straight in even eighths", async () => {
  assert.equal(isStraight(straight), true);
  assert.equal(isStraight(written), false);
  const render = await ask(straight, 60);
  same(render.blocks.map((b) => b.startSeconds - COUNT_IN), passBeats(1 / 2));
});

test("still reads the onsets where they are written", () => {
  same(onsets(written).map((o) => o.beat), passBeats(1 / 2));
});
