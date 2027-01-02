// Cuts a lesson that is not open to everyone in two at build time: the teaser, which is published,
// and the whole page, which is written to _gated/, outside the site, for the Worker to give to the
// students who may read it: the signed-in ones for the lesson that needs a login
// (amypellegrini/jazzjamweb#198), the ones who have the course for every lesson after it
// (amypellegrini/jazzjamweb#96).
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const PROMPT = "<!-- login-gate: prompt -->";
const REST = "<!-- login-gate: rest -->";
const END = "<!-- login-gate: end -->";

// What it takes to read the page at url: "open", "login" or "purchase". The course data marks the
// lesson that needs a login ("access": "login"), and every lesson after it in course order needs
// the course bought. That is worked out rather than marked, so a lesson added later cannot be
// published whole because somebody forgot to mark it.
export function accessTo(url, lessons) {
  const at = lessons.findIndex((lesson) => lesson.url === url);
  const login = lessons.findIndex((lesson) => lesson.access === "login");
  if (at < 0 || at < login) return "open";
  return at === login ? "login" : "purchase";
}

// The lessons not open to everyone, in course order, with what each takes.
export const gatedLessons = (lessons) =>
  lessons.map(({ url }) => ({ url, access: accessTo(url, lessons) })).filter(({ access }) => access !== "open");

// How much of a lesson its teaser shows. One that needs a login: up to its first paragraph. One
// that has to be bought: up to its first notated example, the same way when it has none before its
// exercise (or only inside another box, such as a note, which cannot be cut in half).
function openingOf(body, access) {
  const paragraph = body.match(/^[\s\S]*?<\/p>\n?/)?.[0];
  if (access !== "purchase") return paragraph;
  const example = body.match(/^[\s\S]*?<\/figure>\n?/)?.[0];
  return example && !/<(?:details|aside|section|div)\b/.test(example) ? example : paragraph;
}

// The lesson's body, marked where its opening ends.
export function gateLesson(body, prompt, access) {
  const opening = openingOf(body, access);
  if (!opening) throw new Error("A lesson that is not open to everyone has no opening paragraph to show");
  return opening + PROMPT + prompt + REST + body.slice(opening.length) + END;
}

// The two pages in a page rendered from a marked body. Refuses a page that is not marked, so a
// lesson is never published whole by mistake.
export function splitLesson(page) {
  const [before, prompt, rest, after, ...more] = page.split(/<!-- login-gate: (?:prompt|rest|end) -->/);
  if (after === undefined || more.length) throw new Error("A lesson that is not open to everyone has no login gate");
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

// The module worker/main.mjs builds into the Worker: by its address, each lesson's whole page, with
// what it takes to read it when that is more than a login (worker/gated-lesson.mjs). Written by the
// build from the lesson list, so none can be left out.
export function writeGatedLessons(lessons, { dir = "_gated" } = {}) {
  const gated = gatedLessons(lessons);
  const imports = gated.map(({ url }, i) => `import lesson${i} from ${JSON.stringify(`.${url}index.html`)};\n`);
  const entries = gated.map(({ url, access }, i) => {
    const lesson = access === "login" ? `lesson${i}` : `{ html: lesson${i}, access: "${access}" }`;
    return `  ${JSON.stringify(url)}: ${lesson},\n`;
  });
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "lessons.mjs"), `${imports.join("")}\nexport default {\n${entries.join("")}};\n`);
}
