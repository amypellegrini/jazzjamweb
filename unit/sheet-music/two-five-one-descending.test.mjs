import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { example, highlighted, needsPython, soundingNotes } from "./probe.mjs";

// Lesson 6's falling 2 5 1 (amypellegrini/jazzjamweb#92): the A-flat passing tone approaches the
// upcoming C6/G as Db6/Ab. Only the chord symbols and colours change; the blocks under them, and
// so the audio MuseScore renders from the symbol-free copy, stay exactly as committed.
const key = "two-five-one-descending";
// The notes as the block chords article first committed them (3f644ed, before #92): a sha256 of
// its MusicXML without chord symbols or colours, the same as its line in fixtures/figure-notes.json.
const originalNotes = "39f60ce14d4bb9f5d22be9d1a553d23f6793cecf6e8ad4feff476432d68dcdbb";

test("labels A-flat Db6/Ab and G C6/G descending", needsPython, () => {
  const symbols = Object.fromEntries(example(key).blocks.map(([melody, symbol]) => [melody, symbol]));
  assert.equal(symbols.Ab5, "Db6/Ab");
  assert.equal(symbols.G5, "C6/G");
});

// The text explains the A-flat approaching C6/G, so only those two chords are highlighted,
// whole blocks in both hands; every other block, passing tone or not, is black.
test("highlights only the Db6/Ab and C6/G blocks", needsPython, () => {
  const { blocks } = example(key);
  assert.deepEqual(highlighted(blocks), ["Db6/Ab", "C6/G"]);
  for (const [, symbol, rh, lh] of blocks.filter(([, s]) => ["Db6/Ab", "C6/G"].includes(s))) {
    assert.ok(rh.every(Boolean) && lh, `${symbol} is highlighted in both hands`);
  }
});

test("keeps every note of the original example, so its audio is unchanged", needsPython, () => {
  assert.equal(createHash("sha256").update(soundingNotes(example(key).xml)).digest("hex"), originalNotes);
});
