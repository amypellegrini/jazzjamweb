import { test, expect } from "@playwright/test";
import { readFileSync, readdirSync } from "node:fs";

// What the student hears against what the page lights: in the MP3 of every example, each block
// has to sound when its cursor timing says, the swung offbeats included
// (amypellegrini/jazzjamweb#177). MuseScore could drop the swing it is asked for without an
// error, so this listens to the rendered audio itself, decoded by the browser that plays it.
const ASSETS = "src/assets/articles/block-chords";
const json = (file: string) => JSON.parse(readFileSync(`${ASSETS}/${file}`, "utf8"));
const BEAT = 60 / 92;
// An even eighth and a swung one are 109 ms apart at 92 bpm: a tolerance well under half of that
// tells them apart.
const TOLERANCE = 0.04;

const examples = readdirSync(ASSETS)
  .filter((f) => f.endsWith(".mp3"))
  .map((f) => f.slice(0, -4))
  .map((k) => {
    const chords: number[][] = json(`${k}.keys.json`).chords;
    const starts: number[] = json(`${k}.cursor.json`).map((e: { t: number }) => e.t);
    // Blocks only: a lone left-hand note is too soft under the block still ringing to time.
    const blocks = starts.filter((_, i) => chords[i].length >= 4);
    const offbeat = blocks.filter((t) => Math.abs(t / BEAT - Math.round(t / BEAT)) > 0.1);
    return { k, blocks, offbeat };
  })
  .filter(({ offbeat }) => offbeat.length > 0);

test("there are examples with blocks on the offbeats", () => {
  expect(examples.length).toBeGreaterThan(0);
});

test("every block of the swung examples sounds when the cursor reaches it", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/privacy-policy/");
  for (const { k, blocks } of examples) {
    const late = await page.evaluate(
      async ({ url, blocks }) => {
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
        // The render starts a moment into the file, by the same amount for every block.
        const lead = strike(0.05, 0.05);
        return blocks.map((t) => strike(t + lead, 0.15) - lead - t);
      },
      { url: `/${ASSETS.replace("src/", "")}/${k}.mp3`, blocks },
    );
    for (const [i, off] of late.entries())
      expect.soft(Math.abs(off), `${k}: the block at ${blocks[i]} s is ${Math.round(off * 1000)} ms off`).toBeLessThan(TOLERANCE);
  }
});
