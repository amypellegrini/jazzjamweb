import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { onsets } from "../../src/assets/js/drills/musicxml.mjs";

// The published drill scores (amypellegrini/jazzjamweb#112, contract v2 on
// amypellegrini/musicpracticepro#859). The site publishes one MusicXML per key beside the SVG
// MuseScore engraved from it; the engine renders the audio from that same file and returns one
// block per note onset. The page's cursor has one position per block on the SVG, so the two
// counts have to agree, key by key, for the cursor to land on the notes being played.
const root = path.join(import.meta.dirname, "../..");
const course = JSON.parse(
  readFileSync(path.join(root, "src/courses/block-chords/block-chords.11tydata.json"), "utf8"),
);
const drilled = course.exercises.filter((exercise) => exercise.drill);
const folder = (score) => path.join(root, "src/assets/courses/block-chords/drills", score);

test("there is at least one drill to check", () => {
  assert.ok(drilled.length > 0);
});

for (const { drill } of drilled)
  for (const key of course.drills.keys)
    test(`${drill.score} in ${key}: the published MusicXML has one onset per cursor position`, () => {
      const xml = path.join(folder(drill.score), `${key}.musicxml`);
      assert.ok(existsSync(xml), `${xml} is published`);
      const positions = JSON.parse(readFileSync(path.join(folder(drill.score), `${key}.cursor.json`), "utf8"));
      const found = onsets(readFileSync(xml, "utf8"));
      assert.equal(found.length, positions.length, `${found.length} onsets, ${positions.length} cursor positions`);
    });
