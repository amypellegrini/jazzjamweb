import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

// Owner ruling for the course's Part 4: a score that notates any slash chord marks every inverted
// block with its slash chord (Dm7/C, G7/B …), and leaves root-position blocks plain. Read straight
// from the rendered MusicXML, the file the site publishes, so the check sees the symbols the
// reader sees. A block is every note sounding from the onset its chord symbol sits on, both hands;
// its lowest note is the bass the symbol must name.
const dir = path.join(import.meta.dirname, "../../src/assets/articles/block-chords");
const part4 = readdirSync(dir).filter((f) => f.endsWith(".musicxml") && f.includes("progression-"));

const STEP = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const ACC = { "-2": "bb", "-1": "b", "0": "", "1": "#" };
const tag = (xml, name) => xml.match(new RegExp(`<${name}>([^<]*)</${name}>`))?.[1];
const spell = (step, alter) => step + ACC[alter ?? "0"];

function blocks(xml) {
  const out = [];
  for (const [, number, measure] of xml.matchAll(/<measure number="(\d+)"[^>]*>(.*?)<\/measure>/gs)) {
    const symbols = [];
    const onsets = new Map(); // onset -> notes sounding from it
    let time = 0;
    let onset = 0;
    for (const [el] of measure.matchAll(/<harmony>.*?<\/harmony>|<note[ >].*?<\/note>|<backup>.*?<\/backup>/gs)) {
      if (el.startsWith("<backup>")) { time -= Number(tag(el, "duration")); continue; }
      if (el.startsWith("<harmony>")) {
        const root = spell(tag(el, "root-step"), tag(el, "root-alter"));
        const bassStep = tag(el, "bass-step");
        const bass = bassStep && spell(bassStep, tag(el, "bass-alter"));
        const kind = el.match(/<kind text="([^"]*)"/)?.[1] ?? "";
        symbols.push({ time, root, bass, text: `${root}${kind}${bass ? `/${bass}` : ""}` });
        continue;
      }
      if (!el.includes("<chord/>")) { onset = time; time += Number(tag(el, "duration")); }
      if (el.includes("<rest/>")) continue;
      const step = tag(el, "step"), alter = tag(el, "alter") ?? "0", octave = Number(tag(el, "octave"));
      const notes = onsets.get(onset) ?? [];
      notes.push({ name: spell(step, alter), midi: octave * 12 + STEP[step] + Number(alter) });
      onsets.set(onset, notes);
    }
    for (const s of symbols) {
      const notes = onsets.get(s.time) ?? [];
      if (notes.length < 2) continue; // a melody note on its own is not a block
      const lowest = notes.reduce((a, b) => (b.midi < a.midi ? b : a));
      out.push({ measure: Number(number), symbol: s, lowest: lowest.name });
    }
  }
  return out;
}

test("Part 4 has scores to check", () => {
  assert.ok(part4.length >= 10, `Part 4 scores found: ${part4.join(", ")}`);
});

for (const file of part4) {
  const xml = readFileSync(path.join(dir, file), "utf8");
  if (!/<bass>/.test(xml)) continue; // no slash chord in this score: the ruling does not apply
  test(`${file}: every inverted block carries its slash chord, root position stays plain`, () => {
    const wrong = blocks(xml)
      .filter(({ symbol, lowest }) => (lowest === symbol.root ? symbol.bass : symbol.bass !== lowest))
      .map(({ measure, symbol, lowest }) => `m${measure} ${symbol.text} over ${lowest}`);
    assert.deepEqual(wrong, []);
  });
}
