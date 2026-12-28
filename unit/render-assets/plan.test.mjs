import { test } from "node:test";
import assert from "node:assert/strict";

import { lessonExamples, plan } from "../../scripts/render-assets/plan.mjs";

// The Render Assets workflow renders per lesson: what a push changed decides which lessons are
// rendered, and each lesson's examples, drills and narration are all that may change. These
// fixtures stand in for the course: three lessons, each with its own examples, one shared.
const course = {
  lessons: [
    { slug: "one", title: "One" },
    { slug: "two", title: "Two" },
    { slug: "three", title: "Three" },
  ],
  drills: { keys: ["C", "F"] },
  exercises: [
    { id: "block-chords/ex-one", number: 1, lesson: "one" },
    { id: "block-chords/ex-two", number: 2, lesson: "two" },
    { id: "block-chords/ex-three", number: 3, lesson: "three", drill: { score: "ex-three-drill" } },
  ],
};
const figure = (k) => `<figure>
    <img src="/assets/articles/block-chords/${k}.svg" alt="" />
    <audio controls src="/assets/articles/block-chords/${k}.mp3"></audio>
  </figure>`;
const pages = {
  one: `<h1>One</h1>${figure("a")}${figure("ex-one")}${figure("shared")}`,
  two: `<h1>Two</h1>${figure("b")}${figure("ex-two")}`,
  three: `<h1>Three</h1>${figure("c")}${figure("ex-three")}${figure("shared")}`,
};
const nothingStale = { examples: [], drills: [] };
const allStale = {
  examples: ["a", "b", "c", "ex-one", "ex-two", "ex-three", "shared", "article-only"],
  drills: ["ex-one", "ex-two", "ex-three-drill"],
};

function planFor({ changed = [], before = course, after = course, stale = nothingStale, ...rest }) {
  return plan({ changed, courseBefore: before, courseAfter: after, pages, stale, ...rest });
}

const LESSON = (slug) => `src/courses/block-chords/${slug}.html`;
const DATA = "src/courses/block-chords/block-chords.11tydata.json";

test("a lesson's examples are the figures its page shows", () => {
  assert.deepEqual(lessonExamples(pages.one), ["a", "ex-one", "shared"]);
});

test("a keyboard chart or cursor file names its example once", () => {
  const html = `<img src="/assets/articles/block-chords/m7-dorian.keyboard.svg">
    <div data-cursor="/assets/articles/block-chords/m7-dorian.cursor.json"></div>`;
  assert.deepEqual(lessonExamples(html), ["m7-dorian"]);
});

test("editing one lesson narrates that lesson only", () => {
  const p = planFor({ changed: [LESSON("two")] });
  assert.deepEqual(p.narration, ["two"]);
});

test("editing one lesson renders only that lesson's out-of-date examples", () => {
  const p = planFor({ changed: [LESSON("two")], stale: allStale });
  assert.deepEqual(p.examples, ["b", "ex-two"]);
  assert.deepEqual(p.keyboards, ["b", "ex-two", "drill:ex-two"]);
  assert.deepEqual(p.drills, ["ex-two"]);
});

test("editing a lesson's text alone renders no sheet music", () => {
  const p = planFor({ changed: [LESSON("one")] });
  assert.deepEqual(p.examples, []);
  assert.deepEqual(p.drills, []);
  assert.deepEqual(p.keyboards, []);
});

test("an edited lesson's out-of-date drill is rendered with it, keyboards included", () => {
  const p = planFor({ changed: [LESSON("one")], stale: { examples: [], drills: ["ex-one"] } });
  assert.deepEqual(p.drills, ["ex-one"]);
  assert.deepEqual(p.keyboards, ["drill:ex-one"]);
});

test("a sheet music change renders the out-of-date examples of every lesson, not their narration", () => {
  const p = planFor({
    changed: ["scripts/sheet-music/block-chords.py"],
    stale: { examples: ["c"], drills: [] },
  });
  assert.deepEqual(p.examples, ["c"]);
  assert.deepEqual(p.lessons, ["three"]);
  assert.deepEqual(p.narration, []);
});

test("an example only the retired article shows is never rendered", () => {
  const p = planFor({ changed: ["scripts/sheet-music/block-chords.py"], stale: allStale });
  assert.ok(!p.examples.includes("article-only"), p.examples.join(" "));
});

test("the retired article's page drives nothing", () => {
  const p = planFor({ changed: ["src/articles/block-chords/index.html"], stale: allStale });
  assert.deepEqual(p, { lessons: [], examples: [], keyboards: [], drills: [], narration: [] });
});

test("an example two lessons share is rendered once", () => {
  const p = planFor({ changed: [LESSON("one"), LESSON("three")], stale: { examples: ["shared"], drills: [] } });
  assert.deepEqual(p.examples, ["shared"]);
});

test("the course landing page is not a lesson", () => {
  const p = planFor({ changed: ["src/courses/block-chords/index.html"], stale: allStale });
  assert.deepEqual(p.lessons, []);
});

// The course's introduction is no lesson, but it is read along like one. The example, exercise and
// drill it shows are a lesson's own, rendered with that lesson.
const INTRO = "how-to-use-this-course";
const withIntro = (input) =>
  plan({
    courseBefore: course,
    courseAfter: course,
    stale: allStale,
    pages: { ...pages, [INTRO]: `<h1>How to use</h1>${figure("a")}${figure("ex-one")}` },
    ...input,
  });

test("editing the introduction records its narration and renders nothing", () => {
  assert.deepEqual(withIntro({ changed: [LESSON(INTRO)] }), {
    lessons: [INTRO], examples: [], keyboards: [], drills: [], narration: [INTRO],
  });
});

test("the introduction is narrated with the lessons when the narrator changes, or by hand", () => {
  const everything = [INTRO, "one", "two", "three"];
  assert.deepEqual(withIntro({ changed: ["scripts/narration/narrate.py"] }).narration, everything);
  assert.deepEqual(withIntro({ only: ["all"] }).narration, everything);
  assert.deepEqual(withIntro({ only: [INTRO] }), {
    lessons: [INTRO], examples: [], keyboards: [], drills: [], narration: [INTRO],
  });
});

test("changing one lesson's course data re-renders that lesson only", () => {
  const after = structuredClone(course);
  after.exercises[1].drill = { title: "Two in all keys" };
  const p = planFor({ changed: [DATA], after, stale: { examples: [], drills: ["ex-two"] } });
  assert.deepEqual(p.lessons, ["two"]);
  assert.deepEqual(p.narration, ["two"]);
  assert.deepEqual(p.drills, ["ex-two"]);
});

test("renaming a lesson's title re-narrates only that lesson", () => {
  const after = structuredClone(course);
  after.lessons[2].title = "Three, renamed";
  const p = planFor({ changed: [DATA], after });
  assert.deepEqual(p.narration, ["three"]);
});

test("changing the drill keys renders every lesson's out-of-date drills", () => {
  const after = structuredClone(course);
  after.drills.keys.push("Bb");
  const p = planFor({ changed: [DATA], after, stale: { examples: [], drills: ["ex-one", "ex-three-drill"] } });
  assert.deepEqual(p.drills, ["ex-one", "ex-three-drill"]);
});

test("a style sheet change re-renders every lesson's examples", () => {
  const p = planFor({ changed: ["scripts/sheet-music/detail.mss"] });
  assert.deepEqual(p.examples, ["a", "ex-one", "shared", "b", "ex-two", "c", "ex-three"]);
  assert.deepEqual(p.drills, ["ex-one", "ex-two", "ex-three-drill"]);
});

test("a keyboard script change redraws every lesson's keyboards and nothing else", () => {
  const p = planFor({ changed: ["scripts/keyboards/keyboard.js"] });
  assert.deepEqual(p.keyboards, [
    "a", "ex-one", "shared", "b", "ex-two", "c", "ex-three",
    "drill:ex-one", "drill:ex-two", "drill:ex-three-drill",
  ]);
  assert.deepEqual(p.drills, []);
  assert.deepEqual(p.examples, []);
  assert.deepEqual(p.narration, []);
});

test("a narration script change narrates every lesson", () => {
  const p = planFor({ changed: ["scripts/narration/narrate.py"] });
  assert.deepEqual(p.narration, ["one", "two", "three"]);
  assert.deepEqual(p.examples, []);
});

test("a change to the workflow alone renders nothing that is up to date", () => {
  const p = planFor({ changed: [".github/workflows/render-assets.yml"] });
  assert.deepEqual(p, { lessons: [], examples: [], keyboards: [], drills: [], narration: [] });
});

test("a run by hand renders the lessons it names in full", () => {
  const p = planFor({ only: ["two"] });
  assert.deepEqual(p.examples, ["b", "ex-two"]);
  assert.deepEqual(p.keyboards, ["b", "ex-two", "drill:ex-two"]);
  assert.deepEqual(p.narration, ["two"]);
  assert.deepEqual(p.drills, ["ex-two"]);
});

test("a run by hand for every lesson renders every lesson and nothing of the article", () => {
  const p = planFor({ only: ["all"] });
  assert.deepEqual(p.lessons, ["one", "two", "three"]);
  assert.deepEqual(p.drills, ["ex-one", "ex-two", "ex-three-drill"]);
  assert.ok(!p.examples.includes("article-only"));
});

test("a run by hand can leave out the sheet music or the narration", () => {
  assert.deepEqual(planFor({ only: ["two"], sheet: false }).examples, []);
  assert.deepEqual(planFor({ only: ["two"], sheet: false }).keyboards, []);
  assert.deepEqual(planFor({ only: ["two"], narration: false }).narration, []);
});

test("a run by hand naming no such lesson fails", () => {
  assert.throws(() => planFor({ only: ["nope"] }), /no lesson "nope"/);
});
