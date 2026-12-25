import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { allExamples, needsPython } from "./probe.mjs";

// Every example is drawn plain unless its lesson text explains particular notes or chords; only
// those are coloured (docs/course-style-guide.md, "Highlight only what the text explains";
// amypellegrini/jazzjamweb#92, sign-offs 17-12-2026 and 18-12-2026, desk check 18-12-2026). Each coloured block is listed
// here as [melody note, chord symbol], in order, with the lesson text that explains it; every
// example not listed must be entirely black. The PR body of #163 carries the same table.
const coloured = {
  // Lesson 1: the build-up steps, each in the colour its caption and label give it.
  "basic-shape": [["C5", "C6"], ["C5", null], ["C5", null]],
  "basic-shape-from-below": [["C4", "C6"], ["A4", null], ["C5", null]],
  // Lesson 2 (desk check 18-12-2026): "the four passing tones (D, F, A♭ and B) fall on the upbeat".
  "sixth-diminished-scale": [["D4", null], ["F4", null], ["Ab4", null], ["B4", null]],
  // Lesson 3: C6 and G7♭9, and each scale note in the colour of the chord it belongs to.
  "detail-c6-bdim7": [
    ["A4", "C6"], ["B4", "G7b9"],
    ["C4", null], ["D4", null], ["E4", null], ["F4", null], ["G4", null], ["Ab4", null], ["A4", null], ["B4", null],
  ],
  // Lesson 3 (desk check 18-12-2026): "whenever the melody hits a passing tone, voice it as G7♭9".
  diminished: [["D5", "G7b9"], ["F5", "G7b9"], ["Ab5", "G7b9"], ["B5", "G7b9"]],
  // Lesson 4: "Drop the root from Cmaj9": the root C, in red.
  "detail-rootless": [["D5", "Cmaj9"]],
  // Lesson 4 (desk check 18-12-2026): "on D the block is voiced D–E–G–B–D, and on B it is voiced B–D–E–G–B".
  "rootless-major-ninth": [["D5", "Cmaj9"], ["B5", "Cmaj9"]],
  // Lesson 4 (desk check 18-12-2026): "rootless Cmaj9 on D and B, and G7 on F. Keep the A♭ […] harmonised as G7♭9".
  "dominant-seventh": [["D5", "Cmaj9"], ["F5", "G7"], ["Ab5", "G7b9"], ["B5", "Cmaj9"]],
  // Lesson 5: "G♯m7 into Am7 and B6 into C6"; descending, B♭m7/A♭ into Am7/G and B♭m7/F into Am7/E.
  chromatic: [["G#5", "G#m7"], ["A5", "Am7"], ["B5", "B6"], ["C6", "C6"]],
  "chromatic-descending": [["Ab5", "Bbm7/Ab"], ["G5", "Am7/G"], ["F5", "Bbm7/F"], ["E5", "Am7/E"]],
  // Lesson 6 (approved 18-12-2026): C♯m7 approaching Dm7; D♭6/A♭ approaching C6/G.
  "two-five-one": [["G#5", "C#m7"], ["A5", "Dm7"]],
  "two-five-one-descending": [["Ab5", "Db6/Ab"], ["G5", "C6/G"]],
  // Part 2: chord tones against passing tones; the notes D°7 and Dm7 share; Am7 on the fifth
  // degree and in C major; the notes Dm7 and Am7 share; Am7 on E and G; G7 on B.
  // Desk check 18-12-2026: "A7♭9 on E and G and D°7 on B"; the paragraph above Example 40 only:
  // descending, "G7 on B, and Am7 on G and E" (owner's ruling, "Paragraph only").
  "m7-diminished": [["E5", "A7b9"], ["G5", "A7b9"], ["B5", "Ddim7"]],
  "m7-chromatic-up-down": [["B5", "G7/B"], ["G5", "Am7/G"], ["E5", "Am7/E"]],
  // Owner rulings 21-12-2026: "Example 38 should be re-worked to include the whole scale, with the
  // chromatic ascending approach and target notes highlighted": C♯m7 on E and on B, each with the
  // Dm7 it approaches.
  "m7-chromatic-ascending": [["E5", "C#m7/E"], ["F5", "Dm7/F"], ["B5", "C#m7/B"], ["C6", "Dm7/C"]],
  "m7-group-tones": [["D4", null], ["E4", null], ["F4", null], ["G4", null], ["A4", null], ["B4", null], ["C5", null]],
  "detail-m7-ddim-dm7": [["B4", "Ddim7"], ["C5", "Dm7"]],
  "m7-dorian-am7": [["G5", "Am7"]],
  "m7-c-diatonic": [["G5", "Am7"]],
  "detail-m7-dm7-am7": [["C5", "Dm7"], ["G5", "Am7"]],
  "m7-group-am7": [["E5", "Am7/E"], ["G5", "Am7/G"]],
  "m7-group-g7": [["B5", "G7/B"]],
  // Part 3: the same, on G7.
  // Desk check 18-12-2026: "D7♭9 on A and C and G°7 on E"; the paragraph above the closing figure only:
  // "ascending, Dm7 on A and C; descending, C6 on E and Dm7 on A" (owner's ruling, "Paragraph only").
  "dom7-diminished": [["A4", "D7b9"], ["C5", "D7b9"], ["E5", "Gdim7"]],
  "dom7-chromatic-ascending-descending": [["A4", "Dm7/A"], ["C5", "Dm7/C"], ["E5", "C6/E"], ["A4", "Dm7/A"]],
  // Sign-off 21-12-2026: "the whole scale ascending, with the chromatic passing tones highlighted",
  // and the same descending: F♯7 on E ascending, A♭7 on C descending; each with the G7 it
  // approaches ("Both the approach and the target harmony should be notated and highlighted").
  "dom7-chromatic-ascending": [["E5", "F#7/E"], ["F5", "G7/F"]],
  "dom7-chromatic-descending": [["C5", "Ab7/C"], ["B4", "G7/B"]],
  "dom7-group-tones": [["G4", null], ["A4", null], ["B4", null], ["C5", null], ["D5", null], ["E5", null], ["F5", null]],
  "detail-dom7-gdim-g7": [["E5", "Gdim7"], ["F5", "G7"]],
  "dom7-mixolydian-dm7": [["C6", "Dm7"]],
  "dom7-c-diatonic": [["C5", "Dm7"]],
  "detail-dom7-g7-dm7": [["F4", "G7"], ["C5", "Dm7"]],
  "dom7-group-dm7": [["A4", "Dm7/A"], ["C5", "Dm7/C"]],
  "dom7-group-c6": [["E5", "C6/E"]],
  // Part 4, Lesson 21 (owner decision 22-12-2026: the full-scale rule applies to Part 4, "chromatic
  // approaches paired with their targets"): "the chromatic passing tones for each scale", each
  // ascending approach of Parts 1 to 3 with the chord it approaches. Every other Part 4 figure is
  // plain: Lessons 17 to 20 name no chord beyond Dm7, G7 and C6.
  "progression-chromatic": [
    ["E5", "C#m7/E"], ["F5", "Dm7/F"], ["B5", "C#m7/B"], ["C6", "Dm7/C"],
    ["E5", "F#7/E"], ["F5", "G7/F"],
    ["G#5", "G#m7"], ["A5", "Am7"], ["B5", "B6"], ["C6", "C6"],
  ],
  // Part 5, Lessons 27 and 28 (amypellegrini/jazzjamweb#105): "G♯ is now harmonised as C♯m7, the
  // same shape as Dm7 a half step lower"; descending, "the G♯/A♭ chromatic passing tone approaches
  // the upcoming C6/G as D♭6/A♭". Each approach with its target, as Lesson 6. Lesson 26, as Lesson
  // 21: "descending, each approach comes from a half step above its chord tone". Every other Part 5
  // figure is plain: Lessons 22 to 25 name no chord beyond Dm7, G7 and C6.
  "progression-descending-chromatic": [
    ["C5", "Ab7/C"], ["B4", "G7/B"],
    ["Ab5", "Bbm7/Ab"], ["G5", "Am7/G"], ["F5", "Bbm7/F"], ["E5", "Am7/E"],
  ],
  "progression-two-five-one": [["G#5", "C#m7"], ["A5", "Dm7"]],
  "progression-descending-two-five-one": [["Ab5", "Db6/Ab"], ["G5", "C6/G"]],
};

const lit = (blocks) =>
  blocks.filter(([, , rh, lh]) => [rh, lh].flat().some(Boolean)).map(([melody, symbol]) => [melody, symbol]);

test("colours only the blocks the lesson text explains; every other example is plain", needsPython, () => {
  const examples = allExamples();
  for (const key of Object.keys(coloured)) assert.ok(key in examples, `${key} exists`);
  for (const [key, { blocks }] of Object.entries(examples)) {
    assert.deepEqual(lit(blocks), coloured[key] ?? [], key);
  }
});

// The approach chords are lit as whole blocks, both hands, like the Lesson 6 figures.
test("lights an explained chord in both hands", needsPython, () => {
  const examples = allExamples();
  for (const key of [
    "chromatic", "chromatic-descending", "two-five-one", "two-five-one-descending",
    "sixth-diminished-scale", "diminished", "rootless-major-ninth", "dominant-seventh",
    "m7-diminished", "m7-chromatic-up-down", "dom7-diminished", "dom7-chromatic-ascending-descending",
    "dom7-chromatic-ascending", "dom7-chromatic-descending", "m7-chromatic-ascending",
    "progression-chromatic", "progression-two-five-one", "progression-descending-two-five-one",
    "progression-descending-chromatic",
  ]) {
    // Every block lit at all (the first test pins which ones) is lit whole: a block can recur
    // plain, as Am7/G does on the way up in m7-chromatic-up-down.
    for (const [melody, symbol, rh, lh] of examples[key].blocks) {
      if ([rh, lh].flat().some(Boolean)) {
        assert.ok(rh.every(Boolean) && lh, `${key}: ${symbol} on ${melody}`);
      }
    }
  }
});

// The desk check of 18-12-2026 re-coloured only the eight figures above it names; every other
// figure must build exactly the MusicXML, colours included, it was rendered with at 8dee1ff.
const atDeskCheck = JSON.parse(readFileSync(path.join(import.meta.dirname, "fixtures/figure-xml.json"), "utf8"));
const recoloured = [
  "sixth-diminished-scale", "diminished", "rootless-major-ninth", "dominant-seventh",
  "m7-diminished", "m7-chromatic-up-down", "dom7-diminished", "dom7-chromatic-ascending-descending",
];
// The sign-off of 21-12-2026 moved the chord symbols of every full-scale figure: the governing
// chord on the first beat of each bar, then only the coloured blocks
// (unit/sheet-music/full-scale-symbols.test.mjs). Those figures are pinned without their symbols,
// as they were built before the rule (at 282e18a, or at a9dd3fb for the melody-only and left-hand
// scales): their notes and their colours did not move.
const beforeTheSymbolRule = JSON.parse(
  readFileSync(path.join(import.meta.dirname, "fixtures/figure-xml-unnamed.json"), "utf8"),
);
const unnamed = Object.keys(beforeTheSymbolRule);
// Part 4's four scores of the whole line are pinned there too, as main built them at f724ea3 (PR
// #165), before the rule reached them (owner decision 22-12-2026). Of the four, only
// `progression-chromatic` gained colour, so it is compared without its colours as well.
const colouredSince = ["progression-chromatic"];
// Added at that sign-off, so neither fixture holds them: their notes are pinned to the halves of the
// closing figure, and their colours to the approach and its target
// (unit/sheet-music/dom7-chromatic-full-scale.test.mjs). The same for Lesson 11's full scale, which
// the owner's rulings of the same day put in place of the detail `detail-m7-chromatic-up`
// (unit/sheet-music/m7-chromatic-full-scale.test.mjs).
const added = ["dom7-chromatic-ascending", "dom7-chromatic-descending", "m7-chromatic-ascending"];
// Part 5 (amypellegrini/jazzjamweb#105) came after both fixtures: its notes are pinned in
// fixtures/figure-notes.json to the renders the owner approved, and against Part 4's scores in
// unit/courses/part5-scores.test.mjs; its colours by the table above.
const part5 = (key) => key.includes("progression-descending-") || key.endsWith("progression-two-five-one");
test("leaves every figure the desk check did not name exactly as it was", needsPython, () => {
  const examples = allExamples();
  const others = Object.keys(examples).filter((k) => ![...recoloured, ...unnamed, ...added].includes(k) && !part5(k)).sort();
  assert.deepEqual(others, Object.keys(atDeskCheck).sort(), "every other figure is pinned");
  for (const key of others) {
    assert.equal(createHash("sha256").update(examples[key].xml).digest("hex"), atDeskCheck[key], key);
  }
});

test("changes nothing but the chord symbols of the full-scale figures", needsPython, () => {
  const examples = allExamples();
  for (const key of unnamed) {
    let withoutSymbols = examples[key].xml.replace(/<harmony>.*?<\/harmony>/gs, "");
    if (colouredSince.includes(key)) withoutSymbols = withoutSymbols.replace(/ color="[^"]*"/g, "");
    assert.equal(createHash("sha256").update(withoutSymbols).digest("hex"), beforeTheSymbolRule[key], key);
  }
});
