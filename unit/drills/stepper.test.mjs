import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { chordAt, stepFrom } from "../../src/assets/js/drills/stepper.mjs";
import { onsets } from "../../src/assets/js/drills/musicxml.mjs";
import { drillScore } from "../../scripts/drills/drill-of.mjs";

test("steps one chord at a time, and stops at the first and the last", () => {
  assert.equal(stepFrom(-1, 1, 9), 0, "with none selected, forward starts at the first");
  assert.equal(stepFrom(-1, -1, 9), -1, "and there is nothing to go back to");
  assert.equal(stepFrom(0, 1, 9), 1);
  assert.equal(stepFrom(5, -1, 9), 4);
  assert.equal(stepFrom(0, -1, 9), 0);
  assert.equal(stepFrom(8, 1, 9), 8);
});

test("a tap takes the nearest chord of the line it is on, wherever on the line it lands", () => {
  const one = [{ x: 10 }, { x: 20 }, { x: 40 }];
  assert.equal(chordAt(one, 0, 50), 0);
  assert.equal(chordAt(one, 14, 0), 0);
  assert.equal(chordAt(one, 16, 100), 1);
  assert.equal(chordAt(one, 99, 50), 2);
  const two = [
    { x: 10, top: 5, bottom: 48 },
    { x: 60, top: 5, bottom: 48 },
    { x: 12, top: 57, bottom: 100 },
    { x: 62, top: 57, bottom: 100 },
  ];
  assert.equal(chordAt(two, 58, 20), 1);
  assert.equal(chordAt(two, 58, 80), 3);
  assert.equal(chordAt(two, 11, 51), 0, "between the lines: the nearer one");
  assert.equal(chordAt(two, 11, 55), 2);
  assert.equal(chordAt([], 50, 50), -1);
});

// Every drill of the course in every key, from its published files: the page steps through these.
const root = path.join(import.meta.dirname, "../..");
const course = JSON.parse(readFileSync(path.join(root, "src/courses/block-chords/block-chords.11tydata.json"), "utf8"));
const folder = (score) => path.join(root, "src/assets/courses/block-chords/drills", score);
const unrendered = (score) =>
  !process.env.CI && !existsSync(folder(score)) ? "not rendered yet: Render Assets does it on push" : false;

for (const score of course.exercises.map(drillScore))
  for (const key of course.drills.keys)
    test(`${score} in ${key}: every chord can be stepped to and tapped, with keys to light and notes to sound`, { skip: unrendered(score) }, () => {
      const read = (ext) => readFileSync(path.join(folder(score), `${key}.${ext}`), "utf8");
      const positions = JSON.parse(read("cursor.json"));
      const { chords } = JSON.parse(read("keys.json"));
      const notes = onsets(read("musicxml"));
      assert.ok(positions.length > 1);
      assert.equal(chords.length, positions.length);
      assert.equal(notes.length, positions.length);

      const visited = [];
      for (let at = stepFrom(-1, 1, positions.length); visited.at(-1) !== at; at = stepFrom(at, 1, positions.length))
        visited.push(at);
      assert.deepEqual(visited, positions.map((_, i) => i));

      positions.forEach(({ x, top = 0, bottom = 100 }, i) => {
        assert.ok(chords[i].length > 0, `chord ${i} lights keys`);
        assert.ok(notes[i].pitches.length > 0, `chord ${i} has notes`);
        assert.ok(x > 0 && x < 100 && top >= 0 && bottom <= 100, `chord ${i} is on the sheet`);
        // Its middle, the ends of its staves, and a finger 2% of the sheet off to either side.
        for (const dx of [-2, 0, 2])
          for (const y of [top, (top + bottom) / 2, bottom])
            assert.equal(chordAt(positions, x + dx, y), i, `chord ${i} tapped ${dx}% off, at ${y}%`);
      });
    });
