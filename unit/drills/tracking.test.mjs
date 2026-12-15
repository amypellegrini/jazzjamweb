import { test } from "node:test";
import assert from "node:assert/strict";
import { createTracker, eventsUrl, post } from "../../src/assets/js/drills/tracking.mjs";

// Drill usage events (amypellegrini/jazzjamweb#153), stored by the render service
// (amypellegrini/musicpracticepro#867):
//   POST <endpoint>/drills/events  {"events":[…]} (1–50), sent as text/plain, response ignored.
const SCORE = "/assets/courses/block-chords/drills/c6-positions/Bb.musicxml";
const AT = new Date("2026-12-15T10:20:30.400Z");

/** A tracker whose batches land in `sent`, flushed by hand: no timer ever fires on its own. */
function recording(options = {}) {
  const sent = [];
  const timers = [];
  const tracker = createTracker({
    endpoint: "https://render.example/v1",
    send: (url, body) => sent.push({ url, body: JSON.parse(body) }),
    now: () => AT,
    setTimer: (fn) => timers.push(fn),
    clearTimer: () => {},
    ...options,
  });
  return { tracker, sent, timers };
}

test("posts to drills/events beside drills/render on the same endpoint", () => {
  assert.equal(eventsUrl("https://render.example/v1"), "https://render.example/v1/drills/events");
  assert.equal(eventsUrl("https://render.example/v1/"), "https://render.example/v1/drills/events");
});

test("sends each event with its type, the browser's UTC time and the score, then its props", () => {
  const { tracker, sent } = recording();
  tracker.track("drill_started", SCORE, { key: "Bb", tempo: 120, repeats: 4 });
  tracker.flush();
  assert.deepEqual(sent, [
    {
      url: "https://render.example/v1/drills/events",
      body: {
        events: [
          { type: "drill_started", at: "2026-12-15T10:20:30.400Z", score: SCORE, key: "Bb", tempo: 120, repeats: 4 },
        ],
      },
    },
  ]);
});

test("sends every event type of the contract with exactly its props", () => {
  const { tracker, sent } = recording();
  const run = { key: "C", tempo: 60, repeats: 1 };
  tracker.track("drill_started", SCORE, run);
  tracker.track("drill_finished", SCORE, run);
  tracker.track("drill_stopped", SCORE, { ...run, playedMs: 1234 });
  tracker.track("setting_changed", SCORE, { setting: "tempo", value: 66 });
  tracker.track("mute_changed", SCORE, { track: "piano", muted: true });
  tracker.track("audio_ready", SCORE, { waitMs: 800 });
  tracker.track("wait_abandoned", SCORE, { waitMs: 9000 });
  tracker.track("error_shown", SCORE, { code: "render_refused" });
  tracker.flush();
  const strip = ({ at, score, ...rest }) => rest;
  assert.deepEqual(sent[0].body.events.map(strip), [
    { type: "drill_started", ...run },
    { type: "drill_finished", ...run },
    { type: "drill_stopped", ...run, playedMs: 1234 },
    { type: "setting_changed", setting: "tempo", value: 66 },
    { type: "mute_changed", track: "piano", muted: true },
    { type: "audio_ready", waitMs: 800 },
    { type: "wait_abandoned", waitMs: 9000 },
    { type: "error_shown", code: "render_refused" },
  ]);
});

test("sends nothing the contract does not name: no stray prop, no unknown type", () => {
  const { tracker, sent } = recording();
  tracker.track("drill_started", SCORE, { key: "C", tempo: 60, repeats: 1, email: "a@b.c", visitor: "x" });
  tracker.track("page_viewed", SCORE, {});
  tracker.flush();
  assert.equal(sent[0].body.events.length, 1);
  assert.deepEqual(Object.keys(sent[0].body.events[0]), ["type", "at", "score", "key", "tempo", "repeats"]);
});

test("gathers the events of a moment into one request, sent when its timer fires", () => {
  const { tracker, sent, timers } = recording();
  tracker.track("mute_changed", SCORE, { track: "piano", muted: true });
  tracker.track("mute_changed", SCORE, { track: "piano", muted: false });
  assert.equal(sent.length, 0);
  assert.equal(timers.length, 1);
  timers[0]();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].body.events.length, 2);
  tracker.flush(); // nothing left to send
  assert.equal(sent.length, 1);
});

test("never puts more than 50 events in one request", () => {
  const { tracker, sent } = recording();
  for (let i = 0; i < 120; i++) tracker.track("mute_changed", SCORE, { track: "backing", muted: i % 2 === 0 });
  tracker.flush();
  assert.deepEqual(
    sent.map((s) => s.body.events.length),
    [50, 50, 20],
  );
});

test("does nothing at all without an endpoint: the stand-in has nowhere to send to", () => {
  for (const endpoint of ["", "   ", undefined, null]) {
    const { tracker, sent, timers } = recording({ endpoint });
    tracker.track("drill_started", SCORE, { key: "C", tempo: 60, repeats: 1 });
    tracker.flush();
    assert.deepEqual(sent, []);
    assert.deepEqual(timers, []);
  }
});

test("never throws: not when sending throws, nor when the clock or the timer does", () => {
  const throwing = () => {
    throw new Error("blocked");
  };
  for (const broken of [{ send: throwing }, { now: throwing }, { setTimer: throwing }]) {
    const { tracker } = recording(broken);
    assert.doesNotThrow(() => tracker.track("drill_started", SCORE, { key: "C", tempo: 60, repeats: 1 }));
    assert.doesNotThrow(() => tracker.flush());
  }
  assert.doesNotThrow(() => createTracker({ endpoint: "not a url", send: throwing }).track("x", SCORE, {}));
});

test("posts the body as plain text with keepalive and no credentials, so nothing needs a preflight or a cookie", async () => {
  const calls = [];
  post("https://render.example/v1/drills/events", '{"events":[]}', {
    fetch: (url, init) => {
      calls.push({ url, init });
      return Promise.resolve(new Response(null, { status: 204 }));
    },
    navigator: {},
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://render.example/v1/drills/events");
  assert.deepEqual(calls[0].init, {
    method: "POST",
    body: '{"events":[]}',
    headers: { "Content-Type": "text/plain;charset=UTF-8" },
    keepalive: true,
    mode: "no-cors",
    credentials: "omit",
  });
});

test("swallows a rejected post: an ad blocker or no network is not the page's error", async () => {
  let rejected;
  post("https://render.example/v1/drills/events", "{}", {
    fetch: () => (rejected = Promise.reject(new TypeError("Failed to fetch"))),
    navigator: {},
  });
  await assert.doesNotReject(async () => {
    await new Promise((done) => setTimeout(done, 0));
  });
  assert.ok(rejected);
});

test("falls back to sendBeacon when fetch is missing or throws, and gives up quietly without either", () => {
  const beacons = [];
  const navigator = { sendBeacon: (url, body) => (beacons.push({ url, body }), true) };
  post("https://render.example/v1/drills/events", "{1}", { fetch: null, navigator });
  post("https://render.example/v1/drills/events", "{2}", {
    fetch: () => {
      throw new TypeError("keepalive unsupported");
    },
    navigator,
  });
  assert.deepEqual(beacons.map((b) => b.body), ["{1}", "{2}"]);
  assert.doesNotThrow(() => post("https://render.example/v1/drills/events", "{3}", { fetch: null, navigator: {} }));
  assert.doesNotThrow(() =>
    post("https://render.example/v1/drills/events", "{4}", {
      fetch: null,
      navigator: {
        sendBeacon: () => {
          throw new Error("blocked");
        },
      },
    }),
  );
});
