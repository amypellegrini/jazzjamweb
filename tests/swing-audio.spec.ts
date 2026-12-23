import { test, expect } from "@playwright/test";
import { readFileSync, readdirSync } from "node:fs";
import { onsets } from "../src/assets/js/drills/musicxml.mjs";

// What the student hears against what the page lights: in the MP3 of every example, each block
// and each single note on an offbeat has to sound when its cursor timing says
// (amypellegrini/jazzjamweb#177). MuseScore could drop the swing it is asked for without an
// error, so this listens to the rendered audio itself, decoded by the browser that plays it.
const ASSETS = "src/assets/articles/block-chords";
const read = (file: string) => readFileSync(`${ASSETS}/${file}`, "utf8");
const BEAT = 60 / 92;
// An even eighth and a swung one are 109 ms apart at 92 bpm: a tolerance well under half of that
// tells them apart.
const TOLERANCE = 0.04;
// A single note is too soft under the block still ringing to time by its strike, so its own pitch
// is compared in the tenth of a second before its time and the one after. A swung note is at least
// 19 dB louder after; one played even has already begun, and is within 5 dB.
const RISE = 12;

const examples = readdirSync(ASSETS)
  .filter((f) => f.endsWith(".mp3"))
  .map((f) => f.slice(0, -4))
  .map((k) => {
    const starts: number[] = JSON.parse(read(`${k}.cursor.json`)).map((e: { t: number }) => e.t);
    const chords = onsets(read(`${k}.musicxml`)).map(({ pitches, top }, i) => {
      const beat = starts[i] / BEAT;
      return { t: starts[i], block: pitches.length >= 4, offbeat: Math.abs(beat - Math.round(beat)) > 0.1, top };
    });
    const blocks = chords.filter((c) => c.block).map((c) => c.t);
    const notes = chords
      .filter((c) => c.offbeat && !c.block)
      .map((c) => ({ t: c.t, hz: 440 * 2 ** ((c.top - 69) / 12) }));
    return { k, blocks, notes, swung: chords.some((c) => c.offbeat) };
  })
  .filter(({ swung }) => swung);

test("there are examples with blocks and with single notes on the offbeats", () => {
  expect(examples.some(({ blocks }) => blocks.length > 0)).toBe(true);
  expect(examples.some(({ notes }) => notes.length > 0)).toBe(true);
});

test("every block and offbeat single note of the swung examples sounds when the cursor reaches it", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/privacy-policy/");
  for (const { k, blocks, notes } of examples) {
    const { late, rises } = await page.evaluate(
      async ({ url, blocks, notes }) => {
        const audio = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(
          await (await fetch(url)).arrayBuffer(),
        );
        const x = new Float32Array(audio.length); // both channels: the piano is spread across them
        for (let c = 0; c < audio.numberOfChannels; c++)
          audio.getChannelData(c).forEach((sample, i) => (x[i] += sample / audio.numberOfChannels));
        // The high-frequency level every 2 ms, and the time near `t` where it rises the most: a
        // hammer strike.
        const hop = Math.round(audio.sampleRate * 0.002);
        const step = hop / audio.sampleRate;
        const level = Array.from({ length: Math.floor(x.length / hop) }, (_, i) => {
          let sum = 0;
          for (let j = Math.max(1, i * hop); j < (i + 1) * hop; j++) sum += (x[j] - x[j - 1]) ** 2;
          return Math.sqrt(sum / hop);
        });
        const strike = (t: number, within: number) => {
          let best = -Infinity;
          let at = 0;
          for (let i = Math.max(6, Math.round((t - within) / step)); i <= (t + within) / step && i + 6 < level.length; i++) {
            let rise = 0;
            for (let n = 0; n < 6; n++) rise += level[i + n] - level[i - 1 - n];
            if (rise > best) [best, at] = [rise, i * step];
          }
          return at;
        };
        // How strongly the pitch `hz` sounds in the tenth of a second from `t` (a windowed Fourier term).
        const pitch = (hz: number, t: number) => {
          const from = Math.round(t * audio.sampleRate);
          const n = Math.round(0.1 * audio.sampleRate);
          let [re, im] = [0, 0];
          for (let i = 0; i < n; i++) {
            const v = (x[from + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
            const phase = (2 * Math.PI * hz * i) / audio.sampleRate;
            re += v * Math.cos(phase);
            im += v * Math.sin(phase);
          }
          return Math.hypot(re, im);
        };
        // The render starts a moment into the file, by the same amount for every block.
        const lead = strike(0.05, 0.05);
        return {
          late: blocks.map((t) => strike(t + lead, 0.15) - lead - t),
          rises: notes.map(({ t, hz }) => 20 * Math.log10(pitch(hz, t + lead) / pitch(hz, t + lead - 0.1))),
        };
      },
      { url: `/${ASSETS.replace("src/", "")}/${k}.mp3`, blocks, notes },
    );
    for (const [i, off] of late.entries())
      expect.soft(Math.abs(off), `${k}: the block at ${blocks[i]} s is ${Math.round(off * 1000)} ms off`).toBeLessThan(TOLERANCE);
    for (const [i, rise] of rises.entries())
      expect.soft(rise, `${k}: how much louder the note at ${notes[i].t} s gets at its time, in dB`).toBeGreaterThan(RISE);
  }
});
