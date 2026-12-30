import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import Eleventy from "@11ty/eleventy";
import { gateLesson, splitLesson } from "../../scripts/login-gate.mjs";

// Lesson 2 needs a login (amypellegrini/jazzjamweb#198): the build publishes its teaser and keeps
// the whole page out of the site, for the Worker alone (worker/gated-lesson.mjs).
const root = path.join(import.meta.dirname, "../..");
const read = (file) => readFileSync(path.join(root, file), "utf8");
const LESSON = "/courses/block-chords/sixth-diminished-scale/";
const course = JSON.parse(read("src/courses/block-chords/block-chords.11tydata.json"));
// Whatever the lesson's source says after its opening paragraph.
const source = read("src/courses/block-chords/sixth-diminished-scale.html").split("---\n").at(-1);
const hidden = source.slice(source.indexOf("</p>") + 4);
const squash = (text) => text.replace(/\s+/g, " ");
const hiddenTexts = [...hidden.matchAll(/<(p|figcaption|summary)>([\s\S]*?)<\/\1>|alt="([^"]+)"/g)].map((m) =>
  squash((m[2] ?? m[3]).replace(/<span[\s\S]*?<\/span>/g, "")).trim(),
);

test("only the sixth-diminished lesson needs a login", () => {
  assert.deepEqual(course.lessons.filter((l) => l.access).map((l) => [l.url, l.access]), [[LESSON, "login"]]);
});

test("the deployed Worker holds every lesson that needs a login, and answers at its address first", () => {
  const wrangler = JSON.parse(read("wrangler.jsonc").replace(/^\s*\/\/.*$/gm, ""));
  const main = read(wrangler.main);
  const gated = course.lessons.filter((l) => l.access === "login").map((l) => l.url);
  assert.equal(wrangler.main, "worker/main.mjs");
  assert.deepEqual(wrangler.assets.run_worker_first, gated);
  assert.deepEqual([...main.matchAll(/from "\.\.\/_gated(\/.*\/)index\.html"/g)].map((m) => m[1]), gated);
  assert.deepEqual([...main.matchAll(/^ {2}"(\/.*\/)":/gm)].map((m) => m[1]), gated);
});

test("a lesson is cut after its first paragraph", () => {
  const { teaser, full } = splitLesson(`<a>${gateLesson("<h1>T</h1>\n<p>One</p>\n<p>Two</p>\n", "<b>Prompt</b>")}</a>`);
  assert.equal(teaser, "<a><h1>T</h1>\n<p>One</p>\n<b>Prompt</b></a>");
  assert.equal(full, "<a><h1>T</h1>\n<p>One</p>\n<p>Two</p>\n</a>");
});

// The course's progress goes by this: nobody has read a lesson from its teaser.
test("the teaser says on its page tag that it is one, and the whole lesson does not", () => {
  const page = `<!doctype html>\n<html lang="en"><body>${gateLesson("<p>One</p><p>Two</p>", "<b>Prompt</b>")}</body></html>`;
  const { teaser, full } = splitLesson(page);
  assert.match(teaser, /<html data-teaser lang="en">/);
  assert.doesNotMatch(full, /data-teaser/);
});

test("a lesson that cannot be cut fails the build rather than being published whole", () => {
  assert.throws(() => gateLesson("<h1>No paragraph</h1>", "<b>Prompt</b>"), /opening paragraph/);
  assert.throws(() => splitLesson("<h1>Never gated</h1><p>One</p>"), /login gate/);
});

test("the site is not built into the folder the whole lessons are kept in", () => {
  const wrangler = JSON.parse(read("wrangler.jsonc").replace(/^\s*\/\/.*$/gm, ""));
  assert.equal(wrangler.assets.directory, "./_site");
  assert.match(read(".gitignore"), /^_gated\/$/m);
});

test("the narration is recorded from the whole lesson, not from its teaser", () => {
  assert.match(read(".github/workflows/render-assets.yml"), /_gated\/courses\/block-chords\/\$slug\/index\.html/);
});

test("the built site", { timeout: 120_000 }, async (t) => {
  // Every page as `npm run build` writes it, without the copied assets. LESSON_GATE is the dev
  // server's alone: a build must not listen to it.
  process.env.LESSON_GATE = "off";
  const pages = await new Eleventy(undefined, undefined, { configPath: ".eleventy.js", quietMode: true }).toJSON();
  const teaser = pages.find((p) => p.url === LESSON).content;

  await t.test("publishes the lesson's title, opening and a way in", () => {
    assert.match(teaser, /<h1>Harmonising the sixth-diminished scale<\/h1>/);
    assert.ok(squash(teaser).includes("we'll use Barry Harris's sixth-diminished scale, also known as"));
    const next = encodeURIComponent(LESSON);
    for (const page of ["sign-in", "sign-up"])
      assert.ok(teaser.includes(`href="/account/${page}/?next=${next}"`), page);
  });

  await t.test("holds nothing of the rest of the lesson on any page", () => {
    assert.ok(hiddenTexts.length >= 9, `${hiddenTexts.length} texts to look for`);
    for (const page of pages) {
      // Short captions ("Ascending and descending, in eighth notes.") are other lessons' too.
      const texts = page.url === LESSON ? hiddenTexts : hiddenTexts.filter((text) => text.length > 60);
      for (const text of texts) assert.ok(!squash(page.content).includes(text), `${page.url}: ${text}`);
    }
    assert.doesNotMatch(teaser, /<figure|class="exercise"|class="drills"|login-gate:/);
    assert.match(teaser, /<html[^>]* data-teaser/);
  });

  await t.test("keeps the whole lesson for the Worker, without the prompt", () => {
    const full = squash(read(`_gated${LESSON}index.html`));
    for (const text of hiddenTexts) assert.ok(full.includes(text), text);
    assert.match(full, /<section class="drills"/);
    assert.doesNotMatch(full, /login-prompt|login-gate:|<html[^>]* data-teaser/);
  });

  // A buyer with a problem is one click from help on every page, whatever footer it has
  // (amypellegrini/jazzjamweb#101). Checked here because this is where every page is built.
  await t.test("links to the help page from every page's footer", () => {
    const html = pages.filter((p) => p.outputPath.endsWith(".html"));
    assert.ok(html.length > 30, `${html.length} pages`);
    const linked = (content) => /<a href="\/help\/">Help<\/a>/.test(content.match(/<footer[\s\S]*?<\/footer>/g)?.at(-1) ?? "");
    assert.deepEqual(html.filter((p) => !linked(p.content)).map((p) => p.url), []);
    assert.ok(linked(read(`_gated${LESSON}index.html`)), "the whole gated lesson");
    assert.ok(html.some((p) => p.url === "/help/"), "the help page itself");
  });

  await t.test("leaves every other lesson whole", () => {
    for (const lesson of course.lessons.filter((l) => l.url !== LESSON)) {
      const { content } = pages.find((p) => p.url === lesson.url);
      assert.match(content, /<details class="exercise">/, lesson.slug);
      assert.doesNotMatch(content, /login-prompt|<html[^>]* data-teaser/, lesson.slug);
    }
  });
});
