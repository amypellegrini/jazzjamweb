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
        start: (when, offset = 0) => ((source.startedAt = when), (source.offset = offset)),
        stop: () => (source.stopped = true),
        disconnect() {},
      };
      context.sources.push(source);
      return source;
    },
    createGain() {
      // An AudioParam: a value now, and the changes scheduled on the clock after it.
      const param = {
        value: 1,
        events: [],
        setValueAtTime(value, time) {
          param.events.push({ value, time });
          param.events.sort((a, b) => a.time - b.time);
        },
        cancelScheduledValues(time) {
          param.events = param.events.filter((event) => event.time < time);
        },
      };
      const gain = { gain: param, connect: (node) => (gain.to = node), disconnect() {} };
      context.gains.push(gain);
      return gain;
    },
  };
  return context;
};
const fetch = async (url) => new Response(`audio of ${url}`);
// Two seconds of count-in, then the first block.
const render = {
  durationSeconds: 9,
  stems: { piano: "https://x/piano.mp3", backing: "https://x/backing.mp3" },
  blocks: [{ repeat: 0, index: 0, startSeconds: 2 }],
};
/** What a gain lets through at a moment of the clock: its value, unless a change has come by then. */
const heard = (gain, time) => {
  const due = gain.gain.events.filter((event) => event.time <= time);
  return due.length ? due.at(-1).value : gain.gain.value;
};

test("starts both stems at the same instant of the one clock", async () => {
  const context = fakeContext();
  const player = createPlayer(context, { fetch });
  const track = await player.load(render);
  assert.equal(player.position(), 0);
  assert.equal(context.sources.length, 0, "loading starts nothing");
  player.start(track);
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
  player.start(await player.load(render));
  const t0 = context.sources[0].startedAt;
  assert.equal(player.position(), 0); // not before the stems sound
  context.currentTime = t0 + 4.25;
  assert.equal(player.position(), 4.25);
});

test("is sounding from the instant the stems start, not from when they are scheduled", async () => {
  const context = fakeContext();
  const player = createPlayer(context, { fetch });
  assert.equal(player.sounding(), false);
  player.start(await player.load(render));
  assert.equal(player.sounding(), false);
  context.currentTime = context.sources[0].startedAt;
  assert.equal(player.sounding(), true);
  player.stop();
  assert.equal(player.sounding(), false);
});

test("mutes one stem without touching the other or the clock", async () => {
  const context = fakeContext();
  const player = createPlayer(context, { fetch });
  player.start(await player.load(render));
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
  player.start(await player.load(render));
  assert.deepEqual(context.gains.map((g) => g.gain.value), [0, 1]);
});

test("stops both stems and the clock together", async () => {
  const context = fakeContext();
  const player = createPlayer(context, { fetch });
  player.start(await player.load(render));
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
  const track = await player.load(render);
  player.start(track);
  assert.equal(player.playing(), true);
  context.sources[1].onended();
  context.sources[0].onended();
  assert.equal(ended, 1);
  assert.equal(player.playing(), false);
  assert.equal(player.position(), 0);
  player.start(track);
  player.stop();
  context.sources[3].onended?.();
  assert.equal(ended, 1);
});

test("fails to load when a stem cannot be fetched", async () => {
  const context = fakeContext();
  const player = createPlayer(context, { fetch: async () => new Response("", { status: 404 }) });
  await assert.rejects(player.load(render), /404/);
});

test("plays the count-in with Backing off, and silences the backing exactly when the first block starts", async () => {
  const context = fakeContext();
  const player = createPlayer(context, { fetch });
  player.setMuted("backing", true);
  player.start(await player.load(render));
  const t0 = context.sources[0].startedAt;
  const [piano, backing] = context.gains;
  assert.equal(heard(backing, t0), 1, "the count-in sounds");
  assert.equal(heard(backing, t0 + 1.999), 1, "the last count beat is not cut short");
  assert.equal(heard(backing, t0 + 2), 0, "silent from the first block on, on the audio clock");
  assert.equal(heard(backing, t0 + 8), 0);
  assert.equal(heard(piano, t0 + 2), 1, "the piano is untouched");
});

test("keeps the count-in audible when Backing is turned off during it", async () => {
  const context = fakeContext();
  const player = createPlayer(context, { fetch });
  player.start(await player.load(render));
  const t0 = context.sources[0].startedAt;
  const [piano, backing] = context.gains;
  context.currentTime = t0 + 1;
  player.setMuted("backing", true);
  assert.equal(heard(backing, context.currentTime), 1);
  assert.equal(heard(backing, t0 + 2), 0);
  // Turned back on before the count-in is over: nothing goes silent at the first block.
  player.setMuted("backing", false);
  assert.equal(heard(backing, t0 + 2), 1);
  assert.equal(heard(backing, t0 + 8), 1);
  // The Piano mute is not held back by the count-in.
  player.setMuted("piano", true);
  assert.equal(heard(piano, context.currentTime), 0);
});

test("turns the backing off and on at once after the count-in", async () => {
  const context = fakeContext();
  const player = createPlayer(context, { fetch });
  player.setMuted("backing", true);
  player.start(await player.load(render));
  const t0 = context.sources[0].startedAt;
  const [, backing] = context.gains;
  context.currentTime = t0 + 3;
  player.setMuted("backing", false);
  assert.equal(heard(backing, context.currentTime), 1);
  assert.equal(heard(backing, t0 + 8), 1, "no silence left over from the count-in");
  player.setMuted("backing", true);
  assert.equal(heard(backing, context.currentTime), 0);
  player.setMuted("backing", false);
  assert.equal(heard(backing, context.currentTime), 1);
});

test("schedules nothing on the backing when Backing is on", async () => {
  const context = fakeContext();
  const player = createPlayer(context, { fetch });
  player.start(await player.load(render));
  const t0 = context.sources[0].startedAt;
  for (const t of [t0, t0 + 2, t0 + 8]) assert.equal(heard(context.gains[1], t), 1);
});

test("a load that lands late changes nothing about the run that is playing", async () => {
  // Play at 60 bpm, Stop while it loads, Play at 240: the 60 bpm stems arrive after the 240 bpm
  // run has started. Its eight-second count-in must not take the place of the playing two.
  const context = fakeContext();
  let release;
  const held = new Promise((done) => (release = done));
  const player = createPlayer(context, {
    fetch: async (url) => (url.includes("/slow/") ? (await held, new Response(`audio of ${url}`)) : fetch(url)),
  });
  const slow = {
    durationSeconds: 40,
    stems: { piano: "https://x/slow/piano.mp3", backing: "https://x/slow/backing.mp3" },
    blocks: [{ repeat: 0, index: 0, startSeconds: 8 }],
  };
  const stale = player.load(slow);
  player.start(await player.load(render));
  release();
  await stale;
  const t0 = context.sources[0].startedAt;
  const [piano, backing] = context.gains;
  assert.equal(context.sources[0].buffer.decodedFrom, "audio of https://x/piano.mp3");
  context.currentTime = t0 + 3;
  player.setMuted("backing", true);
  assert.equal(heard(backing, context.currentTime), 0, "Backing off after the count-in is silent at once");
  assert.equal(heard(piano, context.currentTime), 1);
});

test("wakes a suspended clock at once, for the click that is about to load a drill", () => {
  // iOS Safari only starts audio from inside the gesture, so this cannot wait for a load.
  const context = fakeContext();
  let resumed = 0;
  context.resume = () => {
    resumed++;
    context.state = "running";
    return Promise.resolve();
  };
  const player = createPlayer(context, { fetch });
  player.wake();
  assert.equal(resumed, 1, "resumed in the same call, with nothing awaited first");
  player.wake();
  assert.equal(resumed, 1, "a running clock is left alone");
  context.state = "interrupted"; // what iOS reports after a call or another app takes the audio
  player.wake();
  assert.equal(resumed, 2);
});

test("starts both stems at a chosen point, at the same instant, and reads the clock from there", async () => {
  const context = fakeContext();
  const player = createPlayer(context, { fetch });
  player.start(await player.load(render), 5.5);
  const [piano, backing] = context.sources;
  assert.deepEqual([piano.offset, backing.offset], [5.5, 5.5]);
  assert.equal(piano.startedAt, backing.startedAt);
  assert.equal(player.position(), 5.5, "never a moment before the chosen point");
  assert.equal(player.sounding(), false);
  context.currentTime = piano.startedAt + 1;
  assert.equal(player.position(), 6.5);
  assert.equal(player.sounding(), true);
});

test("jumps to another point of the playing run with both stems together", async () => {
  const context = fakeContext();
  let ended = 0;
  const player = createPlayer(context, { fetch, onEnded: () => ended++ });
  player.start(await player.load(render));
  context.currentTime += 4;
  player.seek(7);
  const [oldPiano, oldBacking, piano, backing] = context.sources;
  assert.deepEqual([oldPiano.stopped, oldBacking.stopped], [true, true]);
  assert.equal(piano.buffer, oldPiano.buffer);
  assert.equal(backing.buffer, oldBacking.buffer);
  assert.deepEqual([piano.offset, backing.offset], [7, 7]);
  assert.equal(piano.startedAt, backing.startedAt);
  assert.equal(player.position(), 7);
  oldPiano.onended();
  assert.equal(ended, 0, "the stems it left are not the end of the run");
  assert.equal(player.playing(), true);
});

test("a point past the count-in is silent at once on a stem that is off, and muting goes on working", async () => {
  const context = fakeContext();
  const player = createPlayer(context, { fetch });
  player.setMuted("backing", true);
  player.start(await player.load(render), 2); // the very first block: the count-in is not heard
  const t0 = context.sources[0].startedAt;
  let [piano, backing] = context.gains;
  assert.equal(heard(backing, t0), 0);
  assert.equal(heard(piano, t0), 1);
  context.currentTime = t0 + 1;
  player.setMuted("piano", true);
  player.seek(6);
  [piano, backing] = context.gains.slice(-2);
  const t1 = context.sources.at(-1).startedAt;
  assert.deepEqual([heard(piano, t1), heard(backing, t1)], [0, 0], "both stay off after a jump");
  player.setMuted("backing", false);
  assert.deepEqual([heard(piano, t1 + 1), heard(backing, t1 + 1)], [0, 1]);
});

test("can still jump back once the stems have run out", async () => {
  const context = fakeContext();
  const player = createPlayer(context, { fetch });
  player.start(await player.load(render));
  context.sources[0].onended();
  assert.equal(player.playing(), false);
  player.seek(3);
  assert.equal(player.playing(), true);
  assert.equal(player.position(), 3);
});
