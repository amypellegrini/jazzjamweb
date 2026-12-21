import { test } from "node:test";
import assert from "node:assert/strict";
import { allExamples, needsPython } from "./probe.mjs";

// A figure that shows the full scale carries chord symbols only on the blocks it colours
// (docs/course-style-guide.md, "Name only the highlighted chords on a full scale";
// amypellegrini/jazzjamweb#92, sign-off 21-12-2026: "For all examples showing the full scale, only
// add the chord symbols for notes being highlighted", course-wide by the owner's choice).
//
// The rule is the default: every example must keep it unless it is listed below with its reason.
// A new figure is therefore held to the rule until someone decides otherwise here.

// Not a scale: the chords a paragraph spells out or compares, side by side.
const isDetail = (key) => key.startsWith("detail-");

// A single symbol on the first block, naming the one chord the whole figure is played on. It
// labels the scale, not a block's harmonisation, and nothing in these figures names the blocks.
const openingSymbolOnly = {
  // Lesson 2: the melody alone; its coloured passing tones are single notes, with no chord to name.
  "sixth-diminished-scale": "C6",
  // The scale in the left hand, the chord only on the chord tones: nothing coloured.
  "scale-chord-tones": "C6",
  "m7-group-chord-tones": "Dm7",
  "dom7-group-chord-tones": "G7",
  // The group of 7 as a melody alone: nothing coloured.
  "m7-group-of-7": "Dm7",
  "m7-group-half-steps": "Dm7",
  "dom7-group-of-7": "G7",
  "dom7-group-half-steps": "G7",
  // One chord in each of its positions, not a scale.
  "c6-positions": "C6",
  "m7-positions": "Dm7",
  "dom7-positions": "G7",
};
// Exercises are plain, and name only their opening chord: the lesson text explains the voicings.
const isExercise = (key) => key.startsWith("exercise-");

// Seven different chords, one on each degree of C major: a chart of chords, not a scale
// harmonised. Their names are what the figure shows, so every one stays.
const chordCharts = ["m7-c-diatonic", "dom7-c-diatonic"];

const isLit = ([, , rh, lh]) => [rh, lh].flat().some(Boolean);
const named = (blocks) => blocks.filter(([, symbol]) => symbol);

test("names only the coloured blocks of a figure that shows the full scale", needsPython, () => {
  const examples = allExamples();
  for (const [key, { blocks }] of Object.entries(examples)) {
    if (isDetail(key) || isExercise(key) || key in openingSymbolOnly || chordCharts.includes(key)) continue;
    const plainButNamed = named(blocks).filter((b) => !isLit(b)).map(([melody, symbol]) => [melody, symbol]);
    assert.deepEqual(plainButNamed, [], `${key} names blocks it does not colour`);
  }
});

test("names only the opening chord of the figures left with one symbol", needsPython, () => {
  const examples = allExamples();
  for (const key of Object.keys(openingSymbolOnly)) assert.ok(key in examples, `${key} exists`);
  for (const [key, { blocks }] of Object.entries(examples)) {
    if (!(key in openingSymbolOnly) && !isExercise(key)) continue;
    const symbols = blocks.map(([, symbol]) => symbol);
    assert.ok(symbols[0], `${key} names its opening chord`);
    if (key in openingSymbolOnly) assert.equal(symbols[0], openingSymbolOnly[key], key);
    assert.deepEqual(symbols.slice(1).filter(Boolean), [], `${key} names nothing after it`);
  }
});

test("keeps every name on the two charts of diatonic chords", needsPython, () => {
  const examples = allExamples();
  for (const key of chordCharts) {
    assert.ok(examples[key].blocks.every(([, symbol]) => symbol), key);
  }
});

// The full-scale figures in block chords: each colours at least one block, and that block is named.
const fullScale = [
  "diminished", "rootless-major-ninth", "dominant-seventh", "chromatic", "chromatic-descending",
  "two-five-one", "two-five-one-descending",
  "m7-diminished", "m7-group-am7", "m7-group-g7", "m7-chromatic-up-down",
  "dom7-diminished", "dom7-group-dm7", "dom7-group-c6",
  "dom7-chromatic-ascending", "dom7-chromatic-descending", "dom7-chromatic-ascending-descending",
];
test("names every block a full-scale figure colours", needsPython, () => {
  const examples = allExamples();
  for (const key of fullScale) {
    const lit = examples[key].blocks.filter(isLit);
    assert.ok(lit.length > 0, `${key} colours something`);
    assert.ok(lit.every(([, symbol]) => symbol), `${key} names what it colours`);
  }
});
