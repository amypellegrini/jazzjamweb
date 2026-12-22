// STAND-IN for the Drills render endpoint (amypellegrini/musicpracticepro#859), which runs the
// JazzJam app's engine and is not live yet. It answers the same contract (v2) from inside the
// page, so the Drills box can be built, tested and demonstrated before the server is.
//
// Like the endpoint, it renders the score it is asked for: it fetches that MusicXML from this site
// (the file published beside the key's SVG) and plays one block per note onset of it. It is not
// the real audio. The "piano" is a plain tone on each block's top note and the "backing" is a
// click: a side-stick-like count-in (two half notes, then four quarters), then a tick on every
// beat. Eighth notes are swung as the engine swings them (swing.mjs), unless the score is marked
// straight. The timing follows the contract: eight beats of count-in, the first block right after
// it, repeats rendered into the one track, and two stems of the same length that run on past
// durationSeconds (where the music ends) while the last note rings.
//
// The box uses it only when the site is built without DRILLS_RENDER_URL, and says so on the page.

import { isStraight, onsets, passBeats } from "./musicxml.mjs";
import { swung } from "./swing.mjs";

export const STANDIN_ENDPOINT = "https://drills-standin.invalid";

// The score paths the endpoint accepts: a MusicXML published under the courses' assets.
const SCORE_PATH = /^\/assets\/courses\/[^?#]*\.musicxml$/;
const REPEATS = [1, 4, 8];
const COUNT_IN_BEATS = 8;
const COUNT_IN_STICKS = [0, 2, 4, 5, 6, 7]; // two half notes, then four quarters
const RING_SECONDS = 1.5; // the stems outlast the music, as the engine's do
const RATE = 22050;

const json = (status, body) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** A mono 16-bit WAV of the samples (floats in -1..1). */
function wav(samples) {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (at, s) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++)
    view.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), true);
  return new Blob([view.buffer], { type: "audio/wav" });
}

/** A short burst of noise from `at` seconds: the stick of the count-in, or a quieter tick. */
function click(samples, at, level, seconds) {
  let seed = 1 + Math.round(at * 1000);
  const start = Math.round(at * RATE);
  const length = Math.round(seconds * RATE);
  for (let i = 0; i < length && start + i < samples.length; i++) {
    seed = (seed * 16807) % 2147483647;
    samples[start + i] += level * ((seed / 2147483647) * 2 - 1) * (1 - i / length) ** 2;
  }
}

/** A decaying tone (the note and its octave below, as the two hands double the melody). */
function tone(samples, at, seconds, midi) {
  const frequency = 440 * 2 ** ((midi - 69) / 12);
  const start = Math.round(at * RATE);
  const length = Math.round(seconds * RATE);
  for (let i = 0; i < length && start + i < samples.length; i++) {
    const t = i / RATE;
    const fade = Math.min(1, (length - i) / (0.01 * RATE)); // no click where the next block starts
    samples[start + i] +=
      0.45 * Math.exp(-2.5 * t) * fade *
      (Math.sin(2 * Math.PI * frequency * t) + 0.6 * Math.sin(Math.PI * frequency * t));
  }
}

/**
 * A `fetch` for STANDIN_ENDPOINT. createObjectURL turns a stem into a URL the player can fetch
 * (the browser's URL.createObjectURL by default); fetchScore fetches a score path from the site
 * (the page's own origin by default).
 */
export function createStandinFetch({
  createObjectURL = (blob) => URL.createObjectURL(blob),
  fetchScore = (path) => fetch(path),
} = {}) {
  const rendered = new Map(); // like the endpoint's cache: one render per request

  return async function standinFetch(input) {
    const url = new URL(String(input));
    const score = url.searchParams.get("score") ?? "";
    const tempo = Number(url.searchParams.get("tempo"));
    const repeats = Number(url.searchParams.get("repeats"));
    if (!url.pathname.endsWith("/drills/render")) return json(404, { error: "not found" });
    if (!SCORE_PATH.test(score) || score.includes(".."))
      return json(400, { error: `score must be a .musicxml path under /assets/courses/: ${score}` });
    if (!Number.isInteger(tempo) || tempo < 40 || tempo > 240)
      return json(400, { error: "tempo must be between 40 and 240" });
    if (!REPEATS.includes(repeats)) return json(400, { error: "repeats must be 1, 4 or 8" });
    if (rendered.has(url.search)) return json(200, rendered.get(url.search));

    let xml;
    try {
      const response = await fetchScore(score);
      if (response.status === 404) return json(404, { error: `the site has no score ${score}` });
      if (!response.ok) return json(502, { error: `the site answered ${response.status}` });
      xml = await response.text();
    } catch (cause) {
      return json(502, { error: `the site could not be reached: ${cause.message}` });
    }
    const time = isStraight(xml) ? (at) => at : swung;
    const notes = onsets(xml).map((onset) => ({ ...onset, beat: time(onset.beat) }));
    const pass = passBeats(xml);
    if (!notes.length || !(pass > 0)) return json(422, { error: `nothing to play in ${score}` });

    const beat = 60 / tempo;
    const durationSeconds = (COUNT_IN_BEATS + repeats * pass) * beat; // where the music ends
    const piano = new Float32Array(Math.round((durationSeconds + RING_SECONDS) * RATE));
    const backing = new Float32Array(piano.length);

    for (const b of COUNT_IN_STICKS) click(backing, b * beat, 0.9, 0.04);
    const blocks = [];
    for (let repeat = 0; repeat < repeats; repeat++) {
      const start = COUNT_IN_BEATS + repeat * pass;
      for (let b = 0; b < pass; b++) click(backing, (start + b) * beat, b % 4 ? 0.3 : 0.5, 0.03);
      notes.forEach(({ beat: at, top }, index) => {
        blocks.push({ repeat, index, startSeconds: (start + at) * beat });
        const length = (notes[index + 1]?.beat ?? pass) - at;
        // The very last block rings on into the tail.
        const last = repeat === repeats - 1 && index === notes.length - 1;
        tone(piano, (start + at) * beat, length * beat + (last ? RING_SECONDS : 0), top);
      });
    }

    const body = {
      score,
      tempo,
      repeats,
      countInBeats: COUNT_IN_BEATS,
      durationSeconds,
      stems: { piano: createObjectURL(wav(piano)), backing: createObjectURL(wav(backing)) },
      blocks,
    };
    rendered.set(url.search, body);
    return json(200, body);
  };
}
