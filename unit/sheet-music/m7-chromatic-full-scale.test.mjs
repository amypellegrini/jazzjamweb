import { test } from "node:test";
import assert from "node:assert/strict";
import { example, highlighted, needsPython, soundingNotes } from "./probe.mjs";

// Lesson 11's full-scale figure, Example 38 on the lesson page (amypellegrini/jazzjamweb#92, owner
// rulings 21-12-2026 after the review at baf713f): "it is very annoying for the reader to have all
// the ascending approaches explained without a single instance of the scale ascending to
// demonstrate how they fit in context. Example 38 should be re-worked to include the whole scale,
// with the chromatic ascending approach and target notes highlighted." It is the ascending half of
// the lesson's closing figure, Example 40, same voicings, with each chromatic approach coloured
// together with its target. Am7/G to Dm7/A is not a chromatic approach (G is a whole step below
// A), so it stays plain.
const key = "m7-chromatic-ascending";
const closing = "m7-chromatic-up-down";
const pairs = [["C#m7/E", "Dm7/F"], ["C#m7/B", "Dm7/C"]];

// The notes of each bar, as MuseScore plays them.
const bars = (xml) =>
  [...soundingNotes(xml).matchAll(/<measure[^>]*>(.*?)<\/measure>/gs)].map(([, bar]) =>
    (bar.match(/<note>.*?<\/note>|<backup>.*?<\/backup>/gs) ?? []).join(""),
  );

test(`${key} runs through the whole D Dorian group of 7`, needsPython, () => {
  assert.deepEqual(example(key).blocks.map(([note]) => note), ["D5", "E5", "F5", "G5", "A5", "B5", "C6"]);
});

test(`${key} colours only each chromatic approach and its target, in both hands`, needsPython, () => {
  const { blocks } = example(key);
  assert.deepEqual(highlighted(blocks), pairs.flat());
  for (const [, , rh, lh] of blocks.filter(([, symbol]) => pairs.flat().includes(symbol))) {
    assert.ok(rh.every(Boolean) && lh);
  }
});

test(`${key} names Dm7 on its first beat, then only the approaches and their targets`, needsPython, () => {
  const symbols = example(key).blocks.map(([, symbol]) => symbol);
  assert.deepEqual(symbols, ["Dm7", "C#m7/E", "Dm7/F", null, null, "C#m7/B", "Dm7/C"]);
});

test(`${key} plays the notes of the ascending half of the closing figure`, needsPython, () => {
  const own = bars(example(key).xml);
  assert.equal(own.length, 1);
  assert.ok(own[0].length > 0);
  assert.equal(own[0], bars(example(closing).xml)[0]);
});

test("the two-bar detail the full scale replaces is gone", needsPython, () => {
  assert.throws(() => example("detail-m7-chromatic-up"));
});
