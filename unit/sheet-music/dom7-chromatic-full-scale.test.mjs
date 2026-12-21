import { test } from "node:test";
import assert from "node:assert/strict";
import { example, highlighted, needsPython, soundingNotes } from "./probe.mjs";

// Lesson 16's two full-scale figures, Examples 56 and 58 on the lesson page
// (amypellegrini/jazzjamweb#92, sign-off 21-12-2026): "add another example showing the whole scale
// ascending, with the chromatic passing tones highlighted", and the same descending. Each is one
// half of the lesson's closing figure, Example 59, with the chromatic passing tone coloured
// instead of the diatonic ones.
const closing = "dom7-chromatic-ascending-descending";
const halves = [
  { key: "dom7-chromatic-ascending", bar: 0, melody: ["G4", "A4", "B4", "C5", "D5", "E5", "F5"], on: "E5", chord: "F#7/E" },
  { key: "dom7-chromatic-descending", bar: 1, melody: ["F5", "E5", "D5", "C5", "B4", "A4", "G4"], on: "C5", chord: "Ab7/C" },
];

// The notes of each bar, as MuseScore plays them.
const bars = (xml) =>
  [...soundingNotes(xml).matchAll(/<measure[^>]*>(.*?)<\/measure>/gs)].map(([, bar]) =>
    (bar.match(/<note>.*?<\/note>|<backup>.*?<\/backup>/gs) ?? []).join(""),
  );

for (const { key, bar, melody, on, chord } of halves) {
  test(`${key} runs through the whole G Mixolydian group of 7`, needsPython, () => {
    assert.deepEqual(example(key).blocks.map(([note]) => note), melody);
  });

  test(`${key} colours only the chromatic passing tone, ${chord}, in both hands`, needsPython, () => {
    const { blocks } = example(key);
    assert.deepEqual(highlighted(blocks), [chord]);
    const [, , rh, lh] = blocks.find(([note]) => note === on);
    assert.ok(rh.every(Boolean) && lh);
  });

  test(`${key} names only the chord it colours`, needsPython, () => {
    assert.deepEqual(example(key).blocks.map(([, symbol]) => symbol).filter(Boolean), [chord]);
  });

  test(`${key} plays the notes of its half of the closing figure`, needsPython, () => {
    const own = bars(example(key).xml);
    assert.equal(own.length, 1);
    assert.ok(own[0].length > 0);
    assert.equal(own[0], bars(example(closing).xml)[bar]);
  });
}
