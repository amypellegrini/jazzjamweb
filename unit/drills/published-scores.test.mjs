import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { onsets } from "../../src/assets/js/drills/musicxml.mjs";
import { drillScore } from "../../scripts/drills/drill-of.mjs";

// The published drill scores (amypellegrini/jazzjamweb#112, contract v2 on
// amypellegrini/musicpracticepro#859). The site publishes one MusicXML per key beside the SVG
// MuseScore engraved from it; the engine renders the audio from that same file and returns one
// block per note onset. The page's cursor has one position per block on the SVG, so the two
// counts have to agree, key by key, for the cursor to land on the notes being played.
const root = path.join(import.meta.dirname, "../..");
const course = JSON.parse(
  readFileSync(path.join(root, "src/courses/block-chords/block-chords.11tydata.json"), "utf8"),
);
const scores = course.exercises.map(drillScore);
const folder = (score) => path.join(root, "src/assets/courses/block-chords/drills", score);

// A new exercise's scores are rendered by the Render Assets workflow, after the push that adds it:
// until then a local run skips them, so that push can be made. CI never skips.
const unrendered = (score) =>
  !process.env.CI && !existsSync(folder(score)) ? "not rendered yet: Render Assets does it on push" : false;

test("there is a drill to check for every exercise", () => {
  assert.ok(scores.length > 0);
  assert.equal(new Set(scores).size, course.exercises.length);
});

for (const score of scores)
  for (const key of course.drills.keys)
    test(`${score} in ${key}: the published MusicXML has one onset per cursor position`, { skip: unrendered(score) }, () => {
      const xml = path.join(folder(score), `${key}.musicxml`);
      assert.ok(existsSync(xml), `${xml} is published`);
      const positions = JSON.parse(readFileSync(path.join(folder(score), `${key}.cursor.json`), "utf8"));
      const found = onsets(readFileSync(xml, "utf8"));
      assert.equal(found.length, positions.length, `${found.length} onsets, ${positions.length} cursor positions`);
    });
