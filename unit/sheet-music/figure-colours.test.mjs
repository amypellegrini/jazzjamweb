import { test } from "node:test";
import assert from "node:assert/strict";
import { allExamples, needsPython } from "./probe.mjs";

// Every example is drawn plain unless its lesson text explains particular notes or chords; only
// those are coloured (docs/course-style-guide.md, "Highlight only what the text explains";
// amypellegrini/jazzjamweb#92, sign-offs 17-12-2026 and 18-12-2026). Each coloured block is listed
// here as [melody note, chord symbol], in order, with the lesson text that explains it; every
// example not listed must be entirely black. The PR body of #163 carries the same table.
const coloured = {
  // Lesson 1: the build-up steps, each in the colour its caption and label give it.
  "basic-shape": [["C5", "C6"], ["C5", null], ["C5", null]],
  "basic-shape-from-below": [["C4", "C6"], ["A4", null], ["C5", null]],
  // Lesson 3: C6 and G7♭9, and each scale note in the colour of the chord it belongs to.
  "detail-c6-bdim7": [
    ["A4", "C6"], ["B4", "G7b9"],
    ["C4", null], ["D4", null], ["E4", null], ["F4", null], ["G4", null], ["Ab4", null], ["A4", null], ["B4", null],
  ],
  // Lesson 4: "Drop the root from Cmaj9": the root C, in red.
  "detail-rootless": [["D5", "Cmaj9"]],
  // Lesson 5: "G♯m7 into Am7 and B6 into C6"; descending, B♭m7/A♭ into Am7/G and B♭m7/F into Am7/E.
  chromatic: [["G#5", "G#m7"], ["A5", "Am7"], ["B5", "B6"], ["C6", "C6"]],
  "chromatic-descending": [["Ab5", "Bbm7/Ab"], ["G5", "Am7/G"], ["F5", "Bbm7/F"], ["E5", "Am7/E"]],
  // Lesson 6 (approved 18-12-2026): C♯m7 approaching Dm7; D♭6/A♭ approaching C6/G.
  "two-five-one": [["G#5", "C#m7"], ["A5", "Dm7"]],
  "two-five-one-descending": [["Ab5", "Db6/Ab"], ["G5", "C6/G"]],
  // Part 2: chord tones against passing tones; the notes D°7 and Dm7 share; Am7 on the fifth
  // degree and in C major; the notes Dm7 and Am7 share; Am7 on E and G; G7 on B.
  "m7-group-tones": [["D4", null], ["E4", null], ["F4", null], ["G4", null], ["A4", null], ["B4", null], ["C5", null]],
  "detail-m7-ddim-dm7": [["B4", "Ddim7"], ["C5", "Dm7"]],
  "m7-dorian-am7": [["G5", "Am7"]],
  "m7-c-diatonic": [["G5", "Am7"]],
  "detail-m7-dm7-am7": [["C5", "Dm7"], ["G5", "Am7"]],
  "m7-group-am7": [["E5", "Am7/E"], ["G5", "Am7/G"]],
  "m7-group-g7": [["B5", "G7/B"]],
  // Part 3: the same, on G7.
  "dom7-group-tones": [["G4", null], ["A4", null], ["B4", null], ["C5", null], ["D5", null], ["E5", null], ["F5", null]],
  "detail-dom7-gdim-g7": [["E5", "Gdim7"], ["F5", "G7"]],
  "dom7-mixolydian-dm7": [["C6", "Dm7"]],
  "dom7-c-diatonic": [["C5", "Dm7"]],
  "detail-dom7-g7-dm7": [["F4", "G7"], ["C5", "Dm7"]],
  "dom7-group-dm7": [["A4", "Dm7/A"], ["C5", "Dm7/C"]],
  "dom7-group-c6": [["E5", "C6/E"]],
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
  for (const key of ["chromatic", "chromatic-descending", "two-five-one", "two-five-one-descending"]) {
    for (const [melody, symbol, rh, lh] of examples[key].blocks) {
      if (coloured[key].some(([m, s]) => m === melody && s === symbol)) {
        assert.ok(rh.every(Boolean) && lh, `${key}: ${symbol} on ${melody}`);
      }
    }
  }
});
