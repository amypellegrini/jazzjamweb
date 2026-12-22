import { test, expect, type Page } from "@playwright/test";
import { createHash } from "node:crypto";

// The course's introduction (amypellegrini/jazzjamweb#178): what each element of a lesson is and
// how to use it, with a score and keyboard to try. It opens the course without being one of its
// lessons, so the lessons keep their numbers, examples and exercises.
const BASE = "/courses/block-chords/";
const INTRO = `${BASE}how-to-use-this-course/`;
const TITLE = "How to use this course";
const LESSON_1 = `${BASE}building-block-chords/`;

// The text under one of the page's headings, as far as the next one.
const section = (page: Page, heading: string) =>
  page.locator("article").evaluate((article, heading) => {
    const h2 = [...article.querySelectorAll("h2")].find((h) => h.textContent!.trim() === heading);
    if (!h2) throw new Error(`no section "${heading}"`);
    const text = [];
    for (let el = h2.nextElementSibling; el && el.tagName !== "H2"; el = el.nextElementSibling)
      text.push(el.textContent);
    return text.join(" ").replace(/\s+/g, " ").trim();
  }, heading);

test.describe("Block chords course introduction", () => {
  test("is published, open to anyone, under its own heading", async ({ page }) => {
    const response = await page.goto(INTRO);
    expect(response?.status()).toBe(200);
    expect(new URL(page.url()).pathname).toBe(INTRO);
    await expect(page).toHaveTitle(`${TITLE} - Piano Block Chords - Jazz Jam Studio`);
    await expect(page.locator("article h1")).toHaveText(TITLE);
    await expect(page.locator(".course-eyebrow")).toHaveText("Piano Block Chords · Introduction");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      `https://jazzjam.app${INTRO}`,
    );
  });

  for (const [name, path] of [
    ["the landing page", BASE],
    ["the introduction", INTRO],
    ["a lesson", LESSON_1],
  ]) {
    test(`comes first in the course outline, before Part 1, on ${name}`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(path);
      const first = page.locator("nav.course-index ol.course-parts > li").first();
      const link = first.locator("a");
      await expect(link).toHaveText(TITLE);
      await expect(link).toHaveAttribute("href", INTRO);
      await expect(link).toBeVisible();
      // Not a lesson: nothing to mark as completed.
      await expect(first.locator("button")).toHaveCount(0);
      const second = page.locator("nav.course-index ol.course-parts > li").nth(1);
      await expect(second.locator(".course-part-number")).toHaveText("Part 1");
      expect((await link.boundingBox())!.y).toBeLessThan((await second.boundingBox())!.y);
    });
  }

  test("is marked as the current page in the outline, with Part 1 open after it", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(INTRO);
    const index = page.locator("nav.course-index");
    await expect(index.locator('[aria-current="page"]')).toHaveCount(1);
    await expect(index.locator('[aria-current="page"]')).toHaveText(TITLE);
    await expect(index.locator(".course-part > details[open] .course-part-number")).toHaveText(["Part 1"]);
    await page.goto(LESSON_1);
    await expect(index.locator('[aria-current="page"]')).toHaveText("Building block chords");
  });

  test("steps on to lesson 1, and lesson 1 steps back to it", async ({ page }) => {
    await page.goto(INTRO);
    const nav = page.locator("nav.lesson-nav");
    await expect(nav.locator('a[rel="prev"]')).toHaveCount(0);
    const next = nav.locator('a[rel="next"]');
    await expect(next.locator(".lesson-nav-step")).toHaveText("Lesson 1 →");
    await expect(next.locator(".lesson-nav-title")).toHaveText("Building block chords");
    await next.click();
    await expect(page).toHaveURL(new RegExp(`${LESSON_1}$`));
    const prev = nav.locator('a[rel="prev"]');
    await expect(prev.locator(".lesson-nav-step")).toHaveText("← Introduction");
    await expect(prev.locator(".lesson-nav-title")).toHaveText(TITLE);
    await prev.click();
    await expect(page).toHaveURL(new RegExp(`${INTRO}$`));
  });

  test("states that exercises are played with swing feel unless otherwise stated", async ({ page }) => {
    await page.goto(INTRO);
    expect(await section(page, "Swing feel")).toContain(
      "Unless otherwise stated, all exercises are played with swing feel.",
    );
  });

  test("explains the score and keyboard, exercises, drills and notes", async ({ page }) => {
    await page.goto(INTRO);
    expect(await section(page, "The interactive score and keyboard")).toMatch(/play.*orange.*blue/i);
    expect(await section(page, "Exercises")).toMatch(/ends with an exercise.*open/i);
    expect(await section(page, "Drills")).toMatch(/all twelve keys.*tempo.*repeats.*Play/i);
    expect(await section(page, "Notes")).toMatch(/blue boxes/i);
    // A real note, as the lessons show them.
    await expect(page.locator("article > aside.note")).toHaveCount(1);
  });

  // What the page says about the Drills box, held against the box itself.
  test("describes the drills by the names and place they have in lesson 1", async ({ page }) => {
    await page.goto(INTRO);
    const drills = await section(page, "Drills");
    expect(drills).toContain("Exercise 1");
    expect(drills).toContain("“Building block chords”");
    await page.goto(LESSON_1);
    await expect(page.locator(".exercise-label")).toHaveText("Exercise 1");
    const box = page.locator(".exercise ~ section.drills");
    await expect(box).toHaveCount(1);
    await expect(box.locator(".drills-keys button")).toHaveCount(12);
    for (const name of ["Play", "Piano", "Backing"]) {
      expect(drills).toContain(name);
      await expect(box.getByRole("button", { name, exact: true })).toHaveCount(1);
    }
    for (const status of ["Done", "In progress", "Attempted"]) {
      expect(drills).toContain(status);
      await expect(box.locator(".drills-legend li", { hasText: status })).toHaveCount(1);
    }
  });

  test("has a score and keyboard to try, which play and light what is sounding", async ({ page }) => {
    await page.goto(INTRO);
    const fig = page.locator("article > figure");
    await expect(fig).toHaveCount(1);
    await expect(fig.locator(".score svg path.Note").first()).toBeVisible();
    await expect(fig.locator(".keyboard svg rect").first()).toBeVisible();
    await expect(fig.locator("figcaption")).not.toBeEmpty();
    const note = fig.locator(".score path.Note.sounding");
    const key = fig.locator(".keyboard rect.sounding");
    await expect(note).toHaveCount(0);
    await fig.locator("audio").evaluate((a: HTMLAudioElement) => a.play());
    await expect(note.first()).toBeAttached();
    await expect(key.first()).toBeAttached();
    // The colours the page's text names: orange notes, blue keys.
    expect(await note.first().evaluate((el) => getComputedStyle(el).fill)).toBe("rgb(232, 89, 12)");
    expect(await key.first().evaluate((el) => getComputedStyle(el).fill)).toBe("rgb(160, 198, 232)");
    // It moves on with the music, then clears.
    const lit = () =>
      fig.evaluate((el) =>
        [...el.querySelectorAll(".keyboard rect")]
          .flatMap((r, i) => (r.classList.contains("sounding") ? [i] : []))
          .join(),
      );
    const before = await lit();
    await expect.poll(async () => ((await lit()) || before) !== before).toBe(true);
    await fig.locator("audio").evaluate((a: HTMLAudioElement) => a.pause());
    await expect(note).toHaveCount(0);
    await expect(key).toHaveCount(0);
  });

  test("leaves the course's example and exercise numbers to the lessons", async ({ page }) => {
    await page.goto(INTRO);
    await expect(page.locator("article figure .score svg")).toBeVisible();
    await expect(page.locator(".example-title")).toHaveCount(0);
    await expect(page.locator("details.exercise, section.drills")).toHaveCount(0);
    await page.goto(LESSON_1);
    await expect(page.locator(".example-title").first()).toHaveText("Example 1");
  });

  // Recorded like a lesson, so the Listen button it describes is on the page itself.
  test("reads along, every block with its own recording", async ({ page, request }) => {
    const base = "/assets/courses/block-chords/narration/how-to-use-this-course/";
    await page.goto(INTRO);
    const texts = await page.locator("article > :is(h1, h2, h3, p, aside)").evaluateAll((els) =>
      els.map((el) => el.textContent!.trim().split(/\s+/).join(" ")),
    );
    await expect(page.getByRole("button", { name: "Listen" })).toBeVisible();
    const manifest: { hash: string }[] = await (await request.get(`${base}narration.json`)).json();
    expect(manifest.map((b) => b.hash)).toEqual(
      texts.map((t) => createHash("sha1").update(t).digest("hex").slice(0, 12)),
    );
    for (const i of texts.keys()) expect((await request.get(`${base}${i}.mp3`)).status()).toBe(200);
  });

  // The course's wording rules: "melody", and direction only as "ascending" and "descending".
  test("keeps to the course's wording", async ({ page }) => {
    await page.goto(INTRO);
    const text = await page.locator("article").innerText();
    const alt = (await page.locator("article .score svg").getAttribute("aria-label")) ?? "";
    expect(`${text} ${alt}`.match(/\b(?:tunes?|up|down|upwards?|downwards?)\b/gi) ?? []).toEqual([]);
  });

  test("fits a phone without sideways scrolling", async ({ page }) => {
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(INTRO);
      await expect(page.locator("article .keyboard svg")).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(overflow, `at ${width}px`).toBe(false);
      const fig = (await page.locator("article > figure").boundingBox())!;
      expect(fig.x + fig.width).toBeLessThanOrEqual(width);
    }
  });
});
