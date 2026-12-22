import { test } from "node:test";
import assert from "node:assert/strict";
import { example, highlighted, needsPython, soundingNotes } from "./probe.mjs";

// Lesson 16's two full-scale figures, Examples 56 and 58 on the lesson page
// (amypellegrini/jazzjamweb#92, sign-off 21-12-2026): "add another example showing the whole scale
// ascending, with the chromatic passing tones highlighted", and the same descending. Each is one
// half of the lesson's closing figure, Example 59, with the chromatic approach coloured instead of
// the diatonic passing tones. At the next sign-off the same day: "The overarching harmony chord
// symbol should be present (G7 displayed once at the beginning of the bar)" and "Both the approach
// and the target harmony should be notated and highlighted".
const closing = "dom7-chromatic-ascending-descending";
const halves = [
  { key: "dom7-chromatic-ascending", bar: 0, melody: ["G4", "A4", "B4", "C5", "D5", "E5", "F5"], on: ["E5", "F5"], pair: ["F#7/E", "G7/F"] },
  { key: "dom7-chromatic-descending", bar: 1, melody: ["F5", "E5", "D5", "C5", "B4", "A4", "G4"], on: ["C5", "B4"], pair: ["Ab7/C", "G7/B"] },
];

// The notes of each bar, as MuseScore plays them.
const bars = (xml) =>
  [...soundingNotes(xml).matchAll(/<measure[^>]*>(.*?)<\/measure>/gs)].map(([, bar]) =>
    (bar.match(/<note>.*?<\/note>|<backup>.*?<\/backup>/gs) ?? []).join(""),
  );

for (const { key, bar, melody, on, pair } of halves) {
  test(`${key} runs through the whole G Mixolydian group of 7`, needsPython, () => {
    assert.deepEqual(example(key).blocks.map(([note]) => note), melody);
  });

  test(`${key} colours only the approach and its target, ${pair.join(" and ")}, in both hands`, needsPython, () => {
    const { blocks } = example(key);
    assert.deepEqual(highlighted(blocks), pair);
    for (const note of on) {
      const [, , rh, lh] = blocks.find(([melody]) => melody === note);
      assert.ok(rh.every(Boolean) && lh, note);
    }
  });

  test(`${key} names G7 on its first beat, then only ${pair.join(" and ")}`, needsPython, () => {
    assert.deepEqual(example(key).blocks.map(([, symbol]) => symbol).filter(Boolean), ["G7", ...pair]);
    assert.equal(example(key).blocks[0][1], "G7");
  });

  test(`${key} plays the notes of its half of the closing figure`, needsPython, () => {
    const own = bars(example(key).xml);
    assert.equal(own.length, 1);
    assert.ok(own[0].length > 0);
    assert.equal(own[0], bars(example(closing).xml)[bar]);
  });
}
