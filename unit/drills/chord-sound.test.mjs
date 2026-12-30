import { test } from "node:test";
import assert from "node:assert/strict";
import { createChordSound } from "../../src/assets/js/drills/chord-sound.mjs";

const fakeContext = () => {
  const context = {
    currentTime: 10,
    state: "suspended",
    destination: {},
    sources: [],
    async resume() {
      context.state = "running";
    },
    async decodeAudioData(bytes) {
      return { from: new TextDecoder().decode(bytes), duration: 30 };
    },
    createBufferSource() {
      const source = {
        connect: (node) => (source.to = node),
        start: (...args) => (source.started = args),
        stop: (when) => (source.stopped = when ?? context.currentTime),
        disconnect() {},
      };
      context.sources.push(source);
      return source;
    },
    createGain: () => ({
      gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {} },
      connect() {},
      disconnect() {},
    }),
  };
  return context;
};

const SCORE = "/assets/courses/x/C.musicxml";
const starts = [12, 13, 13.5]; // the last one's music ends at 20
/** The endpoint's answer to a request, and its stem. `hold` keeps a score's answer back. */
const setup = ({ hold = {}, fail = () => false } = {}) => {
  const asked = [];
  const context = fakeContext();
  const fetch = async (input, init) => {
    const url = new URL(String(input));
    if (!url.pathname.endsWith("/drills/render")) return new Response(`audio of ${url}`);
    const { score, tempo, repeats } = Object.fromEntries(url.searchParams);
    asked.push({ score, tempo, repeats, signal: init?.signal });
    await hold[score];
    if (fail(asked.length)) return Response.json({ error: "no" }, { status: 503 });
    return Response.json({
      score, tempo, repeats, countInBeats: 8, durationSeconds: 20,
      stems: { piano: `/piano${score}`, backing: "/backing" },
      blocks: starts.map((startSeconds, index) => ({ repeat: 0, index, startSeconds })),
    });
  };
  const sound = createChordSound({ context: () => context, source: { endpoint: "https://render.test", fetch }, fetch, tempo: 40 });
  return { asked, context, sound };
};

test("plays one chord of the piano, from its start to the next one's", async () => {
  const { asked, context, sound } = setup();
  const playing = sound.play(SCORE, 1, 3);
  assert.equal(context.state, "running", "woken at once, inside the click");
  assert.equal(await playing, true);
  assert.deepEqual(asked.map(({ signal, ...request }) => request), [{ score: SCORE, tempo: "40", repeats: "1" }]);
  assert.equal(context.sources.length, 1);
  const [source] = context.sources;
  assert.equal(source.buffer.from, `audio of https://render.test/piano${SCORE}`);
  assert.deepEqual(source.started, [10, 13, 0.5]);
});

test("a long last chord is not held for ever", async () => {
  const { context, sound } = setup();
  await sound.play(SCORE, 2, 3);
  assert.deepEqual(context.sources[0].started, [10, 13.5, 3]);
});

test("the next chord of the score needs no other request, and takes over from the last", async () => {
  const { asked, context, sound } = setup();
  await sound.play(SCORE, 0, 3);
  await sound.play(SCORE, 1, 3);
  assert.equal(asked.length, 1);
  assert.equal(context.sources.length, 2);
  assert.notEqual(context.sources[0].stopped, undefined);
  assert.equal(context.sources[1].stopped, undefined);
});

test("stepping on while the audio is on its way sounds only the chord landed on last, once", async () => {
  let release;
  const { asked, context, sound } = setup({ hold: { [SCORE]: new Promise((done) => (release = done)) } });
  const plays = [0, 1, 2].map((index) => sound.play(SCORE, index, 3));
  release();
  assert.deepEqual(await Promise.all(plays), [false, false, true]);
  assert.equal(asked.length, 1);
  assert.deepEqual(context.sources.map((s) => s.started[1]), [13.5]);
});

test("stopped while the audio is on its way, it stays silent, and the audio is kept", async () => {
  let release;
  const { asked, context, sound } = setup({ hold: { [SCORE]: new Promise((done) => (release = done)) } });
  const play = sound.play(SCORE, 0, 3);
  sound.stop();
  release();
  assert.equal(await play, false);
  assert.equal(context.sources.length, 0);
  await sound.play(SCORE, 0, 3);
  assert.equal(asked.length, 1);
});

test("another key gives up the request of the last one, whose audio never sounds", async () => {
  let release;
  const F = "/assets/courses/x/F.musicxml";
  const { asked, context, sound } = setup({ hold: { [SCORE]: new Promise((done) => (release = done)) } });
  const first = sound.play(SCORE, 0, 3);
  assert.equal(await sound.play(F, 1, 3), true);
  assert.equal(asked[0].signal.aborted, true);
  release();
  assert.equal(await first, false);
  assert.deepEqual(context.sources.map((s) => s.buffer.from), [`audio of https://render.test/piano${F}`]);
});

test("a failure is told once to the latest chord, and the next one asks again", async () => {
  const { asked, context, sound } = setup({ fail: (n) => n === 1 });
  const passed = sound.play(SCORE, 0, 3);
  await assert.rejects(sound.play(SCORE, 1, 3), /no/);
  assert.equal(await passed, false);
  assert.equal(await sound.play(SCORE, 1, 3), true);
  assert.equal(asked.length, 2);
  assert.equal(context.sources.length, 1);
});

test("a render of other blocks than the score's is an error, never a wrong chord", async () => {
  const { context, sound } = setup();
  await assert.rejects(sound.play(SCORE, 1, 9), /3 blocks.*9/);
  assert.equal(context.sources.length, 0);
});
