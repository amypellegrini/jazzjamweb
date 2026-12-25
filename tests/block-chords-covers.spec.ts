import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

// Chapter covers (amypellegrini/jazzjamweb#151): each written Part of the course opens on a cover
// of its own, a page showing the Part's number, title and a short summary and none of the lesson
// content, which starts only once the student presses Start. The Part's own heading on the course
// index's line is the cover's station: no separate stop.
const BASE = "/courses/block-chords/";
const course = JSON.parse(
  readFileSync("src/courses/block-chords/block-chords.11tydata.json", "utf8"),
) as {
  lessons: { url: string; title: string; part: number }[];
  parts: { number: number; title: string; comingSoon?: boolean }[];
};

// The summaries, as the owner reads them on the covers. A Part published without one fails here.
const summaries: Record<number, string> = {
  1: "We’ll learn four different block chord harmonisation techniques (diminished, diatonic, chromatic and 2 5 1) to play over a major sixth chord, using Barry Harris sixth-diminished scale (also known as Bebop scale).",
  2: "We’ll apply three of the block chord harmonisation techniques (diminished, diatonic and chromatic) over a minor seventh chord in the context of a 2 5 1 progression, using a scale practice pattern called group of 7.",
  3: "We’ll apply three of the block chord harmonisation techniques (diminished, diatonic and chromatic) over a dominant chord in the context of a 2 5 1 progression, using a group of 7.",
  4: "We’ll put Dm7, G7 and C6 together and play a whole 2 5 1 progression in block chords with ascending scales. We’ll connect the scale of each chord applying the diminished, diatonic and chromatic techniques.",
  5: "Now that we know how to play block chords over a 2 5 1 progression with ascending scales, we’ll cover every other scenario not covered in Part 4 (ascending and descending scale variants).",
};

// The outline's parts, without the Intro container before them (tests/block-chords-intro.spec.ts).
const PART = ".course-part:not(.course-intro)";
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

      test("is the part's own station on the index's line, with no separate stop", async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto(coverOf(part.number));
        const item = page.locator(`nav.course-index ${PART}`).nth(part.number - 1);
        // The part the cover belongs to is the open one, and the cover names it as the index does.
        await expect(item.locator("details")).toHaveAttribute("open", "");
        const cover = page.locator("main.part-cover");
        await expect(cover.locator(".part-cover-number")).toHaveText(
          (await item.locator(".course-part-number").textContent())!.trim(),
        );
        await expect(cover.locator("h1")).toHaveText(
          (await item.locator(".course-part-title").textContent())!.trim(),
        );
        // No "Overview" stop: the track holds the part's lessons and nothing else.
        await expect(item.locator(".track-cover")).toHaveCount(0);
        await expect(item.locator(".course-track > li")).toHaveCount(lessonsOf(part.number).length);
        await expect(item.locator(".course-track")).not.toContainText("Overview");
        // The part's heading is the cover's station: it links to the cover and is where you are.
        const station = item.locator(".course-part-head");
        const link = station.locator("a.course-part-link");
        await expect(link).toHaveAttribute("href", coverOf(part.number));
        await expect(link).toHaveAttribute("aria-current", "page");
        await expect(link.locator(".course-part-number")).toHaveText(`Part ${part.number}`);
        await expect(link.locator(".course-part-title")).toHaveText(shown(part.title));
        await expect(station).toHaveClass(/is-current/);
        await expect(page.locator("nav.course-index .is-current")).toHaveCount(1);
        await expect(page.locator('nav.course-index [aria-current="page"]')).toHaveCount(1);
        const halo = await item
          .locator(".course-part-title")
          .evaluate((el) => getComputedStyle(el, "::before").boxShadow);
        expect(halo).not.toBe("none");
        await expect(cover.locator(".course-eyebrow")).toContainText("Overview");
        // A cover is not a lesson: the lessons' stops are unchanged and nothing else is a toggle.
        await expect(item.locator(".track-stop")).toHaveCount(lessonsOf(part.number).length);
        await expect(item.locator(".track-station a")).toHaveText(
          lessonsOf(part.number).map((l) => l.title),
        );
      });

      test("still folds from its own control, apart from the link to the cover", async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto(coverOf(part.number));
        const item = page.locator(`nav.course-index ${PART}`).nth(part.number - 1);
        const details = item.locator("details");
        const fold = details.locator("summary");
        // The fold control is not the link and does not hold it, and it is named for the part.
        await expect(fold.locator("a")).toHaveCount(0);
        await expect(fold).toHaveAccessibleName(`Part ${part.number} lessons`);
        await fold.click();
        await expect(details).not.toHaveAttribute("open");
        await expect(page).toHaveURL(new RegExp(`${coverOf(part.number)}$`));
        // Folded, the part's station and its link to the cover stay on the line.
        await expect(item.locator("a.course-part-link")).toBeVisible();
        await expect(item.locator(".track-station a").first()).toBeHidden();
        // From the keyboard too: the link and the fold control are separate stops.
        await item.locator("a.course-part-link").focus();
        await page.keyboard.press("Tab");
        await expect(fold).toBeFocused();
        await page.keyboard.press("Enter");
        await expect(details).toHaveAttribute("open", "");
      });

      test("opens from the index of any other page", async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto(BASE);
        const item = page.locator(`nav.course-index ${PART}`).nth(part.number - 1);
        // Folded or not, the part's heading leads to its cover.
        const station = item.locator(".course-part-head");
        await expect(station).not.toHaveClass(/is-current/);
        await expect(station.locator("a")).not.toHaveAttribute("aria-current", "page");
        await station.locator("a.course-part-link").click();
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

  // A part's title in the steps between parts is never cut inside a word ("Consolidatin-g"): on
  // a narrow phone the two steps stack instead, each as wide as its longest word. Wider type
  // stands in for the wider system fonts of Linux and Android.
  for (const spacing of ["normal", "0.08em"]) {
    test(`keeps every word of a part's title whole in the steps of a 320px phone (letter-spacing ${spacing})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 320, height: 844 });
      const edges = written.flatMap((p) => [lessonsOf(p.number)[0], lessonsOf(p.number).at(-1)!]);
      for (const lesson of edges) {
        await page.goto(lesson.url);
        await page.addStyleTag({
          content: `.lesson-nav * { letter-spacing: ${spacing} !important }`,
        });
        const report = await page.evaluate(() => {
          const cut: string[] = [];
          for (const title of document.querySelectorAll("nav.lesson-nav a .lesson-nav-title")) {
            const node = title.firstChild!;
            const text = node.textContent ?? "";
            // A hyphen is a fair place to turn the line ("sixth-diminished"); inside a word is not.
            for (const word of text.matchAll(/[^\s\u00a0-]+-?/g)) {
              const range = document.createRange();
              range.setStart(node, word.index!);
              range.setEnd(node, word.index! + word[0].length);
              if (range.getClientRects().length > 1) cut.push(word[0]);
            }
          }
          const links = [...document.querySelectorAll("nav.lesson-nav a")].map((a) => {
            const box = a.getBoundingClientRect();
            return { left: box.left, right: box.right };
          });
          return {
            cut,
            links,
            overflows: document.documentElement.scrollWidth > window.innerWidth,
          };
        });
        expect(report.cut, lesson.url).toEqual([]);
        expect(report.overflows, lesson.url).toBe(false);
        for (const link of report.links) {
          expect(link.left, lesson.url).toBeGreaterThanOrEqual(0);
          expect(link.right, lesson.url).toBeLessThanOrEqual(320);
        }
      }
    });
  }

  // The course starts at its introduction (amypellegrini/jazzjamweb#178), which has no cover of its
  // own: covers are for the parts.
  test("opens Part 1's cover after the introduction", async ({ page }) => {
    await page.goto(BASE);
    await page.getByRole("link", { name: "Start the course" }).click();
    const next = page.locator('nav.lesson-nav a[rel="next"]');
    await expect(next).toHaveAttribute("href", coverOf(1));
    await next.click();
    await expect(page.locator("main.part-cover .part-cover-number")).toHaveText("Part 1");
  });

  // Part 5 is the last part of the course (amypellegrini/jazzjamweb#105): every part is written,
  // each with its cover, and no cover follows the last one.
  test("gives all five parts a cover, and none after the last", async ({ page, request }) => {
    expect(written.map((p) => p.number)).toEqual([1, 2, 3, 4, 5]);
    expect(comingSoon).toEqual([]);
    expect((await request.get(coverOf(6))).status()).toBe(404);
    await page.goto(BASE);
    const index = page.locator("nav.course-index");
    await expect(index.locator("a.course-part-link")).toHaveCount(5);
    await expect(index.locator(`a[href="${coverOf(6)}"]`)).toHaveCount(0);
  });

  // The last lesson of the course steps on to nothing: no cover, and no part announced after it.
  test("ends the course on the last lesson of the last part", async ({ page }) => {
    const last = course.lessons.at(-1)!;
    expect(last.part).toBe(written.at(-1)!.number);
    await page.goto(last.url);
    const nav = page.locator("nav.lesson-nav");
    await expect(nav.locator('a[rel="next"]')).toHaveCount(0);
    await expect(nav.locator(".lesson-nav-upcoming")).toHaveCount(0);
    await expect(nav.locator('a[rel="prev"]')).toHaveAttribute("href", course.lessons.at(-2)!.url);
  });

  // A part still to come has no lessons to start, so it has no cover either.
  for (const part of comingSoon) {
    test(`gives Part ${part.number}, still to come, no cover`, async ({ page, request }) => {
      expect((await request.get(coverOf(part.number))).status()).toBe(404);
      await page.goto(BASE);
      const item = page.locator(`nav.course-index ${PART}`).nth(part.number - 1);
      await expect(item.locator(".track-cover")).toHaveCount(0);
      await expect(item.locator(".course-part-link")).toHaveCount(0);
      await expect(item.locator("a")).toHaveCount(0);
    });
  }
});
