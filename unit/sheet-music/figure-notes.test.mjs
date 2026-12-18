import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { allExamples, needsPython, soundingNotes } from "./probe.mjs";

// What every example plays, pinned: a sha256 of its MusicXML without chord symbols or colours
// (`soundingNotes`), taken from the committed .musicxml files before the course's figures were
// re-coloured (amypellegrini/jazzjamweb#92, sign-off 18-12-2026). Colour and chord symbols may
// change; a pitch, a duration or a rest may not, so the MP3s MuseScore renders stay identical.
// A deliberate change to an example's notes updates its line in the fixture, in the same commit.
const pinned = JSON.parse(readFileSync(path.join(import.meta.dirname, "fixtures/figure-notes.json"), "utf8"));
const sha256 = (s) => createHash("sha256").update(s).digest("hex");

test("every example plays exactly the notes it was pinned with", needsPython, () => {
  const examples = allExamples();
  assert.deepEqual(Object.keys(examples).sort(), Object.keys(pinned).sort(), "every example is pinned");
  for (const [key, { xml }] of Object.entries(examples)) {
    assert.equal(sha256(soundingNotes(xml)), pinned[key], `${key} keeps its notes`);
  }
});
