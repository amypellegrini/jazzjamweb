import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { example, highlighted, needsPython, soundingNotes } from "./probe.mjs";

// Lesson 6's rising 2 5 1, Example 20 on the lesson page (amypellegrini/jazzjamweb#92): the text
// before it introduces C#m7 on the G-sharp passing tone, approaching Dm7. Only those two chords
// are highlighted; the colour change leaves the notes, and so the audio, as committed.
const key = "two-five-one";
const committed = path.join(import.meta.dirname, `../../src/assets/articles/block-chords/${key}.musicxml`);
const committedNotes = soundingNotes(readFileSync(committed, "utf8"));

test("highlights only the C#m7 and Dm7 blocks", needsPython, () => {
  const { blocks } = example(key);
  assert.deepEqual(highlighted(blocks), ["C#m7", "Dm7"]);
  for (const [, symbol, rh, lh] of blocks.filter(([, s]) => ["C#m7", "Dm7"].includes(s))) {
    assert.ok(rh.every(Boolean) && lh, `${symbol} is highlighted in both hands`);
  }
});

test("keeps every note of the committed example, so its audio is unchanged", needsPython, () => {
  assert.equal(soundingNotes(example(key).xml), committedNotes);
});
