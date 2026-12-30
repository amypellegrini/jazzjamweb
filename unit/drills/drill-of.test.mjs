import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { drillOf } from "../../scripts/drills/drill-of.mjs";
import { plan } from "../../scripts/render-assets/plan.mjs";
import { needsPython } from "../sheet-music/probe.mjs";

// Every exercise of the catalogue has a Drills box (amypellegrini/jazzjamweb#142), worked out from
// the exercise, its lesson and its part. The page (drillOf), the generator (block-chords.py) and
// the render plan (plan.mjs) each read the course data: these tests hold the three together.
const root = path.join(import.meta.dirname, "../..");
const DATA = "src/courses/block-chords/block-chords.11tydata.json";
const course = JSON.parse(readFileSync(path.join(root, DATA), "utf8"));
const drillFor = (id, from = course) => drillOf(from.exercises.find((e) => e.id === `block-chords/${id}`), from);

// A lesson added later: its lesson entry and its exercise in the catalogue, and nothing else.
const extended = structuredClone(course);
extended.lessons.push({
  url: "/courses/block-chords/made-up-lesson/",
  slug: "made-up-lesson",
  title: "A made-up lesson (descending)",
  exampleStart: 73,
  exerciseStart: 28,
  part: 2,
});
extended.exercises.push({
  id: "block-chords/exercise-made-up",
  number: 29,
  title: "A made-up exercise",
  lesson: "made-up-lesson",
});

function python(body, input) {
  const run = spawnSync("python3", ["-B", "-c", `
import importlib.util, json, sys
sys.argv = ["importer"]
spec = importlib.util.spec_from_file_location("block_chords", ${JSON.stringify(path.join(root, "scripts/sheet-music/block-chords.py"))})
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
course = json.load(sys.stdin)
${body}`], { encoding: "utf8", input: JSON.stringify(input), env: { ...process.env, MSCORE: "/usr/bin/false" }, maxBuffer: 64 * 1024 * 1024 });
  assert.equal(run.status, 0, run.stderr);
  return JSON.parse(run.stdout);
}

test("every exercise has a drill of its own score", () => {
  assert.ok(course.exercises.length > 0);
  for (const exercise of course.exercises)
    assert.equal(`block-chords/${drillOf(exercise, course).score}`, exercise.id);
});

// Owner, 23-12-2026: the key button is the chord root, D gives Dm7 and G gives G7, and a 2 5 1
// drill's key is the major key it resolves to. Progress is stored under that key.
test("a drill opens on its lesson's own chord", () => {
  for (const [id, home, chord] of [
    ["c6-positions", "C", "C6"],
    ["exercise-two-five-one", "C", "C6"], // Part 1: a C6 scale, whatever its passing tones
    ["m7-positions", "D", "Dm7"],
    ["exercise-dom7-chromatic", "G", "G7"],
    ["exercise-progression-scales", "C", "2 5 1 in C"],
    ["exercise-progression-descending-two-five-one", "C", "2 5 1 in C"],
  ]) {
    const drill = drillFor(id);
    assert.equal(drill.home, home, id);
    assert.equal(drill.chord.replace("{key}", drill.names[home]), chord, id);
  }
});

test("a key is named as its chord is written, in the twelve keys progress is stored under", () => {
  const named = (id) => course.drills.keys.map((key) => drillFor(id).names[key]).join(" ");
  assert.equal(named("c6-positions"), "C F B♭ E♭ A♭ D♭ G♭ B E A D G");
  assert.equal(named("m7-positions"), "C F B♭ E♭ A♭ C♯ F♯ B E A D G");
  assert.equal(named("dom7-positions"), "C F B♭ E♭ A♭ D♭ F♯ B E A D G");
});

test("a drill is titled after its lesson, its direction last, unless the exercise says otherwise", () => {
  assert.equal(drillFor("c6-positions").title, "Block chords scale in all keys");
  assert.equal(drillFor("m7-positions").title, "Building the minor 7th block chords in all keys");
  assert.equal(
    drillFor("exercise-progression-descending-diatonic").title,
    "Diatonic passing tones on a 2 5 1 in all keys (descending)",
  );
  const titles = course.exercises.map((exercise) => drillOf(exercise, course).title);
  assert.equal(new Set(titles).size, titles.length, "no two drills share a title");
  for (const title of titles) assert.doesNotMatch(title, /,\s+(ascending|descending)|\btune\b/);
});

test("a part that does not say what its drills play fails, rather than guess", () => {
  const silent = structuredClone(course);
  delete silent.parts[1].drill;
  assert.throws(() => drillFor("m7-positions", silent), /Part 2/);
});

test("the generator, the plan and the page drill the same exercises, a new lesson's included", needsPython, () => {
  for (const data of [course, extended]) {
    const drills = data.exercises.map((exercise) => drillOf(exercise, data));
    const scores = drills.map((drill) => drill.score);
    const [generated, homes] = python(
      `print(json.dumps([m.drill_scores(course, set()), [m.drill_of(course, e)["home"] for e in course["exercises"]]]))`, data);
    assert.deepEqual(generated, scores);
    assert.deepEqual(homes, drills.map((drill) => drill.home));
    const planned = plan({
      courseAfter: data, pages: {}, only: ["all"], narration: false, stale: { examples: [], drills: [] },
    });
    assert.deepEqual(planned.drills, scores);
  }
});

test("each score names the chord its button names, in every key", needsPython, () => {
  const opening = python(`
out = {}
for e in course["exercises"]:
    d = m.drill_of(course, e)
    out[e["id"]] = {k: [c[1] for bar in m.drill_measures(d["score"], k, d["home"]) for c in bar if c[1]] for k in course["drills"]["keys"]}
print(json.dumps(out))`, course);
  const plain = (name) => name.replaceAll("♭", "b").replaceAll("♯", "#");
  for (const exercise of course.exercises) {
    const drill = drillOf(exercise, course);
    const progression = drill.chord.startsWith("2 5 1");
    for (const key of course.drills.keys) {
      const symbols = opening[exercise.id][key];
      const name = plain(drill.names[key]);
      // A 2 5 1 names each bar's chord, and resolves to the 6 chord of the key.
      if (progression) assert.deepEqual([symbols.length, symbols[2]], [3, `${name}6`], `${exercise.id} ${key}`);
      else assert.deepEqual(symbols, [plain(drill.chord).replace("{key}", name)], `${exercise.id} ${key}`);
    }
  }
});

test("a drill in its home key is the exercise itself", needsPython, () => {
  const same = python(`
drills = [m.drill_of(course, e) for e in course["exercises"]]
print(json.dumps([[d["score"], m.drill_xml(d["score"], d["home"], d["home"]) == m.example_xml(d["score"])] for d in drills]))`, course);
  assert.deepEqual(same.filter(([, equal]) => !equal), []);
});

test("a lesson added to the course data gets its Drills box on its page, with no other change", { timeout: 120_000 }, () => {
  const dir = mkdtempSync(path.join(tmpdir(), "drills-site-"));
  try {
    cpSync(path.join(root, "src"), path.join(dir, "src"), {
      recursive: true,
      filter: (from) => from !== path.join(root, "src/assets"),
    });
    mkdirSync(path.join(dir, "src/assets"));
    for (const name of [".eleventy.js", "scripts", "worker"]) cpSync(path.join(root, name), path.join(dir, name), { recursive: true });
    cpSync(path.join(root, "package.json"), path.join(dir, "package.json"));
    symlinkSync(path.join(root, "node_modules"), path.join(dir, "node_modules"));
    writeFileSync(path.join(dir, DATA), JSON.stringify(extended));
    writeFileSync(
      path.join(dir, "src/courses/block-chords/made-up-lesson.html"),
      `---\nlesson: 29\n---\n<h1>A made-up lesson</h1>\n<p>Its opening.</p>\n<details class="exercise"><summary>A made-up exercise</summary></details>\n`,
    );
    const build = spawnSync("node", ["node_modules/@11ty/eleventy/cmd.cjs", "--quiet"], { cwd: dir, encoding: "utf8" });
    assert.equal(build.status, 0, build.stderr + build.stdout);
    // A lesson that is not open to everyone is whole only in _gated/ (scripts/login-gate.mjs).
    const page = (slug) => {
      const [whole, published] = ["_gated", "_site"].map((d) => path.join(dir, d, "courses/block-chords", slug, "index.html"));
      return readFileSync(existsSync(whole) ? whole : published, "utf8");
    };
    const html = page("made-up-lesson");
    assert.equal(html.match(/<section class="drills"/g)?.length, 1);
    const config = JSON.parse(html.match(/class="drills-config">([\s\S]*?)<\/script>/)[1]);
    assert.equal(config.exerciseId, "block-chords/exercise-made-up");
    assert.equal(config.scores, "/assets/courses/block-chords/drills/exercise-made-up/");
    assert.equal(config.home, "D");
    assert.match(html, /A made-up lesson in all keys \(descending\)/);
    // And one box, its own, on every lesson there already was.
    for (const exercise of course.exercises) {
      const boxes = [...page(exercise.lesson).matchAll(/class="drills-config">([\s\S]*?)<\/script>/g)];
      assert.deepEqual(boxes.map(([, json]) => JSON.parse(json).exerciseId), [exercise.id], exercise.lesson);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
