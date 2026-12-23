import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { drillOf } from "../../scripts/drills/drill-of.mjs";

// Owner's editorial rule (22-12-2026, amypellegrini/jazzjamweb#105): "When describing exercises as
// descending or ascending, we should use parenthesis." Wrong: "Diatonic passing tones on a 2 5 1,
// descending". Correct: "Diatonic passing tones on a 2 5 1 (descending)". Held on every title and
// label of the course: lesson titles, exercise titles and the captions that label a figure, on the
// lesson pages and in the course data. Sentences, descriptions and alt text are not labels.
const courseDir = path.join(import.meta.dirname, "../../src/courses/block-chords");
const course = JSON.parse(readFileSync(path.join(courseDir, "block-chords.11tydata.json"), "utf8"));

// A label that tacks its direction on after a comma, with or without a closing full stop.
export const commaDirection = (label) => /,\s+(ascending and descending|ascending|descending)\.?$/.test(label.trim());
const text = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

test("the rule reads a direction after a comma, and passes one in parentheses", () => {
  assert.ok(commaDirection("Diatonic passing tones on a 2 5 1, descending"));
  assert.ok(commaDirection("The 2 5 1 line with diatonic passing tones, ascending."));
  assert.ok(commaDirection("Diatonic passing tones for the minor 7th, ascending and descending"));
  assert.ok(!commaDirection("Diatonic passing tones on a 2 5 1 (descending)"));
  assert.ok(!commaDirection("The 2 5 1 line with diatonic passing tones (ascending)."));
  assert.ok(!commaDirection("Ascending, in eighth notes."));
});

test("no lesson, exercise or drill title in the course data ends in a direction after a comma", () => {
  const titles = [
    ...course.parts.map((part) => part.title),
    ...course.lessons.map((lesson) => lesson.title),
    ...course.exercises.flatMap((exercise) => [exercise.title, drillOf(exercise, course).title]),
  ];
  assert.ok(titles.length > 0);
  assert.deepEqual(titles.filter(commaDirection), []);
});

const pages = readdirSync(courseDir).filter((file) => file.endsWith(".html"));
test("the course has pages to read", () => assert.ok(pages.length > 20));
for (const file of pages) {
  test(`${file}: no title or caption ends in a direction after a comma`, () => {
    const html = readFileSync(path.join(courseDir, file), "utf8");
    const labels = [...html.matchAll(/<(h1|h2|h3|summary|figcaption)\b[^>]*>([\s\S]*?)<\/\1>/g)].map(([, , body]) =>
      text(body),
    );
    assert.deepEqual(labels.filter(commaDirection), []);
  });
}
