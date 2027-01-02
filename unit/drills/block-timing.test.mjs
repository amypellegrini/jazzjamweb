import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { blockTiming, readScoreTiming } from "../../src/assets/js/drills/block-timing.mjs";
import { onsets, passBeats } from "../../src/assets/js/drills/musicxml.mjs";
import { createStandinFetch, STANDIN_ENDPOINT } from "../../src/assets/js/drills/standin.mjs";
import { fetchRender } from "../../src/assets/js/drills/render-api.mjs";
import { positionAt, secondsAt } from "../../src/assets/js/drills/timeline.mjs";
import { drillScore } from "../../scripts/drills/drill-of.mjs";

// Before Play there is no render to say which chord is at a point of the bar, so it is worked out
// from the published score (amypellegrini/jazzjamweb#220). It has to be the chord Play starts on.
const root = path.join(import.meta.dirname, "../..");
const course = JSON.parse(
  readFileSync(path.join(root, "src/courses/block-chords/block-chords.11tydata.json"), "utf8"),
);
const { keys, tempo: tempos, repeats: times } = course.drills;
const folder = (score) => path.join(root, "src/assets/courses/block-chords/drills", score);
const published = (score, key) => readFileSync(path.join(folder(score), `${key}.musicxml`), "utf8");
const unrendered = (score) =>
  !process.env.CI && !existsSync(folder(score)) ? "not rendered yet: Render Assets does it on push" : false;

// What the render endpoint answers, by its own sums: drillTiming and swingTime in the JazzJam
// engine (amypellegrini/musicpracticepro, render/drillTiming.ts), which round to 480ths of a beat.
function engineRender(xml, tempo, repeats) {
  const TICKS = 480;
  const swingTime = (ticks) => {
    const beat = Math.floor(ticks / TICKS);
    const fraction = (ticks - beat * TICKS) / TICKS;
    const swung = fraction <= 0.5 ? fraction * (4 / 3) : 2 / 3 + (fraction - 0.5) * (2 / 3);
    return Math.round(beat * TICKS + swung * TICKS);
  };
  const secondsOf = (beats) => (beats * 60) / tempo;
  const form = passBeats(xml);
  const starts = onsets(xml).map(({ beat }) => swingTime(Math.round(beat * TICKS)) / TICKS);
  return {
    durationSeconds: secondsOf(8 + repeats * form),
    blocks: Array.from({ length: repeats }, (_, repeat) =>
      starts.map((start, index) => ({ repeat, index, startSeconds: secondsOf(8 + repeat * form + start) })),
    ).flat(),
  };
}

const chordAt = (timing, at) => {
  const { repeat, index } = positionAt(timing, secondsAt(timing, at));
  return `${repeat}:${index}`;
};

// Every step of the slider's keys, and each chord's own start with the nearest points beside it.
function points({ blocks, durationSeconds }) {
  const first = blocks[0].startSeconds;
  const starts = blocks.map((block) => (block.startSeconds - first) / (durationSeconds - first));
  const near = starts.flatMap((at) => [at - 1e-4, at - 1e-12, at, at + 1e-12, at + 1e-4]);
  return [...Array.from({ length: 101 }, (_, i) => i / 100), ...near].filter((at) => at > 0 && at < 1);
}

const scores = course.exercises.map(drillScore);
for (const score of scores)
  test(`${score}: the chord at a point of the bar is the one Play starts on, in every key, at every tempo`, { skip: unrendered(score) }, () => {
    const xmls = keys.map((key) => published(score, key));
    const timings = xmls.map(readScoreTiming);
    // Transposing moves no chord in time, so what holds for one key's sums does for the others.
    for (const timing of timings) assert.deepEqual(timing, timings[0]);
    for (const xml of xmls) assert.deepEqual(engineRender(xml, 60, 1), engineRender(xmls[0], 60, 1));

    for (let tempo = tempos.min; tempo <= tempos.max; tempo += tempos.step)
      for (const repeats of times.options) {
        const idle = blockTiming(timings[0], { tempo, repeats });
        const render = engineRender(xmls[0], tempo, repeats);
        assert.equal(idle.blocks.length, render.blocks.length);
        for (const at of points(render))
          assert.equal(chordAt(idle, at), chordAt(render, at), `${at} of ${repeats} at ${tempo} bpm`);
        render.blocks.forEach(({ repeat, index, startSeconds }) => {
          const at = (startSeconds - render.blocks[0].startSeconds) / (render.durationSeconds - render.blocks[0].startSeconds);
          assert.equal(chordAt(idle, at), `${repeat}:${index}`, "a chord's own start is that chord");
        });
      }
  });

test("is the timing the stand-in answers with, swung or straight", async () => {
  const swung = published("exercise-progression-two-five-one", "C");
  const straight = swung.replace("<part id", "<swing><straight/></swing><part id");
  assert.notEqual(straight, swung);
  for (const xml of [swung, straight]) {
    const standin = createStandinFetch({ createObjectURL: () => "blob:x", fetchScore: async () => new Response(xml) });
    const request = { score: "/assets/courses/x.musicxml", tempo: 240, repeats: 4 };
    const render = await fetchRender({ endpoint: STANDIN_ENDPOINT, fetch: standin }, request);
    const { countInBeats, durationSeconds, blocks } = render;
    assert.deepEqual(blockTiming(readScoreTiming(xml), request), { countInBeats, durationSeconds, blocks });
  }
});

test("has no timing for a file that is no score", () => {
  assert.equal(readScoreTiming("<html></html>"), null);
});
