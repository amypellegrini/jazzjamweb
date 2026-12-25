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
    writeFileSync(course, JSON.stringify({ drills: { keys: ["C", "F"] }, lessons: [{ slug: "x", part: 1 }], parts: [{ number: 1, drill: { home: "C" } }], exercises: [{ id: "block-chords/c6-positions", lesson: "x" }] }));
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
  const course = {
    lessons: [{ slug: "x", part: 1 }],
    parts: [{ number: 1, drill: { home: "C" } }],
    exercises: [{ id: "block-chords/a", lesson: "x" }, { id: "block-chords/b", lesson: "x" }],
  };
  const picks = python(`
course = ${JSON.stringify(course)}
print(json.dumps([m.drill_scores(course, set(o)) for o in ([], ["drills"], ["drill:b"], ["c6-positions"])]))`);
  assert.deepEqual(picks, [["a", "b"], ["a", "b"], ["b"], []]);
});

// `stale` rebuilds each example with `example_xml`, so that is where Part 4's layout has to live: if
// it built an example without the line break or clef changes its render wrote, that example would
// count as out of date on every push and be re-rendered. Asserted on the MusicXML alone, so an edit
// to an example's source never fails this before MuseScore has re-rendered it.
test("a Part 4 example keeps its line break and clef changes", needsPython, () => {
  const [k, xml, breaks, clefs] = python(`
k = "progression-diminished"
print(json.dumps([k, m.example_xml(k), sorted(m.BREAKS[k]), m.CLEF_CHANGES[k]]))`);
  const measures = [...xml.matchAll(/<measure number="(\d+)"[^>]*>(.*?)<\/measure>/gs)];
  const newSystems = measures.filter(([, , body]) => body.includes('<print new-system="yes"/>')).map(([, n]) => Number(n));
  assert.deepEqual(newSystems, breaks, k);
  const changes = Object.fromEntries(
    measures.flatMap(([, n, body]) => {
      const clef = body.match(/<clef number="2"><sign>(\w)<\/sign>/);
      return clef ? [[n, clef[1]]] : [];
    }),
  );
  assert.deepEqual(changes, { 1: "G", ...clefs }, k);
});

// A drill is laid out in lines as its exercise is, and a key that would sit on ledger lines moves an
// octave or changes the left hand's clef (the owner's readability rule for the course's scores).
const drill = (k, key, home) => python(`print(json.dumps(m.drill_xml("${k}", "${key}", "${home}")))`);
const clefsOf = (xml) =>
  [...xml.matchAll(/<measure number="(\d+)"[^>]*>(.*?)<\/measure>/gs)].flatMap(([, n, body]) => {
    const clef = body.match(/<clef number="2"><sign>(\w)<\/sign>/);
    return clef ? [`${n}${clef[1]}`] : [];
  });
test("a drill keeps its exercise's lines", needsPython, () => {
  const lines = (xml) => [...xml.matchAll(/<measure number="(\d+)"[^>]*><print new-system="yes"\/>/g)].map(([, n]) => n);
  assert.deepEqual(lines(drill("exercise-progression-chromatic", "F", "C")), ["3"]);
  assert.deepEqual(lines(drill("exercise-diatonic", "F", "C")), ["2"]);
});

test("a drill's left hand takes the clef that reads best in its key", needsPython, () => {
  const k = "exercise-progression-chord-tones";
  assert.deepEqual(clefsOf(drill(k, "C", "C")), ["1G", "2F", "3G"]);
  assert.deepEqual(clefsOf(drill(k, "Bb", "C")), ["1G", "2F", "3G"]);
  assert.deepEqual(clefsOf(drill(k, "F", "C")), ["1G"]); // the G7 bar, a fourth higher, fits the treble staff
  assert.deepEqual(clefsOf(drill("exercise-dom7-diatonic", "Gb", "G")), ["1F"]);
  // One chord throughout, one clef throughout: E7 does not change it between bars.
  assert.deepEqual(clefsOf(drill("dom7-positions", "E", "G")), ["1F"]);
});

test("a drill takes the other octave where the nearer one runs off the staff", needsPython, () => {
  const melody = (k, key, home) => python(`print(json.dumps(m.drill_measures("${k}", "${key}", "${home}")[0][0][2][0]))`);
  assert.equal(melody("exercise-dom7-diatonic", "G", "G"), "G4");
  assert.equal(melody("exercise-dom7-diatonic", "Db", "G"), "Db5"); // up a tritone, not down to Db4
  assert.equal(melody("exercise-m7-diatonic", "G", "D"), "G4"); // down a fifth, not up to G5
  assert.equal(melody("c6-positions", "F", "C"), "F5"); // Exercise 1 is as it was
});

test("a double sharp is written as one", needsPython, () => {
  // Exercise 5 in B: G-sharp minor seventh, up to Am7, moves to F double sharp up to G sharp.
  assert.match(drill("exercise-chromatic", "B", "C"), /<step>F<\/step><alter>2<\/alter>/);
});

// Every note of every drill sounds where its exercise's does, moved by one interval throughout.
test("every drill is its exercise transposed, note for note", needsPython, () => {
  const wrong = python(`
course = json.load(open(m.COURSE))
midi = lambda n: int(n[-1]) * 12 + m.STEP[n[0]] + m.ALTER[n[1:-1]]
bad = []
for e in course["exercises"]:
    d = m.drill_of(course, e)
    notes = lambda ms: [midi(n) for bar in ms for c in bar for n in c[2] + c[3]]
    for key in course["drills"]["keys"]:
        moves = {b - a for a, b in zip(notes(m.E[d["score"]][1]), notes(m.drill_measures(d["score"], key, d["home"])), strict=True)}
        root = (m.STEP[key[0]] + m.ALTER[key[1:]] - m.STEP[d["home"]]) % 12
        if len(moves) != 1 or moves.pop() % 12 != root: bad.append([d["score"], key])
print(json.dumps(bad))`);
  assert.deepEqual(wrong, []);
});
