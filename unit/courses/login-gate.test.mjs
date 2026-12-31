import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import Eleventy from "@11ty/eleventy";
import { accessTo, gatedLessons, gateLesson, splitLesson, writeGatedLessons } from "../../scripts/login-gate.mjs";
import { askToTryAgain } from "../../worker/gated-lesson.mjs";

// Lesson 2 needs a login (amypellegrini/jazzjamweb#198) and every lesson after it needs the course
// bought (amypellegrini/jazzjamweb#96): the build publishes their teasers and keeps the whole pages
// out of the site, for the Worker alone (worker/gated-lesson.mjs).
const root = path.join(import.meta.dirname, "../..");
const read = (file) => readFileSync(path.join(root, file), "utf8");
const LESSON = "/courses/block-chords/sixth-diminished-scale/";
const course = JSON.parse(read("src/courses/block-chords/block-chords.11tydata.json"));
const wrangler = JSON.parse(read("wrangler.jsonc").replace(/^\s*\/\/.*$/gm, ""));
const paid = course.lessons.slice(2);
const squash = (text) => text.replace(/\s+/g, " ");

// A lesson's source, split where its teaser ends, and what the part after that says.
function sourceOf({ slug, url }) {
  const source = read(`src/courses/block-chords/${slug}.html`).split("---\n").at(-1);
  const end = url === LESSON ? "</p>" : url === course.lessons[0].url ? "" : "</figure>";
  const cut = end ? source.indexOf(end) + end.length : source.length;
  const shown = squash(source.slice(0, cut));
  const texts = [...source.slice(cut).matchAll(/<(p|figcaption|summary)>([\s\S]*?)<\/\1>|alt="([^"]+)"/g)].map((m) =>
    squash((m[2] ?? m[3]).replace(/<span[\s\S]*?<\/span>/g, "")).trim(),
  );
  return { shown, texts };
}
const sources = new Map(course.lessons.map((lesson) => [lesson.url, sourceOf(lesson)]));
const gated = course.lessons.slice(1);

test("lesson 1 is open, lesson 2 needs a login, and every lesson after it needs the course", () => {
  assert.equal(course.lessons[1].url, LESSON);
  assert.deepEqual(
    course.lessons.map(({ url }) => accessTo(url, course.lessons)),
    ["open", "login", ...paid.map(() => "purchase")],
  );
  assert.deepEqual(gatedLessons(course.lessons).map(({ url }) => url), gated.map(({ url }) => url));
});

test("a lesson added later needs the course without being marked, wherever it goes after lesson 2", () => {
  const added = { url: "/courses/block-chords/new/" };
  for (const at of [2, 10, course.lessons.length])
    assert.equal(accessTo(added.url, course.lessons.toSpliced(at, 0, added)), "purchase");
});

test("with no lesson marked as the one that needs a login, none is given away", () => {
  const unmarked = course.lessons.map(({ url }) => ({ url }));
  assert.ok(gatedLessons(unmarked).every(({ access }) => access === "purchase"));
  assert.equal(gatedLessons(unmarked).length, unmarked.length);
});

test("pages that are no lesson are open", () => {
  for (const url of ["/courses/block-chords/", "/courses/block-chords/buy/", "/courses/block-chords/how-to-use-this-course/"])
    assert.equal(accessTo(url, course.lessons), "open");
});

test("the deployed Worker answers first at the address of every lesson that is not open", () => {
  assert.equal(wrangler.main, "worker/main.mjs");
  const rules = wrangler.assets.run_worker_first;
  assert.deepEqual(rules, gated.map(({ url }) => url));
  // Cloudflare's limits: https://developers.cloudflare.com/workers/static-assets/binding/#run_worker_first
  assert.ok(rules.length <= 100, `${rules.length} rules`);
  for (const rule of rules) assert.ok(rule.length <= 100, rule);
});

test("the deployed Worker is built with every lesson the build kept for it", () => {
  assert.match(read(wrangler.main), /import gatedLessons from "\.\.\/_gated\/lessons\.mjs";/);
  const dir = mkdtempSync(path.join(tmpdir(), "gated-"));
  try {
    writeGatedLessons(course.lessons, { dir });
    const module = readFileSync(path.join(dir, "lessons.mjs"), "utf8");
    const files = Object.fromEntries([...module.matchAll(/^import (\w+) from "\.(\/.*\/)index\.html";$/gm)].map((m) => [m[1], m[2]]));
    // As worker/gated-lesson.mjs takes them: the page alone when it needs a login only.
    const entries = [...module.matchAll(/^ {2}"(\/.*\/)": (?:(\w+)|\{ html: (\w+), access: "(\w+)" \}),$/gm)];
    assert.deepEqual(entries.map((m) => ({ url: m[1], access: m[4] ?? "login" })), gatedLessons(course.lessons));
    for (const [, url, page, html] of entries) assert.equal(files[page ?? html], url);
    assert.equal(entries.filter(([, , page]) => page).length, 1);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test("a lesson that needs a login is cut after its first paragraph", () => {
  const { teaser, full } = splitLesson(`<a>${gateLesson("<h1>T</h1>\n<p>One</p>\n<p>Two</p>\n", "<b>Prompt</b>", "login")}</a>`);
  assert.equal(teaser, "<a><h1>T</h1>\n<p>One</p>\n<b>Prompt</b></a>");
  assert.equal(full, "<a><h1>T</h1>\n<p>One</p>\n<p>Two</p>\n</a>");
});

test("a lesson that has to be bought is cut after its first example", () => {
  const body = "<h1>T</h1>\n<p>One</p>\n<h2>H</h2><p>Two</p>\n<figure>1</figure>\n<p>Three</p><figure>2</figure>";
  const { teaser, full } = splitLesson(gateLesson(body, "<b>Prompt</b>", "purchase"));
  assert.equal(teaser, "<h1>T</h1>\n<p>One</p>\n<h2>H</h2><p>Two</p>\n<figure>1</figure>\n<b>Prompt</b>");
  assert.equal(full, body);
});

test("with no example of its own to show, a lesson that has to be bought is cut after its first paragraph", () => {
  const opening = "<h1>T</h1><p>One</p>";
  for (const rest of [
    "<p>Two</p>",
    '<p>Two</p><details class="exercise"><figure>1</figure></details>',
    '<p>Two</p><aside class="note"><p>Three</p><figure>1</figure></aside><p>Four</p>',
  ])
    assert.equal(splitLesson(gateLesson(opening + rest, "<b>Prompt</b>", "purchase")).teaser, `${opening}<b>Prompt</b>`);
});

// The course's progress goes by this: nobody has read a lesson from its teaser.
test("the teaser says on its page tag that it is one, and the whole lesson does not", () => {
  const page = `<!doctype html>\n<html lang="en"><body>${gateLesson("<p>One</p><p>Two</p>", "<b>Prompt</b>", "login")}</body></html>`;
  const { teaser, full } = splitLesson(page);
  assert.match(teaser, /<html data-teaser lang="en">/);
  assert.doesNotMatch(full, /data-teaser/);
});

test("a lesson that cannot be cut fails the build rather than being published whole", () => {
  for (const access of ["login", "purchase"])
    assert.throws(() => gateLesson("<h1>No paragraph</h1>", "<b>Prompt</b>", access), /opening paragraph/);
  assert.throws(() => splitLesson("<h1>Never gated</h1><p>One</p>"), /login gate/);
});

test("the site is not built into the folder the whole lessons are kept in", () => {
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
  const published = (url) => pages.find((p) => p.url === url).content;

  await t.test("publishes lesson 2's title, opening and a way in", () => {
    const teaser = published(LESSON);
    assert.match(teaser, /<h1>Harmonising the sixth-diminished scale<\/h1>/);
    assert.ok(squash(teaser).includes("we'll use Barry Harris's sixth-diminished scale, also known as"));
    const next = encodeURIComponent(LESSON);
    for (const page of ["sign-in", "sign-up"])
      assert.ok(teaser.includes(`href="/account/${page}/?next=${next}"`), page);
    assert.doesNotMatch(teaser, /<figure|buy-prompt/);
  });

  for (const { url, slug, title } of paid)
    await t.test(`publishes ${slug} up to its first example, then the prompt to buy`, () => {
      const teaser = published(url);
      assert.ok(teaser.includes(`<h1>${title}</h1>`));
      assert.ok(squash(teaser).includes(sources.get(url).shown.trim()));
      assert.equal(teaser.match(/<figure/g).length, 1);
      assert.match(teaser, /<\/figure>\s*(<style>[\s\S]*?<\/style>\s*)?<!-- prompt: buy -->/);
      assert.match(teaser, /<a [^>]*href="\/courses\/block-chords\/buy\/"/);
      assert.doesNotMatch(teaser, /login-prompt/);
      // What the Worker says instead when it cannot tell who has bought the course.
      const tryAgain = askToTryAgain(teaser);
      assert.match(tryAgain, /<section class="lesson-prompt try-again-prompt"/);
      assert.doesNotMatch(tryAgain, /<!-- prompt|buy-prompt|bought/);
      assert.equal(tryAgain.match(/<section/g).length, teaser.match(/<section/g).length - 1);
    });

  await t.test("holds nothing of the rest of those lessons on any page", () => {
    for (const lesson of gated) {
      const { shown, texts } = sources.get(lesson.url);
      const own = texts.filter((text) => !shown.includes(text));
      assert.ok(own.length >= 2, `${lesson.slug}: ${own.length} texts to look for`);
      for (const page of pages) {
        const content = squash(page.content);
        for (const text of own) {
          // Short captions ("Ascending and descending, in eighth notes.") are other lessons' too, and
          // some lessons open on what another says later.
          if (page.url !== lesson.url && text.length <= 60) continue;
          if (sources.get(page.url)?.shown.includes(text)) continue;
          assert.ok(!content.includes(text), `${page.url} has ${lesson.slug}: ${text}`);
        }
      }
    }
    for (const { url } of gated) {
      assert.doesNotMatch(published(url), /class="exercise"|class="drills"|login-gate:/, url);
      assert.match(published(url), /<html[^>]* data-teaser/, url);
    }
  });

  await t.test("holds nothing of them in the files copied to it", () => {
    const texts = gated.flatMap((lesson) => sources.get(lesson.url).texts).filter((text) => text.length > 60);
    const files = readdirSync(path.join(root, "src/assets"), { recursive: true })
      .filter((file) => /\.(json|m?js|txt|xml|html|md|vtt|srt)$/.test(file) && !/\.(cursor|keys)\.json$/.test(file))
      .map((file) => `src/assets/${file}`);
    assert.ok(files.some((file) => file.endsWith("narration.json")));
    for (const file of [...files, "src/llms.txt"]) {
      const content = squash(read(file));
      for (const text of texts) assert.ok(!content.includes(text), `${file}: ${text}`);
    }
  });

  await t.test("keeps the whole lessons for the Worker, without a prompt", () => {
    for (const { url, slug } of gated) {
      const full = squash(read(`_gated${url}index.html`));
      for (const text of sources.get(url).texts) assert.ok(full.includes(text), `${slug}: ${text}`);
      assert.match(full, /<section class="drills"/, slug);
      assert.doesNotMatch(full, /lesson-prompt|login-gate:|prompt: (buy|try)|<html[^>]* data-teaser/, slug);
    }
    const module = read("_gated/lessons.mjs");
    for (const { url } of gated) assert.ok(module.includes(`"${url}": `), url);
  });

  await t.test("leaves lesson 1 whole", () => {
    const content = published(course.lessons[0].url);
    assert.match(content, /<details class="exercise">/);
    assert.match(content, /<section class="drills"/);
    assert.doesNotMatch(content, /lesson-prompt|<html[^>]* data-teaser/);
  });
});
