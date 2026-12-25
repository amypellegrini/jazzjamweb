import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { isStraight, onsets, passBeats } from "../../src/assets/js/drills/musicxml.mjs";
import { swung } from "../../src/assets/js/drills/swing.mjs";

// The published cursor timings of every example, against its published score: each chord starts
// where the score writes it, swung unless the score is marked straight (amypellegrini/jazzjamweb#177).
// The swing here is the drills' own, so the examples and the drills cannot drift apart. That the
// audio agrees with these timings is tests/swing-audio.spec.ts.
const folder = path.join(import.meta.dirname, "../../src/assets/articles/block-chords");
const examples = readdirSync(folder).filter((f) => f.endsWith(".musicxml")).map((f) => f.slice(0, -9));

test("there are examples to check", () => {
  assert.ok(examples.length > 0);
});

for (const k of examples)
  test(`${k}: the cursor follows the score as it is played`, () => {
    const xml = readFileSync(path.join(folder, `${k}.musicxml`), "utf8");
    const cursor = JSON.parse(readFileSync(path.join(folder, `${k}.cursor.json`), "utf8"));
    const beat = 60 / Number(xml.match(/<sound tempo="(\d+)"/)[1]);
    const time = isStraight(xml) ? (at) => at : swung;
    const starts = onsets(xml).map((o) => time(o.beat) * beat);
    assert.equal(cursor.length, starts.length);
    [...starts, passBeats(xml) * beat].slice(1).forEach((end, i) => {
      assert.ok(Math.abs(cursor[i].t - starts[i]) < 0.001, `chord ${i} starts at ${cursor[i].t}, not ${starts[i]}`);
      assert.ok(Math.abs(cursor[i].end - end) < 0.001, `chord ${i} ends at ${cursor[i].end}, not ${end}`);
    });
  });
