import { test } from "node:test";
import assert from "node:assert/strict";
import { createPlayer } from "../../src/assets/js/drills/player.mjs";

// A stand-in AudioContext: a clock the test moves, and a record of what was scheduled on it.
const fakeContext = () => {
  const context = {
    currentTime: 10,
    state: "suspended",
    destination: { name: "destination" },
    sources: [],
    gains: [],
    async resume() {
      context.state = "running";
    },
    async decodeAudioData(bytes) {
      return { decodedFrom: new TextDecoder().decode(bytes), duration: 9 };
    },
    createBufferSource() {
      const source = {
        buffer: null,
        startedAt: null,
        stopped: false,
        connect: (node) => (source.to = node),
        start: (when) => (source.startedAt = when),
        stop: () => (source.stopped = true),
        disconnect() {},
      };
      context.sources.push(source);
      return source;
    },
    createGain() {
      const gain = { gain: { value: 1 }, connect: (node) => (gain.to = node), disconnect() {} };
      context.gains.push(gain);
      return gain;
    },
  };
  return context;
};
const fetch = async (url) => new Response(`audio of ${url}`);
const render = { durationSeconds: 9, stems: { piano: "https://x/piano.mp3", backing: "https://x/backing.mp3" } };

test("starts both stems at the same instant of the one clock", async () => {
  const context = fakeContext();
  const player = createPlayer(context, { fetch });
  await player.load(render);
  assert.equal(player.position(), 0);
  player.start();
  assert.equal(context.state, "running");
  const [piano, backing] = context.sources;
  assert.equal(piano.buffer.decodedFrom, "audio of https://x/piano.mp3");
  assert.equal(backing.buffer.decodedFrom, "audio of https://x/backing.mp3");
  assert.equal(piano.startedAt, backing.startedAt);
  assert.ok(piano.startedAt >= context.currentTime);
  // Each stem reaches the output through its own gain.
  assert.equal(piano.to, context.gains[0]);
  assert.equal(backing.to, context.gains[1]);
  assert.equal(context.gains[0].to, context.destination);
  assert.equal(context.gains[1].to, context.destination);
});

test("reads the position off that clock, from the instant the stems start", async () => {
  const context = fakeContext();
  const player = createPlayer(context, { fetch });
  await player.load(render);
  player.start();
  const t0 = context.sources[0].startedAt;
  assert.equal(player.position(), 0); // not before the stems sound
  context.currentTime = t0 + 4.25;
  assert.equal(player.position(), 4.25);
});

test("mutes one stem without touching the other or the clock", async () => {
  const context = fakeContext();
  const player = createPlayer(context, { fetch });
  await player.load(render);
  player.start();
  context.currentTime += 3;
  const before = player.position();
  player.setMuted("piano", true);
  assert.deepEqual(context.gains.map((g) => g.gain.value), [0, 1]);
  assert.deepEqual(context.sources.map((s) => s.stopped), [false, false]);
  assert.equal(player.position(), before);
  player.setMuted("backing", true);
  player.setMuted("piano", false);
  assert.deepEqual(context.gains.map((g) => g.gain.value), [1, 0]);
});

test("starts with the stems that were muted before Play still muted", async () => {
  const context = fakeContext();
  const player = createPlayer(context, { fetch });
  player.setMuted("piano", true);
  await player.load(render);
  player.start();
  assert.deepEqual(context.gains.map((g) => g.gain.value), [0, 1]);
});

test("stops both stems and the clock together", async () => {
  const context = fakeContext();
  const player = createPlayer(context, { fetch });
  await player.load(render);
  player.start();
  context.currentTime += 2;
  player.stop();
  assert.deepEqual(context.sources.map((s) => s.stopped), [true, true]);
  assert.equal(player.position(), 0);
  assert.equal(player.playing(), false);
});

test("tells its owner when the stems run out on their own, not when it is stopped", async () => {
  const context = fakeContext();
  let ended = 0;
  const player = createPlayer(context, { fetch, onEnded: () => ended++ });
  await player.load(render);
  player.start();
  assert.equal(player.playing(), true);
  context.sources[1].onended();
  context.sources[0].onended();
  assert.equal(ended, 1);
  assert.equal(player.playing(), false);
  assert.equal(player.position(), 0);
  player.start();
  player.stop();
  context.sources[3].onended?.();
  assert.equal(ended, 1);
});

test("fails to load when a stem cannot be fetched", async () => {
  const context = fakeContext();
  const player = createPlayer(context, { fetch: async () => new Response("", { status: 404 }) });
  await assert.rejects(player.load(render), /404/);
});
