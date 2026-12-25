import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

// The Render Assets workflow draws the keyboards of the examples it rendered, and no others:
// `keyboard.js <slug> <key> ...` leaves every other example's keyboard as it is.
const { render } = createRequire(import.meta.url)("../../scripts/keyboards/keyboard.js");
const assets = path.join(import.meta.dirname, "../../src/assets/articles/block-chords");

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
