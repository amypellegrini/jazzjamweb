import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { example, highlighted, needsPython, soundingNotes } from "./probe.mjs";

// Lesson 6's rising 2 5 1, Example 20 on the lesson page (amypellegrini/jazzjamweb#92): the text
// before it introduces C#m7 on the G-sharp passing tone, approaching Dm7. Only those two chords
// are highlighted; the colour change leaves the notes, and so the audio, as committed.
const key = "two-five-one";
// The notes as the block chords article first committed them (3f644ed, before #92): a sha256 of
// its MusicXML without chord symbols or colours, the same as its line in fixtures/figure-notes.json.
const originalNotes = "a331c752f36c63980ab9f1996e35e4938dda6790dbd5cfb26b6ac839bb76cca3";

test("highlights only the C#m7 and Dm7 blocks", needsPython, () => {
  const { blocks } = example(key);
  assert.deepEqual(highlighted(blocks), ["C#m7", "Dm7"]);
  for (const [, symbol, rh, lh] of blocks.filter(([, s]) => ["C#m7", "Dm7"].includes(s))) {
    assert.ok(rh.every(Boolean) && lh, `${symbol} is highlighted in both hands`);
  }
});

test("keeps every note of the original example, so its audio is unchanged", needsPython, () => {
  assert.equal(createHash("sha256").update(soundingNotes(example(key).xml)).digest("hex"), originalNotes);
});
