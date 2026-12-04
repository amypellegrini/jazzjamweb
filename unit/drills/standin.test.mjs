import { test } from "node:test";
import assert from "node:assert/strict";
import { createStandinFetch, STANDIN_ENDPOINT } from "../../src/assets/js/drills/standin.mjs";
import { fetchRender, DrillRenderError } from "../../src/assets/js/drills/render-api.mjs";
import { onsets } from "../../src/assets/js/drills/musicxml.mjs";
import { readFile } from "node:fs/promises";
import path from "node:path";

// The stand-in answers the render endpoint's contract v2 (amypellegrini/musicpracticepro#859)
// from inside the page, so these tests read it through the real adapter. Like the endpoint, it
// fetches the score it is asked for from the site; here the site is the repo's src/ folder.
const urls = new Map();
const createObjectURL = (blob) => {
  const url = `blob:standin/${urls.size}`;
  urls.set(url, blob);
  return url;
};
const site = path.join(import.meta.dirname, "../../src");
const fetched = [];
const fetchScore = async (scorePath) => {
  fetched.push(scorePath);
  try {
    return new Response(await readFile(path.join(site, scorePath)), { status: 200 });
  } catch {
    return new Response("not found", { status: 404 });
  }
};
const fetch = createStandinFetch({ createObjectURL, fetchScore });
const ask = (request) => fetchRender({ endpoint: STANDIN_ENDPOINT, fetch }, request);
const SCORE = "/assets/courses/block-chords/drills/c6-positions/Bb.musicxml";
const request = { score: SCORE, tempo: 120, repeats: 4 };

const wav = async (url) => {
  const view = new DataView(await urls.get(url).arrayBuffer());
  const text = (at) => String.fromCharCode(...[0, 1, 2, 3].map((i) => view.getUint8(at + i)));
  assert.equal(text(0) + text(8) + text(36), "RIFFWAVEdata");
  const rate = view.getUint32(24, true);
  const samples = new Int16Array(view.buffer, 44);
  return { rate, samples, seconds: samples.length / rate };
};
const loudest = ({ rate, samples }, from, to) => {
  let peak = 0;
  for (let i = Math.round(from * rate); i < Math.round(to * rate) && i < samples.length; i++)
    peak = Math.max(peak, Math.abs(samples[i]));
  return peak;
};

test("renders the score it is asked for, fetched from the site", async () => {
  fetched.length = 0;
  const render = await ask({ ...request, tempo: 100 });
  assert.deepEqual(fetched, [SCORE]);
  // One block per onset of that file, as the endpoint returns.
  const score = await readFile(path.join(site, SCORE), "utf8");
  assert.equal(render.blocks.length, 4 * onsets(score).length);
});

test("answers with an eight-beat count-in and a start time for every block of every repeat", async () => {
  const render = await ask(request);
  assert.equal(render.countInBeats, 8);
  // Nine blocks a pass: eight on the beat, then one held for four.
  assert.equal(render.blocks.length, 4 * 9);
  assert.equal(render.blocks[0].startSeconds, 4); // 8 beats at 120 bpm
  assert.equal(render.blocks[1].startSeconds, 4.5);
  assert.equal(render.blocks[8].startSeconds, 8);
  assert.deepEqual(render.blocks[9], { repeat: 1, index: 0, startSeconds: 10 });
  // The render ends where the music does: the count-in, then four passes of twelve beats.
  assert.equal(render.durationSeconds, 4 + 4 * 6);
});

test("follows the tempo", async () => {
  const slow = await ask({ ...request, tempo: 60, repeats: 1 });
  assert.equal(slow.blocks[0].startSeconds, 8);
  assert.equal(slow.blocks[1].startSeconds, 9);
});

test("gives two stems of one length, running on past the music while the last notes ring", async () => {
  const render = await ask({ ...request, repeats: 1 });
  const piano = await wav(render.stems.piano);
  const backing = await wav(render.stems.backing);
  assert.equal(piano.samples.length, backing.samples.length);
  assert.ok(piano.seconds > render.durationSeconds + 1);
  assert.ok(loudest(piano, render.durationSeconds, render.durationSeconds + 0.5) > 0, "still ringing");
});

test("keeps the piano stem silent through the count-in, and sounds it from the first block", async () => {
  const render = await ask({ ...request, repeats: 1 });
  const piano = await wav(render.stems.piano);
  assert.equal(loudest(piano, 0, 4), 0);
  assert.ok(loudest(piano, 4, 4.2) > 4000);
});

test("counts in on the backing stem: two half notes, then four quarters", async () => {
  const render = await ask({ ...request, repeats: 1 });
  const backing = await wav(render.stems.backing);
  const beat = 0.5;
  for (const b of [0, 2, 4, 5, 6, 7])
    assert.ok(loudest(backing, b * beat, b * beat + 0.05) > 4000, `stick on beat ${b + 1}`);
  for (const b of [1, 3])
    assert.equal(loudest(backing, b * beat, b * beat + 0.3), 0, `rest on beat ${b + 1}`);
  assert.ok(loudest(backing, 4, 4.05) > 1000, "keeps time under the exercise");
});

test("ends the count-in before the first block, so Backing off cuts no count beat short", async () => {
  // With Backing off the player silences the backing stem at blocks[0].startSeconds: the last
  // stick has to have died away by then.
  const render = await ask({ ...request, repeats: 1 });
  const backing = await wav(render.stems.backing);
  const first = render.blocks[0].startSeconds;
  assert.equal(loudest(backing, 7 * 0.5 + 0.05, first), 0);
});

test("refuses what the endpoint would refuse, with a 400", async () => {
  for (const wrong of [
    { tempo: 39 },
    { tempo: 241 },
    { repeats: 2 },
    { score: "/etc/passwd" },
    { score: "/assets/courses/block-chords/drills/c6-positions/Bb.svg" },
    { score: "/assets/courses/../../package.json.musicxml" },
    { score: "/assets/courses/block-chords/drills/c6-positions/Bb.musicxml?x=1" },
    { score: "https://elsewhere.example/assets/courses/a.musicxml" },
  ])
    await assert.rejects(
      ask({ ...request, ...wrong }),
      (error) => error instanceof DrillRenderError && error.status === 400,
      JSON.stringify(wrong),
    );
});

test("answers 404 for a score the site does not have, and 422 for one with nothing to play", async () => {
  await assert.rejects(
    ask({ ...request, score: "/assets/courses/block-chords/drills/c6-positions/H.musicxml" }),
    (error) => error instanceof DrillRenderError && error.status === 404,
  );
  const empty = createStandinFetch({
    createObjectURL,
    fetchScore: async () => new Response("<score-partwise><part></part></score-partwise>"),
  });
  await assert.rejects(
    fetchRender({ endpoint: STANDIN_ENDPOINT, fetch: empty }, request),
    (error) => error instanceof DrillRenderError && error.status === 422,
  );
});

test("renders the same request once", async () => {
  const first = await ask(request);
  const again = await ask(request);
  assert.deepEqual(again.stems, first.stems);
});
