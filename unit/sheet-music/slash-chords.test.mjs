import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { misnamed } from "./score-blocks.mjs";

// Owner ruling for the course's Part 4: a score that notates any slash chord marks every inverted
// block with its slash chord (Dm7/C, G7/B …), and leaves root-position blocks plain. Read straight
// from the rendered MusicXML, the file the site publishes, so the check sees the symbols the
// reader sees. A block is every note sounding from one onset, both hands, at least two of them; its
// lowest note is the bass. A block with a symbol must name that bass when it is not the root. A
// block without one sounds under the last symbol written, so it must be that chord in root
// position: an inverted block left unnamed is as wrong as a misnamed one (QA gap S10, 17-12-2026).
const dir = path.join(import.meta.dirname, "../../src/assets/articles/block-chords");
// Part 5's figure of the descending approach to C6 over G follows the later full-scale rule instead
// (owner, 21-12-2026): each bar's governing chord, then only the highlighted approach and its
// target, named D flat 6 over A flat and C6 over G as the owner named them in Lesson 6. Its other
// blocks are left unnamed on purpose; unit/courses/part5-scores.test.mjs pins its symbols. So does
// Lesson 26's descending chromatic line, which names only its approaches and their targets
// (A flat 7 over C to G7 over B; B flat minor 7 over A flat to A minor 7 over G, and over F to E),
// after each bar's governing chord on a first beat that opens on its seventh.
const FULL_SCALE_RULE = new Set([
  "progression-descending-two-five-one.musicxml", "progression-descending-chromatic.musicxml",
]);
const part4 = readdirSync(dir).filter(
  (f) => f.endsWith(".musicxml") && f.includes("progression-") && !FULL_SCALE_RULE.has(f),
);

// The rule on hand-made scores, so it is known to catch what it is for.
const score = (...measures) =>
  measures
    .map((m, i) => `<measure number="${i + 1}">${m}</measure>`)
    .join("");
const harmonyXml = (root, kind, bass) =>
  `<harmony><root><root-step>${root}</root-step></root><kind text="${kind}">x</kind>${
    bass ? `<bass><bass-step>${bass}</bass-step></bass>` : ""
  }</harmony>`;
const noteXml = (step, octave, chord = false) =>
  `<note>${chord ? "<chord/>" : ""}<pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>1</duration></note>`;
const block = (...ns) => ns.map(([s, o], i) => noteXml(s, o, i > 0)).join("");

test("the rule passes named inversions and unnamed root-position blocks", () => {
  const xml = score(
    harmonyXml("D", "m7") + block(["D", 5], ["C", 5], ["A", 4], ["F", 4], ["D", 4]) +
      harmonyXml("D", "m7", "F") + block(["F", 5], ["D", 5], ["C", 5], ["A", 4], ["F", 4]),
    harmonyXml("D", "m7") + block(["D", 5], ["C", 5], ["A", 4], ["F", 4], ["D", 4]) +
      block(["D", 6], ["C", 6], ["A", 5], ["F", 5], ["D", 5]),
  );
  assert.deepEqual(misnamed(xml), []);
});

test("the rule flags an inverted block left without a symbol beside slash chords", () => {
  const xml = score(
    harmonyXml("D", "m7") + block(["D", 5], ["C", 5], ["A", 4], ["F", 4], ["D", 4]) +
      block(["F", 5], ["D", 5], ["C", 5], ["A", 4], ["F", 4]),
    harmonyXml("C", "6", "E") + block(["E", 5], ["C", 5], ["A", 4], ["G", 4], ["E", 4]),
  );
  assert.deepEqual(misnamed(xml), ["m1 unnamed block over F under Dm7"]);
});

test("the rule flags a symbol that names the wrong bass, or a slash on a root position", () => {
  const xml = score(
    harmonyXml("G", "7", "B") + block(["G", 4], ["F", 4], ["D", 4], ["B", 3], ["G", 3]) +
      harmonyXml("G", "7") + block(["B", 4], ["G", 4], ["F", 4], ["D", 4], ["B", 3]),
  );
  assert.deepEqual(misnamed(xml), ["m1 G7/B over G", "m1 G7 over B"]);
});

test("the rule leaves a score with no slash chord alone", () => {
  const xml = score(
    harmonyXml("D", "m7") + block(["D", 5], ["C", 5], ["A", 4], ["F", 4], ["D", 4]) +
      block(["F", 5], ["D", 5], ["C", 5], ["A", 4], ["F", 4]),
  );
  assert.deepEqual(misnamed(xml), []);
});

test("the rule reads only the named blocks of a full-scale figure, and still flags a wrong name", () => {
  const dm7 = block(["D", 5], ["C", 5], ["A", 4], ["F", 4], ["D", 4]);
  const onF = block(["F", 5], ["D", 5], ["C", 5], ["A", 4], ["F", 4]);
  const onA = block(["A", 5], ["F", 5], ["D", 5], ["C", 5], ["A", 4]);
  const xml = score(harmonyXml("D", "m7") + dm7 + harmonyXml("D", "m7", "F") + onF + onA);
  assert.deepEqual(misnamed(xml), ["m1 unnamed block over A under Dm7/F"]);
  assert.deepEqual(misnamed(xml, { unnamed: false }), []);
  const wrong = score(harmonyXml("D", "m7") + dm7 + harmonyXml("D", "m7") + onF + onA);
  assert.deepEqual(misnamed(wrong + harmonyXml("C", "6", "E"), { unnamed: false }), ["m1 Dm7 over F"]);
});

// Part 4's scores of the whole line are full-scale figures (unit/sheet-music/full-scale-symbols.test.mjs):
// each bar's chord on its first beat, then a symbol only on the coloured blocks, as in Parts 2 and 3
// (owner decision 22-12-2026 on amypellegrini/jazzjamweb#92). The ruling still holds for every
// symbol they print: a named inverted block carries its slash chord (C♯m7/E, Dm7/F, F♯7/E, G7/F).
// It no longer asks them to name the blocks they leave black.
const fullScale = [
  "progression-line.musicxml", "progression-diminished.musicxml", "progression-diatonic.musicxml",
  "progression-chromatic.musicxml",
];

test("Part 4 has scores to check", () => {
  assert.ok(part4.length >= 8, `Part 4 scores found: ${part4.join(", ")}`);
});

for (const file of part4) {
  const xml = readFileSync(path.join(dir, file), "utf8");
  test(`${file}: every inverted block carries its slash chord, root position stays plain`, () => {
    assert.deepEqual(misnamed(xml, { unnamed: !fullScale.includes(file) }), []);
  });
}

test("the full-scale figures of Part 4 are among its scores", () => {
  for (const file of fullScale) assert.ok(part4.includes(file), file);
});
