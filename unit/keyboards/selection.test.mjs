import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

// The Render Assets workflow draws the keyboards of the examples it rendered, and no others:
// `keyboard.js <slug> <key> ...` leaves every other example's keyboard as it is.
const { render } = createRequire(import.meta.url)("../../scripts/keyboards/keyboard.js");
const assets = path.join(import.meta.dirname, "../../src/assets/articles/block-chords");
const drillAssets = path.join(import.meta.dirname, "../../src/assets/courses/block-chords/drills");

function withExamples(keys, fn) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "keyboards-"));
  try {
    for (const k of keys)
      for (const ext of ["musicxml", "cursor.json"]) copyFileSync(path.join(assets, `${k}.${ext}`), path.join(dir, `${k}.${ext}`));
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const drawn = (dir, k) => existsSync(path.join(dir, `${k}.keyboard.svg`)) && existsSync(path.join(dir, `${k}.keys.json`));

test("naming examples draws only their keyboards", () => {
  withExamples(["m7-dorian", "c6-positions"], (dir) => {
    render("block-chords", ["m7-dorian"], dir);
    assert.ok(drawn(dir, "m7-dorian"));
    assert.ok(!drawn(dir, "c6-positions"));
  });
});

test("naming no example draws every keyboard", () => {
  withExamples(["m7-dorian", "c6-positions"], (dir) => {
    render("block-chords", [], dir);
    assert.ok(drawn(dir, "m7-dorian"));
    assert.ok(drawn(dir, "c6-positions"));
  });
});

// A drill is one exercise in several keys: a folder of its own, `<score>/<key>.musicxml`.
function withDrills(scores, fn) {
  withExamples(["c6-positions"], (dir) => {
    const drills = path.join(dir, "drills");
    for (const score of scores) {
      mkdirSync(path.join(drills, score), { recursive: true });
      for (const key of ["C", "Db"])
        for (const ext of ["musicxml", "cursor.json"])
          copyFileSync(path.join(drillAssets, score, `${key}.${ext}`), path.join(drills, score, `${key}.${ext}`));
    }
    fn(dir, drills);
  });
}

test("naming a drill draws its keyboard in every key, and nothing else", () => {
  withDrills(["c6-positions", "m7-positions"], (dir, drills) => {
    render("block-chords", ["drill:c6-positions"], dir, drills);
    for (const key of ["C", "Db"]) {
      assert.ok(drawn(path.join(drills, "c6-positions"), key), key);
      assert.ok(!drawn(path.join(drills, "m7-positions"), key), key);
    }
    assert.ok(!drawn(dir, "c6-positions"));
  });
});

test("`drills` draws the keyboards of every drill", () => {
  withDrills(["c6-positions", "m7-positions"], (dir, drills) => {
    render("block-chords", ["drills"], dir, drills);
    for (const score of ["c6-positions", "m7-positions"]) assert.ok(drawn(path.join(drills, score), "Db"), score);
    assert.ok(!drawn(dir, "c6-positions"));
  });
});
