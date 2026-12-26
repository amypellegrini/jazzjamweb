// Cuts a lesson that needs a login ("access": "login" in the course data) in two at build time
// (amypellegrini/jazzjamweb#198): the teaser, which is published, and the whole page, which is
// written to _gated/, outside the site, for the Worker to give to signed-in students.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const PROMPT = "<!-- login-gate: prompt -->";
const REST = "<!-- login-gate: rest -->";
const END = "<!-- login-gate: end -->";

// The lesson's body, marked where its opening (up to its first paragraph) ends.
export function gateLesson(body, prompt) {
  const opening = body.match(/^[\s\S]*?<\/p>\n?/)?.[0];
  if (!opening) throw new Error("A lesson that needs a login has no opening paragraph to show");
  return opening + PROMPT + prompt + REST + body.slice(opening.length) + END;
}

// The two pages in a page rendered from a marked body. Refuses a page that is not marked, so a
// lesson is never published whole by mistake.
export function splitLesson(page) {
  const [before, prompt, rest, after, ...more] = page.split(/<!-- login-gate: (?:prompt|rest|end) -->/);
  if (after === undefined || more.length) throw new Error("A lesson that needs a login has no login gate");
  // The teaser says it is one, before anything else on the page: a script that records a lesson as
  // read must leave it alone (src/_includes/block-chords/syllabus.njk, course-progress.mjs).
  return { teaser: before.replace("<html", "<html data-teaser") + prompt + after, full: before + rest + after };
}

// Publishes the teaser of the page at url and keeps its whole page in dir.
export function publishTeaser(page, { url, dir = "_gated" }) {
  const { teaser, full } = splitLesson(page);
  const file = path.join(dir, url, "index.html");
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, full);
  return teaser;
}
