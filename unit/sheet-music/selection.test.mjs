import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

// The Render Assets workflow renders a lesson's examples and drills only when they are out of
// date (scripts/render-assets/plan.mjs): `block-chords.py stale` names them, and `drill:<score>`
// renders one drill. These run the module's functions over throwaway asset folders, never
// MuseScore and never the site's own assets.
const script = path.join(import.meta.dirname, "../../scripts/sheet-music/block-chords.py");
const version = spawnSync("python3", ["-c", "import sys; print(*sys.version_info[:2])"], { encoding: "utf8" });
const [major, minor] = (version.stdout ?? "").trim().split(" ").map(Number);
const needsPython = {
  skip: version.status !== 0 || major < 3 || (major === 3 && minor < 12) ? "needs python3 >= 3.12" : false,
};

function python(body, env = {}) {
  const code = `
import importlib.util, json, os, sys
sys.argv = ["test"]
spec = importlib.util.spec_from_file_location("block_chords", ${JSON.stringify(script)})
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
${body}
`;
  const run = spawnSync("python3", ["-B", "-c", code], { encoding: "utf8", env: { ...process.env, MSCORE: "/usr/bin/false", ...env } });
  assert.equal(run.status, 0, run.stderr);
  return JSON.parse(run.stdout);
}

function withAssets(fn) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "stale-"));
  try {
    const out = path.join(dir, "articles");
    const drills = path.join(dir, "drills");
    mkdirSync(out);
    mkdirSync(drills);
    const course = path.join(dir, "course.json");
    writeFileSync(course, JSON.stringify({ drills: { keys: ["C", "F"] }, exercises: [{ lesson: "x", drill: { score: "c6-positions" } }] }));
    fn({ out, drills, course });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Writes every rendered file of an up-to-date example (or drill key), as a render would.
const renderExample = (k) => `
xml = m.example_xml(${JSON.stringify(k)})
for ext, body in (("musicxml", xml), ("svg", ""), ("mp3", ""), ("cursor.json", "[]")):
    open(os.path.join(OUT, ${JSON.stringify(k)} + "." + ext), "w").write(body)
`;

test("with nothing rendered, every example and drill is out of date", needsPython, () => {
  withAssets(({ out, drills, course }) => {
    const stale = python(`print(json.dumps(m.stale(${JSON.stringify(out)}, ${JSON.stringify(drills)}, ${JSON.stringify(course)})))`);
    assert.ok(stale.examples.includes("c6-positions"));
    assert.ok(stale.examples.length > 50, stale.examples.length);
    assert.deepEqual(stale.drills, ["c6-positions"]);
  });
});

test("an example rendered from today's source is up to date", needsPython, () => {
  withAssets(({ out, drills, course }) => {
    const stale = python(`OUT = ${JSON.stringify(out)}\n${renderExample("c6-positions")}
print(json.dumps(m.stale(OUT, ${JSON.stringify(drills)}, ${JSON.stringify(course)})))`);
    assert.ok(!stale.examples.includes("c6-positions"));
  });
});

test("an example whose source changed since its render is out of date", needsPython, () => {
  withAssets(({ out, drills, course }) => {
    const stale = python(`OUT = ${JSON.stringify(out)}\n${renderExample("c6-positions")}
open(os.path.join(OUT, "c6-positions.musicxml"), "a").write(" ")
print(json.dumps(m.stale(OUT, ${JSON.stringify(drills)}, ${JSON.stringify(course)})))`);
    assert.ok(stale.examples.includes("c6-positions"));
  });
});

test("an example missing a rendered file is out of date", needsPython, () => {
  withAssets(({ out, drills, course }) => {
    const stale = python(`OUT = ${JSON.stringify(out)}\n${renderExample("c6-positions")}
os.remove(os.path.join(OUT, "c6-positions.mp3"))
print(json.dumps(m.stale(OUT, ${JSON.stringify(drills)}, ${JSON.stringify(course)})))`);
    assert.ok(stale.examples.includes("c6-positions"));
  });
});

test("a drill is up to date when every key is rendered from today's source", needsPython, () => {
  withAssets(({ out, drills, course }) => {
    const stale = python(`
d = os.path.join(${JSON.stringify(drills)}, "c6-positions"); os.makedirs(d)
for key in ("C", "F"):
    open(os.path.join(d, key + ".musicxml"), "w").write(m.drill_xml("c6-positions", key))
    for ext in ("svg", "cursor.json"): open(os.path.join(d, key + "." + ext), "w").write("")
print(json.dumps(m.stale(${JSON.stringify(out)}, ${JSON.stringify(drills)}, ${JSON.stringify(course)})))`);
    assert.deepEqual(stale.drills, []);
  });
});

test("a drill missing a key is out of date", needsPython, () => {
  withAssets(({ out, drills, course }) => {
    const stale = python(`
d = os.path.join(${JSON.stringify(drills)}, "c6-positions"); os.makedirs(d)
open(os.path.join(d, "C.musicxml"), "w").write(m.drill_xml("c6-positions", "C"))
for ext in ("svg", "cursor.json"): open(os.path.join(d, "C." + ext), "w").write("")
print(json.dumps(m.stale(${JSON.stringify(out)}, ${JSON.stringify(drills)}, ${JSON.stringify(course)})))`);
    assert.deepEqual(stale.drills, ["c6-positions"]);
  });
});

test("drill:<score> selects that drill alone, `drills` every drill, example keys none", needsPython, () => {
  const course = { exercises: [{ drill: { score: "a" } }, { drill: { score: "b" } }, {}] };
  const picks = python(`
course = ${JSON.stringify(course)}
print(json.dumps([m.drill_scores(course, set(o)) for o in ([], ["drills"], ["drill:b"], ["c6-positions"])]))`);
  assert.deepEqual(picks, [["a", "b"], ["a", "b"], ["b"], []]);
});

// The strongest oracle: the site's own committed assets, rendered by the generator on main. If
// `stale` rebuilt any example differently from how its render built it (Part 4's line breaks and
// clef changes, say), that example would count as out of date on every push and be re-rendered,
// rewriting files of lessons the push never touched.
test("every committed example and drill is up to date, Part 4 included", needsPython, () => {
  const stale = python(`print(json.dumps(m.stale()))`);
  assert.deepEqual(stale, { examples: [], drills: [] });
});

// A Part 4 exercise drilled in another key keeps the bass clef for its G7 bar, and its MusicXML is
// byte for byte what main's drill render wrote before this module built it in one place: `clefs=`,
// but not the examples' `breaks=`.
test("a Part 4 drill keeps the left hand's clef change, as main's drill render builds it", needsPython, () => {
  const [xml, mains] = python(`
k, key = "exercise-progression-chord-tones", "F"
t, ms = m.E[k]
main = m.build(t, m.transposed(ms, key), lines=True, bass=k in m.BASS_CLEF, fifths=m.KEY_FIFTHS[key], clefs=m.CLEF_CHANGES.get(k))
print(json.dumps([m.drill_xml(k, key), m.stemless(main, m.STEMLESS[k]) if k in m.STEMLESS else main]))`);
  const clefs = xml.match(/<clef number="2">.*?<\/clef>/gs) ?? [];
  assert.deepEqual(clefs.map((c) => c.match(/<sign>(\w)<\/sign>/)[1]), ["G", "F", "G"]);
  assert.equal(xml, mains);
});
