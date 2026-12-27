import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

// The exercise catalogue (amypellegrini/jazzjamweb#115): every exercise of the Block Chords
// course listed once as course data, so practice storage (#116), the Practice Grid (#117) and
// the dashboard (#141) share one list to refer to. The oracle is the lesson pages themselves:
// each `<details class="exercise">` box a lesson holds is one exercise, named by its summary and
// identified by the score it shows. A box missing from the catalogue, listed twice, or listed
// under the wrong lesson fails here.
const root = path.join(import.meta.dirname, "../..");
const courseDir = path.join(root, "src/courses/block-chords");
const course = JSON.parse(readFileSync(path.join(courseDir, "block-chords.11tydata.json"), "utf8"));

// Every part is in scope: Part 5, descoped on 02-12-2026, came back as the course's last part
// on 21-12-2026 (amypellegrini/jazzjamweb#105), and the planned Part 6 was dropped.
const inScope = course.lessons;

const text = (html) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

// The exercises a lesson page holds, in page order, numbered course-wide as their badges are.
const pageExercises = (lesson) => {
  const html = readFileSync(path.join(courseDir, `${lesson.slug}.html`), "utf8");
  const boxes = html.match(/<details class="exercise">[\s\S]*?<\/details>/g) ?? [];
  return boxes.map((box, i) => {
    const summary = box.match(/<summary>([\s\S]*?)<\/summary>/)[1];
    const score = box.match(/src="\/assets\/articles\/block-chords\/([^"]+)\.svg"/)[1];
    return {
      id: `block-chords/${score}`,
      number: lesson.exerciseStart + i + 1,
      title: text(summary.replace(/<span class="exercise-label">[\s\S]*?<\/span>/, "")),
      lesson: lesson.slug,
    };
  });
};

const byNumber = (a, b) => a.number - b.number;
const catalogued = course.exercises.map(({ id, number, title, lesson }) => ({ id, number, title, lesson }));

// Pages of the course that are not lessons: its landing page and its introduction.
const NOT_LESSONS = ["index.html", "how-to-use-this-course.html"];

test("the pages that are not lessons add no exercise: any they show is a lesson's own", () => {
  const catalogue = new Set(course.exercises.map((exercise) => exercise.id));
  for (const file of NOT_LESSONS) {
    const html = readFileSync(path.join(courseDir, file), "utf8");
    for (const [box] of html.matchAll(/<details class="exercise">[\s\S]*?<\/details>/g)) {
      const score = box.match(/src="\/assets\/articles\/block-chords\/([^"]+)\.svg"/)[1];
      assert.ok(catalogue.has(`block-chords/${score}`), `${file}: ${score}`);
    }
  }
});

test("every lesson page of the course is a listed lesson, so none of its exercises go unchecked", () => {
  const pages = readdirSync(courseDir)
    .filter((file) => file.endsWith(".html") && !NOT_LESSONS.includes(file))
    .map((file) => file.replace(/\.html$/, ""))
    .sort();
  assert.deepEqual(pages, course.lessons.map((lesson) => lesson.slug).sort());
});

test("the lesson pages hold exercises to catalogue", () => {
  assert.ok(inScope.flatMap(pageExercises).length > 0);
});

test("Part 5's lessons are catalogued, one exercise each", () => {
  const part5 = course.lessons.filter((lesson) => lesson.part === 5);
  assert.ok(part5.length > 0, "Part 5 has lessons");
  for (const lesson of part5)
    assert.equal(course.exercises.filter((exercise) => exercise.lesson === lesson.slug).length, 1, lesson.slug);
});

test("every exercise of the in-scope lessons appears in the catalogue exactly once", () => {
  const expected = inScope.flatMap(pageExercises).sort(byNumber);
  assert.deepEqual([...catalogued].sort(byNumber), expected);
});

test("each exercise has its own identifier and number", () => {
  const ids = course.exercises.map((exercise) => exercise.id);
  const numbers = course.exercises.map((exercise) => exercise.number);
  assert.equal(new Set(ids).size, ids.length, "ids are unique");
  assert.equal(new Set(numbers).size, numbers.length, "numbers are unique");
});

test("an exercise carries no target tempo or proficiency (owner, 15-12-2026)", () => {
  const allowed = new Set(["id", "number", "title", "lesson", "drill"]);
  for (const exercise of course.exercises)
    for (const field of Object.keys(exercise))
      assert.ok(allowed.has(field), `${exercise.id} has an unexpected field "${field}"`);
});
