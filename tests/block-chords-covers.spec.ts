import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

// Chapter covers (amypellegrini/jazzjamweb#151): each written Part of the course opens on a cover
// of its own, a page showing the Part's number, title and a short summary and none of the lesson
// content, which starts only once the student presses Start. The cover is a stop on the course
// index's line, at the head of its Part's track.
const BASE = "/courses/block-chords/";
const course = JSON.parse(
  readFileSync("src/courses/block-chords/block-chords.11tydata.json", "utf8"),
) as {
  lessons: { url: string; title: string; part: number }[];
  parts: { number: number; title: string; comingSoon?: boolean }[];
};

// The summaries, as the owner reads them on the covers. A Part published without one fails here.
const summaries: Record<number, string> = {
  1: "We’ll build the C6 block chord in every position and harmonise the sixth-diminished scale with it. Then we’ll learn four ways to harmonise the passing tones: as diminished chords, as diatonic chords, as chromatic approaches, and with the chords of a 2 5 1.",
  2: "We’ll move on to the minor 7th chord, the 2 of a 2 5 1. We’ll build the Dm7 block chord in every position, practise it on the D Dorian group of 7, and harmonise its passing tones with the diminished, diatonic and chromatic techniques.",
  3: "We’ll complete the 2 5 1 with the dominant 7th chord, the 5. We’ll build the G7 block chord in every position, practise it on the G Mixolydian group of 7, and harmonise its passing tones with the diminished, diatonic and chromatic techniques.",
  4: "We’ll put Dm7, G7 and C6 together and play a whole 2 5 1 progression in block chords. We’ll connect the scale of each chord, ascending, starting with the chord tones alone and then adding the diminished, diatonic and chromatic passing tones.",
};

const coverOf = (number: number) => `${BASE}part-${number}/`;
const written = course.parts.filter((p) => !p.comingSoon);
const comingSoon = course.parts.filter((p) => p.comingSoon);
const lessonsOf = (number: number) => course.lessons.filter((l) => l.part === number);
// A text as the page shows it: "2 5 1" is held together with non-breaking spaces.
const shown = (text: string) => text.replaceAll("2 5 1", "2\u00a05\u00a01");

test.describe("Block chords course chapter covers", () => {
  test("gives every written part a summary", () => {
    expect(written.map((p) => p.number)).toEqual(Object.keys(summaries).map(Number));
  });

  for (const part of written) {
    const first = lessonsOf(part.number)[0];

    test.describe(`Part ${part.number}`, () => {
      test("opens on its cover: number, title and summary, and none of the lesson content", async ({
        page,
      }) => {
        const response = await page.goto(coverOf(part.number));
        expect(response?.status()).toBe(200);
        await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
          "href",
          `https://jazzjam.app${coverOf(part.number)}`,
        );
        await expect(page).toHaveTitle(
          `Part ${part.number}: ${part.title} - Piano Block Chords - Jazz Jam Studio`,
        );
        const cover = page.locator("main.part-cover");
        await expect(cover.locator(".part-cover-number")).toHaveText(`Part ${part.number}`);
        await expect(cover.locator("h1")).toHaveText(shown(part.title));
        await expect(cover.locator(".part-cover-summary")).toHaveText(shown(summaries[part.number]));
        // Nothing of the lessons: no lesson text, example, exercise or narration.
        await expect(page.locator("article")).toHaveCount(0);
        await expect(page.locator("figure")).toHaveCount(0);
        await expect(page.locator(".exercise")).toHaveCount(0);
        await expect(page.locator("audio")).toHaveCount(0);
        await expect(page.locator("#listen")).toHaveCount(0);
        await expect(cover).not.toContainText(first.title);
      });

      test("shows the lesson content once Start is pressed", async ({ page }) => {
        await page.goto(coverOf(part.number));
        const start = page.locator("main.part-cover").getByRole("link", { name: "Start", exact: true });
        await expect(start).toBeVisible();
        await expect(start).toHaveAttribute("href", first.url);
        await start.click();
        await expect(page).toHaveURL(new RegExp(`${first.url}$`));
        await expect(page.locator("article h1")).toHaveText(first.title);
        await expect(page.locator(".course-eyebrow")).toContainText(`Part ${part.number}`);
      });

      test("is a stop on the index's line, at the head of the part's track", async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto(coverOf(part.number));
        const item = page.locator("nav.course-index .course-part").nth(part.number - 1);
        // The part the cover belongs to is the open one, and the cover names it as the index does.
        await expect(item.locator("details")).toHaveAttribute("open", "");
        const cover = page.locator("main.part-cover");
        await expect(cover.locator(".part-cover-number")).toHaveText(
          (await item.locator(".course-part-number").textContent())!.trim(),
        );
        await expect(cover.locator("h1")).toHaveText(
          (await item.locator(".course-part-title").textContent())!.trim(),
        );
        // Its stop comes first on the track, before the part's lessons, and is where you are.
        const stop = item.locator(".course-track > li").first();
        await expect(stop).toHaveClass(/track-cover/);
        await expect(stop.locator("a")).toHaveText("Overview");
        await expect(stop.locator("a")).toHaveAttribute("href", coverOf(part.number));
        await expect(stop.locator("a")).toHaveAttribute("aria-current", "page");
        await expect(page.locator("nav.course-index .is-current")).toHaveCount(1);
        await expect(stop).toHaveClass(/is-current/);
        await expect(cover.locator(".course-eyebrow")).toContainText("Overview");
        const dot = await stop.evaluate((el) => getComputedStyle(el, "::before").content);
        expect(dot).not.toBe("none");
        // A cover is not a lesson: nothing to mark completed, and the lessons' stops are unchanged.
        await expect(stop.locator("button")).toHaveCount(0);
        await expect(item.locator(".track-stop")).toHaveCount(lessonsOf(part.number).length);
        await expect(item.locator(".track-station a")).toHaveText(
          lessonsOf(part.number).map((l) => l.title),
        );
      });

      test("opens from the index of any other page", async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto(BASE);
        const item = page.locator("nav.course-index .course-part").nth(part.number - 1);
        if ((await item.locator("details").getAttribute("open")) === null)
          await item.locator("summary").click();
        const stop = item.locator(".track-cover");
        await expect(stop).not.toHaveClass(/is-current/);
        await stop.locator("a").click();
        await expect(page).toHaveURL(new RegExp(`${coverOf(part.number)}$`));
        await expect(page.locator("main.part-cover h1")).toHaveText(shown(part.title));
      });

      test("comes between the lessons before it and its own", async ({ page }) => {
        // Stepping back from the part's first lesson returns to its cover.
        await page.goto(first.url);
        const prev = page.locator('nav.lesson-nav a[rel="prev"]');
        await expect(prev).toHaveAttribute("href", coverOf(part.number));
        await expect(prev.locator(".lesson-nav-step")).toHaveText(`← Part ${part.number}`);
        await expect(prev.locator(".lesson-nav-title")).toHaveText(shown(part.title));
        // Stepping on from the last lesson of the part before opens this part on its cover.
        const before = lessonsOf(part.number - 1).at(-1);
        if (!before) return;
        await page.goto(before.url);
        const next = page.locator('nav.lesson-nav a[rel="next"]');
        await expect(next).toHaveAttribute("href", coverOf(part.number));
        await expect(next.locator(".lesson-nav-step")).toHaveText(`Part ${part.number} →`);
        await expect(next.locator(".lesson-nav-title")).toHaveText(shown(part.title));
        await next.click();
        await expect(page.locator("main.part-cover .part-cover-number")).toHaveText(
          `Part ${part.number}`,
        );
        await expect(page.locator("article")).toHaveCount(0);
      });

      test("fits a phone without sideways scrolling", async ({ page }) => {
        for (const width of [320, 375]) {
          await page.setViewportSize({ width, height: 812 });
          await page.goto(coverOf(part.number));
          const overflows = await page.evaluate(
            () => document.documentElement.scrollWidth > window.innerWidth,
          );
          expect(overflows, `at ${width}px`).toBe(false);
        }
        await expect(page.locator("main.part-cover").getByRole("link", { name: "Start", exact: true })).toBeVisible();
      });
    });
  }

  test("starts the course on Part 1's cover", async ({ page }) => {
    await page.goto(BASE);
    const start = page.getByRole("link", { name: "Start the course" });
    await expect(start).toHaveAttribute("href", coverOf(1));
    await start.click();
    await expect(page.locator("main.part-cover .part-cover-number")).toHaveText("Part 1");
  });

  // A part still to come has no lessons to start, so it has no cover either.
  for (const part of comingSoon) {
    test(`gives Part ${part.number}, still to come, no cover`, async ({ page, request }) => {
      expect((await request.get(coverOf(part.number))).status()).toBe(404);
      await page.goto(BASE);
      const item = page.locator("nav.course-index .course-part").nth(part.number - 1);
      await expect(item.locator(".track-cover")).toHaveCount(0);
      await expect(item.locator("a")).toHaveCount(0);
    });
  }
});
