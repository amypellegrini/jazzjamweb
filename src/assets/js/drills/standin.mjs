// STAND-IN for the Drills render endpoint (amypellegrini/musicpracticepro#859), which runs the
// JazzJam app's engine and does not exist yet. It answers the same contract from inside the
// page, so the Drills box can be built, tested and demonstrated before the server is live.
//
// It is not the real audio. The "piano" is a plain tone on each block's melody note and the
// "backing" is a click: a side-stick-like count-in (two half notes, then four quarters), then a
// tick on every beat. The timing follows the contract exactly: eight beats of count-in, the
// first block right after it, repeats rendered into the one track, and two stems of the same
// length that run on past durationSeconds (where the music ends) while the last note rings.
//
// The box uses it only when the site is built without DRILLS_RENDER_URL, and says so on the page.

export const STANDIN_ENDPOINT = "https://drills-standin.invalid";

// What the stand-in "knows how to render": per exercise, each block's length in beats and its
// melody note in semitones above the key's tonic. The real endpoint has the engine for this,
// and names an exercise by its file in the engine's exercises/ folder. Under the one name the
// engine has today, the stand-in plays the course's Exercise 1 (nine blocks a pass); the
// engine's own placeholder is a different, eleven-block exercise.
const EXERCISES = {
  Block_Chords_Placeholder: {
    beats: [1, 1, 1, 1, 1, 1, 1, 1, 4],
    melody: [12, 16, 19, 21, 24, 21, 19, 16, 12],
  },
};
// Semitones from middle C to each key's tonic, placed as the drill's sheet music places them.
const KEYS = { C: 0, Db: 1, D: 2, Eb: 3, E: 4, F: 5, Gb: -6, G: -5, Ab: -4, A: -3, Bb: -2, B: -1 };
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
 * (the browser's URL.createObjectURL by default).
 */
export function createStandinFetch({ createObjectURL = (blob) => URL.createObjectURL(blob) } = {}) {
  const rendered = new Map(); // like the endpoint's cache: one render per request

  return async function standinFetch(input) {
    const url = new URL(String(input));
    const exercise = url.searchParams.get("exercise");
    const key = url.searchParams.get("key");
    const tempo = Number(url.searchParams.get("tempo"));
    const repeats = Number(url.searchParams.get("repeats"));
    if (!url.pathname.endsWith("/drills/render")) return json(404, { error: "not found" });
    if (!(exercise in EXERCISES)) return json(400, { error: `unknown exercise: ${exercise}` });
    if (!(key in KEYS)) return json(400, { error: `unknown key: ${key}` });
    if (!Number.isInteger(tempo) || tempo < 40 || tempo > 240)
      return json(400, { error: "tempo must be between 40 and 240" });
    if (!REPEATS.includes(repeats)) return json(400, { error: "repeats must be 1, 4 or 8" });
    if (rendered.has(url.search)) return json(200, rendered.get(url.search));

    const { beats, melody } = EXERCISES[exercise];
    const beat = 60 / tempo;
    const pass = beats.reduce((a, b) => a + b, 0);
    const durationSeconds = (COUNT_IN_BEATS + repeats * pass) * beat; // where the music ends
    const piano = new Float32Array(Math.round((durationSeconds + RING_SECONDS) * RATE));
    const backing = new Float32Array(piano.length);

    for (const b of COUNT_IN_STICKS) click(backing, b * beat, 0.9, 0.04);
    const blocks = [];
    for (let repeat = 0; repeat < repeats; repeat++) {
      let at = COUNT_IN_BEATS + repeat * pass;
      for (let b = 0; b < pass; b++) click(backing, (at + b) * beat, b % 4 ? 0.3 : 0.5, 0.03);
      beats.forEach((length, index) => {
        blocks.push({ repeat, index, startSeconds: at * beat });
        // The very last block rings on into the tail.
        const last = repeat === repeats - 1 && index === beats.length - 1;
        tone(piano, at * beat, length * beat + (last ? RING_SECONDS : 0), 60 + KEYS[key] + melody[index]);
        at += length;
      });
    }

    const body = {
      exercise,
      key,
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
