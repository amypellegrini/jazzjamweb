import { test } from "node:test";
import assert from "node:assert/strict";
import { allExamples, needsPython } from "./probe.mjs";

// Chord symbols on a full-scale figure (docs/course-style-guide.md; amypellegrini/jazzjamweb#92,
// sign-off 21-12-2026, the owner's wording): "Print the chord that governs the bar once, on its
// first beat (G7 for a G Mixolydian run). After that, print a symbol only on the highlighted
// blocks. When a highlighted block approaches another chord (a chromatic or diatonic approach),
// highlight and name the target too, so the approach is always heard and read as a pair
// (F♯7/E → G7/F; A♭7/C → G7/B)."
//
// The owner's rulings of 21-12-2026, after the review at baf713f, scope the pairing to chromatic
// approaches: "Highlight approaching and target notes when describing chromatic approaches", and
// of Example 33, which colours Am7/G and leaves the Dm7/A after it plain, "looks good to me, no
// change needed". So a pair is required only where a coloured block is a chromatic approach.
//
// The rule is the default: every example is a full-scale figure, listed here with the chord that
// governs it, unless it is listed below with the reason it is not one. A new figure therefore
// fails until someone decides which it is.

// The chord that governs every bar of each full-scale figure, from its lesson's text.
const governing = {
  // Part 1: the C sixth-diminished (bebop) scale, C6 on its chord tones.
  "sixth-diminished-scale": "C6",
  "scale-chord-tones": "C6",
  diminished: "C6",
  "rootless-major-ninth": "C6",
  "dominant-seventh": "C6",
  chromatic: "C6",
  "chromatic-descending": "C6",
  "two-five-one": "C6",
  "two-five-one-descending": "C6",
  // Part 2: the D Dorian group of 7, Dm7 on its chord tones.
  "m7-group-of-7": "Dm7",
  "m7-group-half-steps": "Dm7",
  "m7-group-chord-tones": "Dm7",
  "m7-diminished": "Dm7",
  "m7-group-am7": "Dm7",
  "m7-group-g7": "Dm7",
  "m7-chromatic-ascending": "Dm7",
  "m7-chromatic-up-down": "Dm7",
  // Part 3: the G Mixolydian group of 7, G7 on its chord tones.
  "dom7-group-of-7": "G7",
  "dom7-group-half-steps": "G7",
  "dom7-group-chord-tones": "G7",
  "dom7-diminished": "G7",
  "dom7-group-dm7": "G7",
  "dom7-group-c6": "G7",
  "dom7-chromatic-ascending": "G7",
  "dom7-chromatic-descending": "G7",
  "dom7-chromatic-ascending-descending": "G7",
};
// Of those, the scales harmonised in block chords on every note: each colours at least one block.
const inBlockChords = [
  "diminished", "rootless-major-ninth", "dominant-seventh", "chromatic", "chromatic-descending",
  "two-five-one", "two-five-one-descending",
  "m7-diminished", "m7-group-am7", "m7-group-g7", "m7-chromatic-ascending", "m7-chromatic-up-down",
  "dom7-diminished", "dom7-group-dm7", "dom7-group-c6",
  "dom7-chromatic-ascending", "dom7-chromatic-descending", "dom7-chromatic-ascending-descending",
];

// Not full-scale figures, each kind with its reason.
// The chords a paragraph spells out or compares, side by side, each one named.
const isDetail = (key) => key.startsWith("detail-");
// Exercises are plain, and name only their opening chord: the lesson text explains the voicings.
const isExercise = (key) => key.startsWith("exercise-");
// Part 4's exercises play the whole 2 5 1, a bar a chord, so each names the chord of each bar on
// its first beat, and nothing on the top C that C6 holds into the last bar.
const isProgressionExercise = (key) => key.startsWith("exercise-progression-");
const PROGRESSION = ["Dm7", "G7", "C6", null];
// One block built up in three steps, and one chord in each of its positions (the exercises of the
// three lessons that introduce a block): a single chord, named once, not a scale.
const oneChord = {
  "basic-shape": "C6",
  "basic-shape-from-below": "C6",
  "c6-positions": "C6",
  "m7-positions": "Dm7",
  "dom7-positions": "G7",
};
// Seven different chords, one on each degree of C major: a chart of chords, not a scale
// harmonised. No one chord governs the bar, and the names are what the figure shows, so every one
// stays.
const chordCharts = ["m7-c-diatonic", "dom7-c-diatonic"];
// A mode or a group of 7 set out as note heads: no stems and no time signature, so no bar and no
// first beat to print a governing chord on. They name only what they colour.
const noteHeads = [
  "m7-dorian", "m7-group-tones", "m7-dorian-am7",
  "dom7-mixolydian", "dom7-group-tones", "dom7-mixolydian-dm7",
];
// Part 4's four scores of the whole 2 5 1 line came in from main (PR #165, f724ea3), where they
// were built before this rule.
const notYetHeld = ["progression-line", "progression-diminished", "progression-diatonic", "progression-chromatic"];
const isExempt = (key) =>
  isDetail(key) || isExercise(key) || key in oneChord || chordCharts.includes(key) || noteHeads.includes(key) ||
  notYetHeld.includes(key);

const isLit = ([, , rh, lh]) => [rh, lh].flat().some(Boolean);
// [bar index, block] for every block that opens a bar, and the blocks that do not.
const firstBeats = ({ blocks, bars }) => {
  const starts = bars.map((_, i) => bars.slice(0, i).reduce((a, b) => a + b, 0));
  return { starts, first: starts.map((s) => blocks[s]), rest: blocks.filter((_, i) => !starts.includes(i)) };
};

test("sorts every example into a full-scale figure or a named exception", needsPython, () => {
  const examples = allExamples();
  for (const key of [...Object.keys(governing), ...Object.keys(oneChord), ...chordCharts, ...noteHeads, ...inBlockChords]) {
    assert.ok(key in examples, `${key} exists`);
  }
  for (const key of inBlockChords) assert.ok(key in governing, `${key} has a governing chord`);
  for (const key of Object.keys(examples)) {
    assert.equal(key in governing, !isExempt(key), `${key} is a full-scale figure or an exception, not both or neither`);
  }
});

test("prints the governing chord on the first beat of every bar of a full-scale figure", needsPython, () => {
  const examples = allExamples();
  for (const [key, chord] of Object.entries(governing)) {
    firstBeats(examples[key]).first.forEach((block, bar) => {
      // A highlighted block on the first beat keeps its own symbol in that slot.
      if (isLit(block)) assert.ok(block[1], `${key} names the coloured block that opens bar ${bar + 1}`);
      else assert.equal(block[1], chord, `${key} prints ${chord} on the first beat of bar ${bar + 1}`);
    });
  }
});

test("after the first beat, names only the coloured blocks of a full-scale figure", needsPython, () => {
  const examples = allExamples();
  for (const key of Object.keys(governing)) {
    const plainButNamed = firstBeats(examples[key]).rest.filter((b) => b[1] && !isLit(b)).map(([melody, symbol]) => [melody, symbol]);
    assert.deepEqual(plainButNamed, [], `${key} names blocks it does not colour`);
  }
});

test("names every block a full-scale figure in block chords colours", needsPython, () => {
  const examples = allExamples();
  for (const key of inBlockChords) {
    const lit = examples[key].blocks.filter(isLit);
    assert.ok(lit.length > 0, `${key} colours something`);
    assert.ok(lit.every(([, symbol]) => symbol), `${key} names what it colours`);
  }
});

// A chromatic approach is a block that takes the voicing of the chord it moves to, a half step
// away: every note sits the same half step from the next block's (the target's voicing shifted a
// half step, as the chromatic lessons build it). Nothing else has to be paired: not a diminished
// chord, nor a diatonic passing chord such as Am7 on E and G (owner rulings 21-12-2026, quoted
// above).
const SEMITONE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const midi = (note) => {
  const [, step, accidentals, octave] = note.match(/^([A-G])(b*|#*)(\d)$/);
  return Number(octave) * 12 + SEMITONE[step] + (accidentals.startsWith("b") ? -1 : 1) * accidentals.length;
};
const halfStepShift = (from, to) => {
  if (from.length < 2 || from.length !== to.length) return false; // blocks, not single melody notes
  const steps = new Set(from.map((note, i) => midi(to[i]) - midi(note)));
  return steps.size === 1 && Math.abs([...steps][0]) === 1;
};
// Every chromatic approach a figure holds, coloured or not, as [approach, target] block indexes.
const approaches = ({ voicings }) =>
  voicings.slice(0, -1).flatMap((_, i) => (halfStepShift(voicings[i], voicings[i + 1]) ? [[i, i + 1]] : []));

// The pairs each figure colours, [approach, target] by chord symbol: every chromatic approach a
// full-scale figure colours, with the chord it approaches.
const pairs = {
  chromatic: [["G#m7", "Am7"], ["B6", "C6"]],
  "chromatic-descending": [["Bbm7/Ab", "Am7/G"], ["Bbm7/F", "Am7/E"]],
  "two-five-one": [["C#m7", "Dm7"]],
  "two-five-one-descending": [["Db6/Ab", "C6/G"]],
  "m7-chromatic-ascending": [["C#m7/E", "Dm7/F"], ["C#m7/B", "Dm7/C"]],
  "dom7-chromatic-ascending": [["F#7/E", "G7/F"]],
  "dom7-chromatic-descending": [["Ab7/C", "G7/B"]],
};

test("colours and names the target of every chromatic approach a full-scale figure colours", needsPython, () => {
  const examples = allExamples();
  for (const key of Object.keys(governing)) {
    const { blocks } = examples[key];
    const coloured = approaches(examples[key]).filter(([a]) => isLit(blocks[a]));
    for (const [a, t] of coloured) {
      assert.ok(isLit(blocks[t]) && blocks[t][1], `${key}: ${blocks[a][1]} is coloured, so its target is coloured and named`);
    }
    assert.deepEqual(coloured.map(([a, t]) => [blocks[a][1], blocks[t][1]]), pairs[key] ?? [], `${key} pairs`);
  }
});

test("finds the chromatic approaches a figure leaves plain, so the pairing rule is not vacuous", needsPython, () => {
  const examples = allExamples();
  const found = (key) => approaches(examples[key]);
  // Example 40's ascent: C#m7/E to Dm7/F and C#m7/B to Dm7/C; nothing descending.
  assert.deepEqual(found("m7-chromatic-up-down"), [[1, 2], [5, 6]]);
  // Example 59: F#7/E to G7/F ascending, Ab7/C to G7/B descending.
  assert.deepEqual(found("dom7-chromatic-ascending-descending"), [[5, 6], [10, 11]]);
});

// Example 33 (owner ruling 21-12-2026: "looks good to me, no change needed"): Am7 on E and G is
// what its paragraph explains, so both are coloured and named; the Dm7/A that follows Am7/G is not
// the target of a chromatic approach and stays plain and unnamed.
test("does not pair a diatonic passing chord with the chord after it", needsPython, () => {
  const { blocks } = allExamples()["m7-group-am7"];
  const at = (melody) => blocks.find(([note]) => note === melody);
  assert.ok(isLit(at("G5")) && at("G5")[1] === "Am7/G");
  assert.ok(!isLit(at("A5")) && at("A5")[1] === null);
});

test("names only the opening chord of the one-chord figures and the exercises", needsPython, () => {
  const examples = allExamples();
  for (const [key, { blocks }] of Object.entries(examples)) {
    if (!(key in oneChord) && !isExercise(key)) continue;
    if (isProgressionExercise(key)) continue; // the next test
    const symbols = blocks.map(([, symbol]) => symbol);
    assert.ok(symbols[0], `${key} names its opening chord`);
    if (key in oneChord) assert.equal(symbols[0], oneChord[key], key);
    assert.deepEqual(symbols.slice(1).filter(Boolean), [], `${key} names nothing after it`);
  }
});

test("names each bar's chord, and nothing else, on the exercises of the whole 2 5 1", needsPython, () => {
  const examples = allExamples();
  const keys = Object.keys(examples).filter(isProgressionExercise);
  assert.equal(keys.length, 5);
  for (const key of keys) {
    const { first, rest } = firstBeats(examples[key]);
    assert.deepEqual(first.map(([, symbol]) => symbol), PROGRESSION, `${key} names each bar's chord`);
    assert.deepEqual(rest.map(([, symbol]) => symbol).filter(Boolean), [], `${key} names nothing after it`);
    assert.ok(!examples[key].blocks.some(isLit), `${key} is plain`);
  }
});

test("keeps every name on the two charts of diatonic chords", needsPython, () => {
  const examples = allExamples();
  for (const key of chordCharts) {
    assert.ok(examples[key].blocks.every(([, symbol]) => symbol), key);
  }
});

test("names only what the note-head figures colour", needsPython, () => {
  const examples = allExamples();
  for (const key of noteHeads) {
    const plainButNamed = examples[key].blocks.filter((b) => b[1] && !isLit(b)).map(([melody, symbol]) => [melody, symbol]);
    assert.deepEqual(plainButNamed, [], key);
  }
});
