import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

// Lesson 6's falling 2 5 1 (amypellegrini/jazzjamweb#92): the A-flat passing tone approaches the
// upcoming C6/G as Db6/Ab. Only the chord symbols are renamed; the blocks under them, and so the
// audio MuseScore renders from the symbol-free copy, stay exactly as committed.
const script = path.join(import.meta.dirname, "../../scripts/sheet-music/block-chords.py");
const committed = path.join(
  import.meta.dirname,
  "../../src/assets/articles/block-chords/two-five-one-descending.musicxml",
);
const probe = `
import importlib.util, json, os, sys
sys.argv = ["importer"]
spec = importlib.util.spec_from_file_location("block_chords", os.environ["PROBE_MODULE"])
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
k = "two-five-one-descending"
t, measures = m.E[k]
print(json.dumps({
    "blocks": [[c[2][0], c[1]] for meas in measures for c in meas],
    "xml": m.build(t, measures, lines=k in m.MULTI_LINE, bass=k in m.BASS_CLEF),
}))
`;

const version = spawnSync("python3", ["-c", "import sys; print(*sys.version_info[:2])"], { encoding: "utf8" });
const [major, minor] = (version.stdout ?? "").trim().split(" ").map(Number);
const needsPython = {
  skip: version.status !== 0 || major < 3 || (major === 3 && minor < 12) ? "needs python3 >= 3.12" : false,
};

function example() {
  const run = spawnSync("python3", ["-B", "-c", probe], {
    encoding: "utf8",
    env: { ...process.env, MSCORE: "/usr/bin/false", PROBE_MODULE: script },
  });
  assert.equal(run.status, 0, run.stderr);
  return JSON.parse(run.stdout);
}
const withoutSymbols = (xml) => xml.replace(/<harmony>.*?<\/harmony>/gs, "");

test("labels A-flat Db6/Ab and G C6/G on the way down", needsPython, () => {
  const symbols = Object.fromEntries(example().blocks.map(([melody, symbol]) => [melody, symbol]));
  assert.equal(symbols.Ab5, "Db6/Ab");
  assert.equal(symbols.G5, "C6/G");
});

test("keeps every note of the committed example, so its audio is unchanged", needsPython, () => {
  assert.equal(withoutSymbols(example().xml), withoutSymbols(readFileSync(committed, "utf8")));
});
