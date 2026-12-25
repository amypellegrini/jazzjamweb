import { test, expect } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const BASE = "/courses/block-chords/";

// Part 1 is the block chords article cut into lessons, each ending on its exercise, behind a
// landing page at BASE; Part 2 carries on from it with the minor 7th chord, Part 3 with the
// dominant 7th, Part 4 puts the three chords together as a 2 5 1, ascending, and Part 5
// consolidates it: the same runs descending, plus the 2 5 1 passing tones. firstExample pins the
// course-wide example numbering, which the lessons continue.
const lessons = [
  {
    path: `${BASE}building-block-chords/`,
    h1: "Building block chords",
    part: 1,
    firstExample: 1,
  },
  {
    path: `${BASE}sixth-diminished-scale/`,
    h1: "Harmonising the sixth-diminished scale",
    part: 1,
    firstExample: 3,
  },
  {
    path: `${BASE}diminished-passing-tones/`,
    h1: "Diminished passing tones",
    part: 1,
    firstExample: 5,
  },
  {
    path: `${BASE}diatonic-passing-tones/`,
    h1: "Diatonic passing tones",
    part: 1,
    firstExample: 9,
  },
  {
    path: `${BASE}chromatic-passing-tones/`,
    h1: "Chromatic passing tones",
    part: 1,
    firstExample: 13,
  },
  {
    path: `${BASE}two-five-one-passing-tones/`,
    h1: "2 5 1 passing tones",
    part: 1,
    firstExample: 17,
  },
  {
    path: `${BASE}minor-seventh-block-chords/`,
    h1: "Building the minor 7th block chords",
    part: 2,
    // Introduces the goal, shows the Dm7 block chord, then its exercise.
    firstExample: 22,
    examples: 1,
  },
  {
    path: `${BASE}minor-seventh-group-of-7/`,
    h1: "The minor 7th group of 7",
    part: 2,
    firstExample: 23,
    examples: 3,
  },
  {
    path: `${BASE}minor-seventh-diminished-passing-tones/`,
    h1: "Diminished passing tones for the minor 7th",
    part: 2,
    firstExample: 26,
    examples: 4,
  },
  {
    path: `${BASE}minor-seventh-diatonic-passing-tones/`,
    h1: "Diatonic passing tones for the minor 7th",
    part: 2,
    firstExample: 30,
    examples: 5,
  },
  {
    path: `${BASE}minor-seventh-chromatic-passing-tones/`,
    h1: "Chromatic passing tones for the minor 7th",
    part: 2,
    firstExample: 35,
    examples: 6,
  },
  {
    path: `${BASE}dominant-seventh-block-chords/`,
    h1: "Building the dominant block chords",
    part: 3,
    // Like Part 2's opening lesson: the goal, the G7 block chord, then its exercise.
    firstExample: 41,
    examples: 1,
  },
  {
    path: `${BASE}dominant-seventh-group-of-7/`,
    h1: "The dominant group of 7",
    part: 3,
    firstExample: 42,
    examples: 3,
  },
  {
    path: `${BASE}dominant-seventh-diminished-passing-tones/`,
    h1: "Diminished passing tones for the dominant",
    part: 3,
    firstExample: 45,
    examples: 4,
  },
  {
    path: `${BASE}dominant-seventh-diatonic-passing-tones/`,
    h1: "Diatonic passing tones for the dominant",
    part: 3,
    firstExample: 49,
    examples: 5,
  },
  {
    path: `${BASE}dominant-seventh-chromatic-passing-tones/`,
    h1: "Chromatic passing tones for the dominant",
    part: 3,
    firstExample: 54,
    examples: 6,
  },
  {
    path: `${BASE}two-five-one-block-chords/`,
    h1: "Building the 2 5 1 block chords",
    part: 4,
    // The chord tones exercise shown first as an example (owner, 18-12-2026), then the exercise.
    firstExample: 60,
    examples: 1,
  },
  {
    path: `${BASE}two-five-one-scales/`,
    h1: "The 2 5 1 scales",
    part: 4,
    firstExample: 61,
    examples: 2,
  },
  {
    path: `${BASE}two-five-one-diminished-passing-tones/`,
    h1: "Diminished passing tones on a 2 5 1",
    part: 4,
    firstExample: 63,
    examples: 1,
  },
  {
    path: `${BASE}two-five-one-diatonic-passing-tones/`,
    h1: "Diatonic passing tones on a 2 5 1",
    part: 4,
    firstExample: 64,
    examples: 1,
  },
  {
    path: `${BASE}two-five-one-chromatic-passing-tones/`,
    h1: "Chromatic passing tones on a 2 5 1",
    part: 4,
    firstExample: 65,
    examples: 1,
  },
  {
    path: `${BASE}two-five-one-block-chords-descending/`,
    h1: "The 2 5 1 block chords (descending)",
    part: 5,
    // As in Part 4, the first two lessons show their exercise score first as an example.
    firstExample: 66,
    examples: 1,
  },
  {
    path: `${BASE}two-five-one-scales-descending/`,
    h1: "The 2 5 1 scales (descending)",
    part: 5,
    firstExample: 67,
    examples: 2,
  },
  {
    path: `${BASE}two-five-one-diminished-passing-tones-descending/`,
    h1: "Diminished passing tones on a 2 5 1 (descending)",
    part: 5,
    firstExample: 69,
    examples: 1,
  },
  {
    path: `${BASE}two-five-one-diatonic-passing-tones-descending/`,
    h1: "Diatonic passing tones on a 2 5 1 (descending)",
    part: 5,
    firstExample: 70,
    examples: 1,
  },
  {
    path: `${BASE}two-five-one-chromatic-passing-tones-descending/`,
    h1: "Chromatic passing tones on a 2 5 1 (descending)",
    part: 5,
    firstExample: 71,
    examples: 1,
  },
  {
    path: `${BASE}two-five-one-passing-tones-on-the-one-chord/`,
    h1: "2 5 1 passing tones on the 1 chord",
    part: 5,
    firstExample: 72,
    examples: 1,
  },
  {
    path: `${BASE}two-five-one-passing-tones-on-the-one-chord-descending/`,
    h1: "2 5 1 passing tones on the 1 chord (descending)",
    part: 5,
    firstExample: 73,
    examples: 1,
  },
];
// The introduction opens the outline and leads to Part 1 without being a lesson itself
// (tests/block-chords-intro.spec.ts).
const intro = { path: `${BASE}how-to-use-this-course/`, h1: "How to use this course" };
// Each written part opens on a cover of its own before its first lesson (tests/block-chords-covers.spec.ts).
const coverOf = (part: number) => `${BASE}part-${part}/`;
const covers = [...new Set(lessons.map((l) => l.part))].map(coverOf);
const lastOfPart1 = lessons.findLastIndex((l) => l.part === 1);

const lastOfPart2 = lessons.findLastIndex((l) => l.part === 2);

const lastOfPart3 = lessons.findLastIndex((l) => l.part === 3);

const lastOfPart4 = lessons.findLastIndex((l) => l.part === 4);

// The course's parts, in order: the five parts of the lessons above. Part 5 is the last part of
// the course (amypellegrini/jazzjamweb#105), so no part is announced as coming soon any more. A
// part without lessons would be, and would link nowhere until they are written.
// Lessons planned for parts still to come: listed on the line by title, unlinked, with no
// completion toggle, until they are written. No part still to come has its lessons planned yet.
const planned: Record<string, string[]> = {};
// The outline's parts, without the Intro container before them (tests/block-chords-intro.spec.ts).
const PART = ".course-part:not(.course-intro)";
const parts = [
  {
    number: "Part 1",
    title: "Harmonisation techniques",
    lessons: lessons.filter((l) => l.part === 1),
  },
  {
    number: "Part 2",
    title: "Harmonising a minor 7th chord",
    lessons: lessons.filter((l) => l.part === 2),
  },
  {
    number: "Part 3",
    title: "Harmonising a dominant 7th chord",
    lessons: lessons.filter((l) => l.part === 3),
  },
  {
    number: "Part 4",
    title: "Harmonising a 2 5 1 progression",
    lessons: lessons.filter((l) => l.part === 4),
  },
  {
    number: "Part 5",
    title: "Consolidating the 2 5 1",
    lessons: lessons.filter((l) => l.part === 5),
  },
];

async function expectSyllabus(contents: import("@playwright/test").Locator) {
  const items = contents.locator(PART);
  // "Part N" is a small label of its own above the part's title, not run into it.
  await expect(items.locator(".course-part-number")).toHaveText(parts.map((p) => p.number));
  await expect(items.locator(".course-part-title")).toHaveText(parts.map((p) => p.title));
  const [label, title] = await Promise.all(
    [".course-part-number", ".course-part-title"].map((sel) =>
      items.first().locator(sel).evaluate((el) => ({
        size: parseFloat(getComputedStyle(el).fontSize),
        bottom: el.getBoundingClientRect().bottom,
        top: el.getBoundingClientRect().top,
      })),
    ),
  );
  expect(label.size).toBeLessThan(title.size);
  expect(label.bottom).toBeLessThanOrEqual(title.top);
  for (const [i, part] of parts.entries()) {
    const item = items.nth(i);
    if (part.lessons.length) {
      // The part's heading leads to its cover; its track holds only its lessons.
      await expect(item.locator("a.course-part-link")).toHaveAttribute("href", coverOf(i + 1));
      await expect(item.locator(".track-cover")).toHaveCount(0);
      await expect(item.locator(".track-station a")).toHaveText(part.lessons.map((l) => l.h1));
      await expect(item.locator(".coming-soon")).toHaveCount(0);
      await expect(item.locator(".planned-lesson")).toHaveCount(0);
      for (const [j, l] of part.lessons.entries())
        await expect(item.locator(".track-station a").nth(j)).toHaveAttribute("href", l.path);
    } else {
      await expect(item.locator("a")).toHaveCount(0);
      await expect(item.locator("button")).toHaveCount(0);
      await expect(item.locator(".coming-soon")).toHaveText("Coming soon");
      await expect(item.locator(".planned-lesson")).toHaveText(planned[part.number] ?? []);
    }
  }
}

test.describe("Block chords course", () => {
  lessons.forEach((lesson, i) => {
    const n = i + 1;

    test.describe(`lesson ${n}`, () => {
      test("serves the lesson with its own heading and canonical URL", async ({
        page,
      }) => {
        const response = await page.goto(lesson.path);
        expect(response?.status()).toBe(200);
        await expect(page.locator("article h1")).toHaveText(lesson.h1);
        await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
          "href",
          `https://jazzjam.app${lesson.path}`,
        );
        await expect(
          page.locator(
            'script[src="https://plausible.io/js/pa-6gVA4g1_BezmrRwhMYs_B.js"]',
          ),
        ).toHaveCount(1);
      });

      test("names its part and lesson number above the lesson", async ({ page }) => {
        await page.goto(lesson.path);
        await expect(page.locator(".course-eyebrow")).toHaveText(
          `Piano Block Chords · Part ${lesson.part} · Lesson ${n}`,
        );
      });

      test("ends on its exercise", async ({ page }) => {
        await page.goto(lesson.path);
        const article = page.locator("article");
        await expect(article.locator("details.exercise")).toHaveCount(1);
        // Nothing follows the exercise but its own Drills box, after the sign-in
        // alert (tests/drills-box.spec.ts, tests/drills-signin.spec.ts).
        const ending = await article.evaluate((el) =>
          [...el.children].filter((child) => !child.matches("section.drills, .signin-alert")).at(-1)!.className,
        );
        expect(ending).toMatch(/exercise/);
        expect(
          await article.evaluate((el) =>
            el.lastElementChild!.matches(".exercise + .signin-alert + section.drills"),
          ),
        ).toBe(true);
        await expect(article.locator(".exercise-label")).toHaveText(
          `Exercise ${n}`,
        );
      });

      test("keeps the exercise badge on one line on a phone", async ({ page }) => {
        for (const width of [320, 390]) {
          await page.setViewportSize({ width, height: 844 });
          await page.goto(lesson.path);
          const label = page.locator("article details.exercise .exercise-label");
          await expect(label).toHaveText(`Exercise ${n}`);
          // Against the same badge laid out with all the room it wants: one line tall.
          const { height, oneLine, inside } = await label.evaluate((el) => {
            const free = el.cloneNode(true) as HTMLElement;
            free.style.cssText = "position: absolute; visibility: hidden; white-space: nowrap";
            el.parentElement!.append(free);
            const oneLine = free.getBoundingClientRect().height;
            free.remove();
            const box = el.getBoundingClientRect();
            const summary = el.closest("summary")!.getBoundingClientRect();
            return {
              height: box.height,
              oneLine,
              inside: box.left >= summary.left && box.right <= summary.right,
            };
          });
          expect(height, `at ${width}px`).toBeLessThanOrEqual(oneLine + 1);
          // The long title wraps beside it instead, and nothing spills out of the page.
          expect(inside, `at ${width}px`).toBe(true);
          const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth > window.innerWidth,
          );
          expect(overflow, `at ${width}px`).toBe(false);
        }
      });

      // A title's direction is one long word, "(descending)", and system-ui is wider on Linux
      // and Android than on a Mac: wider type stands in for those fonts, so the previous and
      // next links must give way by stacking, never by widening the page.
      test("keeps the previous and next links inside a phone's width in wider type", async ({
        page,
      }) => {
        await page.setViewportSize({ width: 320, height: 844 });
        await page.goto(lesson.path);
        await page.addStyleTag({ content: ".lesson-nav * { letter-spacing: 0.08em !important }" });
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth,
        );
        expect(overflow).toBe(false);
        for (const link of await page.locator("nav.lesson-nav a").all()) {
          const { left, right } = (await link.boundingBox().then((box) => ({
            left: box!.x,
            right: box!.x + box!.width,
          })))!;
          expect(left).toBeGreaterThanOrEqual(0);
          expect(right).toBeLessThanOrEqual(320);
        }
      });

      test("continues the course's example numbering", async ({ page }) => {
        await page.goto(lesson.path);
        await expect(page.locator(".example-title").first()).toHaveText(
          `Example ${lesson.firstExample}`,
        );
      });

      test("links to the previous and next lessons from a bottom navigation bar", async ({
        page,
      }) => {
        await page.goto(lesson.path);
        const nav = page.locator("nav.lesson-nav");
        await expect(nav).toHaveCount(1);
        // The bar sits below the lesson, before the site footer.
        const below = await page.evaluate(() => {
          const article = document.querySelector("article")!;
          const nav = document.querySelector("nav.lesson-nav")!;
          return !!(
            article.compareDocumentPosition(nav) &
            Node.DOCUMENT_POSITION_FOLLOWING
          );
        });
        expect(below).toBe(true);

        // The bottom bar only steps between lessons; the full index is the sidebar's job.
        await expect(nav.locator("ol")).toHaveCount(0);

        const prev = nav.locator('a[rel="prev"]');
        const next = nav.locator('a[rel="next"]');
        // A part's first lesson steps back to the part's cover, and its last lesson on to the
        // next part's cover.
        if (i === 0 || lessons[i - 1].part !== lesson.part)
          await expect(prev).toHaveAttribute("href", coverOf(lesson.part));
        else {
          await expect(prev).toHaveAttribute("href", lessons[i - 1].path);
          // Named exactly as the lesson it leads to is titled.
          await expect(prev.locator(".lesson-nav-title")).toHaveText(lessons[i - 1].h1);
        }
        if (i === lessons.length - 1) {
          // The last lesson of the last part ends the course: no next lesson, and no part
          // announced after it.
          expect(parts[lesson.part]).toBeUndefined();
          await expect(next).toHaveCount(0);
          await expect(nav.locator(".lesson-nav-upcoming")).toHaveCount(0);
          await expect(nav).not.toContainText("Coming soon");
        } else if (lessons[i + 1].part !== lesson.part) {
          await expect(next).toHaveAttribute("href", coverOf(lessons[i + 1].part));
          await expect(nav.locator(".lesson-nav-upcoming")).toHaveCount(0);
        } else {
          await expect(next).toHaveAttribute("href", lessons[i + 1].path);
          await expect(next.locator(".lesson-nav-title")).toHaveText(lessons[i + 1].h1);
          await expect(nav.locator(".lesson-nav-upcoming")).toHaveCount(0);
        }
      });

      test("lists every lesson in a sidebar on the left of the lesson", async ({
        page,
      }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto(lesson.path);
        const index = page.locator("nav.course-index");
        // Each entry reads word for word as its lesson's title.
        await expect(index.locator("ol .track-station a")).toHaveText(lessons.map((l) => l.h1));
        await expect(index.locator('[aria-current="page"]')).toHaveAttribute(
          "href",
          lesson.path,
        );
        await expect(index.locator("ol").first()).toBeVisible();
        // Lessons sit under their part, with the parts still to come announced after them.
        await expectSyllabus(index);

        const box = (await index.locator("ol").first().boundingBox())!;
        const article = (await page.locator("article").boundingBox())!;
        expect(box.x + box.width).toBeLessThanOrEqual(article.x);
        expect(box.y).toBeLessThan(article.y + 200);

        // It stays in view while the lesson scrolls.
        await page.locator("details.exercise").scrollIntoViewIfNeeded();
        const scrolled = (await index.locator("ol").first().boundingBox())!;
        expect(scrolled.y).toBeGreaterThanOrEqual(0);
        expect(scrolled.y).toBeLessThan(900);
        // A sidebar taller than the window scrolls on its own, never past the window's bottom.
        const details = (await index.locator(":scope > details").boundingBox())!;
        expect(details.y + details.height).toBeLessThanOrEqual(900);
      });

      test("gives the sidebar the room beside the lesson without leaving the window", async ({
        page,
      }) => {
        for (const width of [1280, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          await page.goto(lesson.path);
          const box = (await page.locator("nav.course-index ol").first().boundingBox())!;
          const article = (await page.locator("article").boundingBox())!;
          expect(box.x).toBeGreaterThanOrEqual(8);
          expect(box.x + box.width).toBeLessThanOrEqual(article.x);
          // Wide enough that most lesson titles fit on one line.
          expect(box.width).toBeGreaterThanOrEqual(width >= 1440 ? 260 : 220);
        }
      });

      test("folds the lesson index above the lesson on a phone", async ({
        page,
      }) => {
        await page.setViewportSize({ width: 375, height: 812 });
        await page.goto(lesson.path);
        const index = page.locator("nav.course-index");
        await expect(index.locator("ol").first()).toBeHidden();
        await index.locator(":scope > details > summary").click();
        await expect(index.locator("ol").first()).toBeVisible();
        const box = (await index.boundingBox())!;
        const article = (await page.locator("article").boundingBox())!;
        expect(box.y + box.height).toBeLessThanOrEqual(article.y);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth,
        );
        expect(overflow).toBe(false);
      });

      test("reads along only where the recording matches the text", async ({
        page,
        request,
      }) => {
        await page.goto(lesson.path);
        await expect(page.locator("#listen")).toBeVisible();
        const slug = lesson.path.slice(BASE.length, -1);
        const manifest: { hash: string }[] = await (
          await request.get(`/assets/courses/block-chords/narration/${slug}/narration.json`)
        ).json();
        // Each block's text as scripts/narration/narrate.py hashes it (a note's example aside).
        const blocks = await page
          .locator("article > :is(h1, h2, h3, p, aside)")
          .evaluateAll((els) =>
            els.map((el) => {
              const copy = el.cloneNode(true) as HTMLElement;
              copy.querySelectorAll("figure").forEach((f) => f.remove());
              return {
                text: copy.textContent!.trim().split(/\s+/).join(" "),
                wrapped: !!el.querySelector(".w"),
              };
            }),
          );
        expect(manifest.length).toBe(blocks.length);
        blocks.forEach(({ text, wrapped }, b) => {
          const recorded =
            createHash("sha1").update(text).digest("hex").slice(0, 12) === manifest[b].hash;
          // A block narrates (and highlights word by word) only with its own recording.
          expect(wrapped, `block ${b + 1}: ${text.slice(0, 40)}`).toBe(recorded);
        });
      });

      test("plays each example on a keyboard chart beneath its score", async ({
        page,
      }) => {
        await page.goto(lesson.path);
        const figures = page.locator("article figure");
        const count = await figures.count();
        expect(count).toBeGreaterThan(0);
        for (let f = 0; f < count; f++) {
          const fig = figures.nth(f);
          await expect(fig.locator(".keyboard svg rect").first()).toBeAttached();
          // Below the score, above the player.
          const order = await fig.evaluate((el) => {
            const kids = [...el.children];
            const at = (sel: string) =>
              kids.findIndex((k) => k.matches(sel) || !!k.querySelector(sel));
            return [at(".score"), at(".keyboard"), at("audio")];
          });
          expect(order[0]).toBeLessThan(order[1]);
          expect(order[1]).toBeLessThan(order[2]);
        }

        // Playing an example lights the keys of the chord under the cursor, then clears them.
        const fig = figures.first();
        const src = await fig.locator("audio").getAttribute("src");
        const keys = await (
          await page.request.get(src!.replace(/\.mp3$/, ".keys.json"))
        ).json();
        const cursor = await (
          await page.request.get(src!.replace(/\.mp3$/, ".cursor.json"))
        ).json();
        await fig.locator("audio").evaluate((a: HTMLAudioElement) => {
          a.muted = true;
          return a.play();
        });
        const lit = async () =>
          fig.evaluate((el) => {
            const a = el.querySelector("audio") as HTMLAudioElement;
            const rects = [...el.querySelectorAll(".keyboard rect")];
            return {
              t: a.currentTime,
              lit: rects
                .map((r, i) => (r.classList.contains("sounding") ? i : -1))
                .filter((i) => i >= 0),
            };
          });
        await expect.poll(async () => (await lit()).lit.length).toBeGreaterThan(0);
        const { t, lit: on } = await lit();
        const chord = cursor.findIndex(
          (e: { t: number; end: number }) => t >= e.t && t < e.end,
        );
        const near = [chord - 1, chord, chord + 1]
          .filter((i) => i >= 0 && i < keys.chords.length)
          .map((i) => [...keys.chords[i]].sort((a: number, b: number) => a - b));
        expect(near).toContainEqual(on);
        // Only the noteheads light up on the score: no box is drawn over the playing chord.
        await expect(fig.locator(".score path.Note.sounding").first()).toBeAttached();
        await expect(fig.locator(".score .cursor")).toHaveCount(0);
        // Lit keys take the keyboard chart generator's own highlight colour (#a0c6e8).
        const fills = await fig.evaluate((el) =>
          [...el.querySelectorAll(".keyboard rect.sounding")].map(
            (r) => getComputedStyle(r).fill,
          ),
        );
        expect(fills.length).toBeGreaterThan(0);
        for (const fill of fills) expect(fill).toBe("rgb(160, 198, 232)");
        await fig.locator("audio").evaluate((a: HTMLAudioElement) => a.pause());
        await expect.poll(async () => (await lit()).lit.length).toBe(0);
      });

      test("ends with the footer below the lesson", async ({ page }) => {
        await page.goto(lesson.path);
        const gap = await page.evaluate(() => {
          const nav = document.querySelector("nav.lesson-nav")!.getBoundingClientRect();
          const footer = document.querySelector("footer")!.getBoundingClientRect();
          return footer.top - nav.bottom;
        });
        expect(gap).toBeGreaterThanOrEqual(32);
      });

      test("loads every example asset", async ({ page, request }) => {
        await page.goto(lesson.path);
        // The Drills box's own scores are checked in tests/drills-every-lesson.spec.ts.
        const sources = await page
          .locator("img[src], audio[src]")
          .evaluateAll((els) => els.filter((el) => !el.closest(".drills")).map((el) => el.getAttribute("src")!));
        expect(sources.length).toBeGreaterThan(0);
        for (const src of sources) {
          const res = await request.get(src);
          expect(res.status(), src).toBe(200);
        }
      });
    });
  });
});

// Part 2, "Harmonising a minor 7th chord": five lessons that carry straight on from Part 1.
// Its example numbering and playback checks run over Part 3's lessons as well.
test.describe("Block chords course Part 2", () => {
  const part2 = lessons.filter((l) => l.part === 2);
  const part3 = lessons.filter((l) => l.part === 3);

  test("is five published lessons, reachable from the outline", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(BASE);
    const item = page.locator(`nav.course-index ${PART}`).nth(1);
    await expect(item.locator(".course-part-title")).toHaveText("Harmonising a minor 7th chord");
    await expect(item.locator(".coming-soon")).toHaveCount(0);
    await expect(item.locator(".track-station a")).toHaveText([
      "Building the minor 7th block chords",
      "The minor 7th group of 7",
      "Diminished passing tones for the minor 7th",
      "Diatonic passing tones for the minor 7th",
      "Chromatic passing tones for the minor 7th",
    ]);
    // Each one opens from the outline, on its own page under the course.
    for (const [i, lesson] of part2.entries()) {
      await page.goto(BASE);
      await item.locator("summary").click();
      await item.locator(".track-station a").nth(i).click();
      await expect(page).toHaveURL(new RegExp(`${lesson.path}$`));
      await expect(page.locator("article h1")).toHaveText(lesson.h1);
    }
  });

  // Part 2's first lesson does not teach the block again: it says why the minor 7th comes next
  // (the 2 of a 2 5 1) and goes straight to Dm7 in every position, as lesson 1 does with C6.
  test("opens on the goal of playing a 2 5 1, then the Dm7 positions exercise", async ({ page }) => {
    await page.goto(part2[0].path);
    const article = page.locator("article");
    await expect(article.locator("> p").first()).toContainText("different kinds of chords");
    await expect(article.locator("> p").filter({ hasText: "2 5 1" }).first()).toContainText("Dm7");
    // One example, the Dm7 block itself; no build-up: the melody on top, chord tones and
    // doubling were lesson 1's subject.
    await expect(article.locator("> figure")).toHaveCount(1);
    await expect(article.locator("> figure audio")).toHaveAttribute(
      "src",
      "/assets/articles/block-chords/detail-m7-block.mp3",
    );
    await expect(article).not.toContainText("three chord tones");
    const exercise = article.locator("details.exercise");
    await expect(exercise.locator("summary")).toContainText(
      "Preparation for block chords in Dm7",
    );
    await expect(exercise.locator("audio")).toHaveAttribute(
      "src",
      "/assets/articles/block-chords/m7-positions.mp3",
    );
  });

  // Part 2 practises on the D Dorian group of 7 (D E F G A B C: the root up to the seventh), not
  // on a bebop scale: no added chromatic note, and B natural rather than B flat.
  test("builds on the D Dorian group of 7, not on a bebop scale", async ({ page, request }) => {
    expect((await request.get(`${BASE}minor-seventh-bebop-scale/`)).status()).toBe(404);
    await page.goto(part2[1].path);
    const article = page.locator("article");
    await expect(article).toContainText("Dorian");
    await expect(article).toContainText("group of 7");
    await expect(article).toContainText("D, E, F, G, A, B and C");
    for (const lesson of part2) {
      await page.goto(lesson.path);
      await page.locator("details.exercise").evaluate((d: HTMLDetailsElement) => (d.open = true));
      // Only the note that says why the bebop scale is left behind may name it; and the minor
      // 7th is never folded into the dominant: no C7 harmonises its passing tones, and G7 appears
      // only as the diatonic chord on B (the sixth degree, which Am7 does not contain).
      // The G7 ban is Part 2's alone (this loop runs over `part2`): Part 3 is about G7, and its
      // own guard is in the Part 3 block below.
      const text = await page
        .locator("article")
        .evaluate((el) => {
          const copy = el.cloneNode(true) as HTMLElement;
          copy.querySelectorAll("aside.note").forEach((n) => n.remove());
          return copy.textContent ?? "";
        });
      expect(text.match(/bebop/gi) ?? [], lesson.path).toEqual([]);
      const g7OnB = lesson.path.includes("diatonic") || lesson.path.includes("chromatic");
      const banned = g7OnB ? /\bC7/g : /\b[GC]7/g;
      if (lesson !== part2[0]) expect(text.match(banned) ?? [], lesson.path).toEqual([]);
    }
  });

  test("numbers its examples without a gap, straight on from Part 1, and Part 3 from Part 2", async () => {
    let next = 22; // Part 1 ends on Example 21
    for (const lesson of [...part2, ...part3]) {
      if (lesson.examples) expect(lesson.firstExample, lesson.path).toBe(next);
      next += lesson.examples!;
    }
  });

  for (const lesson of [...part2, ...part3]) {
    test(`numbers the ${lesson.examples} examples of “${lesson.h1}”, then one exercise`, async ({
      page,
    }) => {
      await page.goto(lesson.path);
      await expect(page.locator("article .example-title")).toHaveCount(lesson.examples!);
      if (lesson.examples)
        await expect(page.locator("article .example-title").last()).toHaveText(
          `Example ${lesson.firstExample! + lesson.examples - 1}`,
        );
      await expect(page.locator("article details.exercise figure")).toHaveCount(1);
    });
  }

  test("follows on from the last Part 1 lesson", async ({ page }) => {
    await page.goto(lessons[lastOfPart1].path);
    const next = page.locator('nav.lesson-nav a[rel="next"]');
    // Through Part 2's cover, which starts its first lesson.
    await expect(next).toHaveAttribute("href", coverOf(2));
    await next.click();
    await page.getByRole("link", { name: "Start", exact: true }).click();
    await expect(page.locator("article h1")).toHaveText(part2[0].h1);
    await expect(page.locator(".course-eyebrow")).toContainText("Part 2");
  });

  for (const lesson of [...part2, ...part3]) {
    test(`plays every example of “${lesson.h1}” from its own score, keys and timings`, async ({
      page,
      request,
    }) => {
      await page.goto(lesson.path);
      const sources = await page
        .locator("article figure audio")
        .evaluateAll((els) => els.map((el) => el.getAttribute("src")!));
      expect(sources.length).toBeGreaterThan(0);
      // The exercise's own example is among them.
      await expect(page.locator("article details.exercise figure audio")).toHaveCount(1);
      for (const src of sources) {
        // Everything the read-along needs to play an example: the audio, the score it lights
        // up, the chord timings and the keyboard chart with the keys of each chord.
        const base = src.replace(/\.mp3$/, "");
        for (const ext of [".mp3", ".svg", ".cursor.json", ".keys.json", ".keyboard.svg"])
          expect((await request.get(base + ext)).status(), base + ext).toBe(200);
        const cursor = await (await request.get(`${base}.cursor.json`)).json();
        const keys = await (await request.get(`${base}.keys.json`)).json();
        expect(cursor.length).toBeGreaterThan(0);
        expect(keys.chords.length).toBe(cursor.length);
        for (const chord of keys.chords) {
          expect(chord.length).toBeGreaterThan(0);
          for (const rect of chord) expect(rect).toBeGreaterThanOrEqual(0);
        }
      }
    });
  }
});

// Part 3, "Harmonising a dominant 7th chord": five lessons on G7, the 5 of the 2 5 1 in C, that
// carry straight on from Part 2's Dm7.
test.describe("Block chords course Part 3", () => {
  const part3 = lessons.filter((l) => l.part === 3);
  const titles = [
    "Building the dominant block chords",
    "The dominant group of 7",
    "Diminished passing tones for the dominant",
    "Diatonic passing tones for the dominant",
    "Chromatic passing tones for the dominant",
  ];
  // What a reader is told, read or shown: the lesson's text and the alt text of its scores.
  const lessonText = (page: import("@playwright/test").Page, withNotes = true) =>
    page.locator("article").evaluate((el, withNotes) => {
      const copy = el.cloneNode(true) as HTMLElement;
      if (!withNotes) copy.querySelectorAll("aside.note").forEach((n) => n.remove());
      const alts = [...copy.querySelectorAll("img[alt]")].map((i) => i.getAttribute("alt"));
      return [copy.textContent ?? "", ...alts].join("\n");
    }, withNotes);

  test("is five published lessons, reachable from the outline", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(BASE);
    const item = page.locator(`nav.course-index ${PART}`).nth(2);
    await expect(item.locator(".course-part-title")).toHaveText("Harmonising a dominant 7th chord");
    await expect(item.locator(".coming-soon")).toHaveCount(0);
    await expect(item.locator(".planned-lesson")).toHaveCount(0);
    await expect(item.locator(".track-station a")).toHaveText(titles);
    expect(part3.map((l) => l.h1)).toEqual(titles);
    // Each one opens from the outline, on its own page under the course.
    for (const [i, lesson] of part3.entries()) {
      await page.goto(BASE);
      await item.locator("summary").click();
      await item.locator(".track-station a").nth(i).click();
      await expect(page).toHaveURL(new RegExp(`${lesson.path}$`));
      await expect(page.locator("article h1")).toHaveText(lesson.h1);
      await expect(page.locator(".course-eyebrow")).toContainText("Part 3");
    }
  });

  test("follows on from the last Part 2 lesson", async ({ page }) => {
    await page.goto(lessons[lastOfPart2].path);
    const nav = page.locator("nav.lesson-nav");
    // No longer announced as coming soon: a link on to Part 3.
    await expect(nav.locator(".lesson-nav-upcoming")).toHaveCount(0);
    const next = nav.locator('a[rel="next"]');
    // Through Part 3's cover, which starts its first lesson.
    await expect(next).toHaveAttribute("href", coverOf(3));
    await next.click();
    await page.getByRole("link", { name: "Start", exact: true }).click();
    await expect(page.locator("article h1")).toHaveText(part3[0].h1);
    await expect(page.locator(".course-eyebrow")).toContainText("Part 3");
    await expect(page.locator('nav.lesson-nav a[rel="prev"]')).toHaveAttribute("href", coverOf(3));
  });

  // Like Part 2's first lesson, Part 3's does not teach the block again: it says why the dominant
  // comes next (the 5 of the 2 5 1, after the minor seventh and the major sixth) and goes straight
  // to G7 in every position.
  test("opens on the 5 of the 2 5 1, then the G7 positions exercise", async ({ page }) => {
    await page.goto(part3[0].path);
    const article = page.locator("article");
    await expect(article.locator("> p").filter({ hasText: "2 5 1" }).first()).toContainText("G7");
    await expect(article.locator("> p").first()).toContainText("minor seventh chord");
    await expect(article.locator("> figure")).toHaveCount(1);
    await expect(article.locator("> figure audio")).toHaveAttribute(
      "src",
      "/assets/articles/block-chords/detail-dom7-block.mp3",
    );
    await expect(article.locator("> figure figcaption")).toContainText("G–B–D–F–G");
    await expect(article).not.toContainText("three chord tones");
    const exercise = article.locator("details.exercise");
    await expect(exercise.locator("summary")).toContainText("Preparation for block chords in G7");
    await expect(exercise.locator("audio")).toHaveAttribute(
      "src",
      "/assets/articles/block-chords/dom7-positions.mp3",
    );
  });

  // Part 3 practises on the G Mixolydian group of 7 (G A B C D E F: the root ascending to the
  // seventh), not on the dominant bebop scale the outline first announced.
  test("builds on the G Mixolydian group of 7, not on a bebop scale", async ({ page, request }) => {
    expect((await request.get(`${BASE}dominant-bebop-scale/`)).status()).toBe(404);
    expect((await request.get(`${BASE}dominant-seventh-bebop-scale/`)).status()).toBe(404);
    await page.goto(part3[1].path);
    const article = page.locator("article");
    await expect(article).toContainText("Mixolydian");
    await expect(article).toContainText("group of 7");
    await expect(article).toContainText("G, A, B, C, D, E and F");
    // The outline (one sidebar, shared by every page) no longer announces a dominant bebop scale.
    await page.goto(BASE);
    await expect(page.locator("nav.course-index")).not.toContainText(/bebop/i);
    for (const lesson of part3) {
      await page.goto(lesson.path);
      // Only a note that says why the bebop scale is left behind may name it. G7 is this part's
      // subject, so (unlike Part 2) it is named throughout; every lesson is about it.
      expect((await lessonText(page, false)).match(/bebop/gi) ?? [], lesson.path).toEqual([]);
      expect(await lessonText(page), lesson.path).toContain("G7");
    }
  });

  // Scales and melodic motion are "ascending" or "descending", in the text, the captions, the
  // exercise titles and the alt text; Part 3 has no other use for "up" or "down".
  test("describes direction as ascending or descending only", async ({ page }) => {
    for (const lesson of part3) {
      await page.goto(lesson.path);
      const text = await lessonText(page);
      expect(text.match(/\b(up|down|upwards?|downwards?)\b/gi) ?? [], lesson.path).toEqual([]);
    }
  });

  // Every voicing is spelled from its lowest note, the doubled melody note first and last, and
  // an inverted block carries its slash chord: "Dm7/A (A–C–D–F–A)".
  test("spells every block voicing from the bottom, under its slash chord", async ({ page }) => {
    let seen = 0;
    for (const lesson of part3) {
      await page.goto(lesson.path);
      const text = await lessonText(page);
      for (const [, symbol, notes] of text.matchAll(
        /([A-G][♭♯]?(?:m7|°7|7♭9|7|6))(?:\/[A-G][♭♯]?)? \(((?:[A-G][♭♯]?–){4}[A-G][♭♯]?)\)/g,
      )) {
        const spelled = notes.split("–");
        seen++;
        // A five-note block: the melody on top, doubled an octave lower at the bottom.
        expect(spelled[0], `${symbol} (${notes}) in ${lesson.path}`).toBe(spelled[4]);
      }
      for (const [whole, root, bass, notes] of text.matchAll(
        /([A-G][♭♯]?)(?:m7|7|6)\/([A-G][♭♯]?) \(((?:[A-G][♭♯]?–){4}[A-G][♭♯]?)\)/g,
      )) {
        // The slash names the lowest note, and the root sits inside the block, not under it.
        expect(notes.split("–")[0], `${whole} in ${lesson.path}`).toBe(bass);
        expect(notes.split("–").slice(1, 4), `${whole} in ${lesson.path}`).toContain(root);
      }
    }
    expect(seen).toBeGreaterThan(0);
  });
});

// Part 4, "Harmonising a 2 5 1 progression": five lessons that put Part 2's Dm7, Part 3's G7 and
// Part 1's C6 together, always ascending (owner, 18-12-2026): the chord tones in quarter notes, the
// scales in the left hand with blocks on the chord tones, then diminished, diatonic and chromatic
// passing tones, in the order Parts 1 to 3 teach them.
test.describe("Block chords course Part 4", () => {
  const part3 = lessons.filter((l) => l.part === 3);
  const part4 = lessons.filter((l) => l.part === 4);
  const titles = [
    "Building the 2 5 1 block chords",
    "The 2 5 1 scales",
    "Diminished passing tones on a 2 5 1",
    "Diatonic passing tones on a 2 5 1",
    "Chromatic passing tones on a 2 5 1",
  ];
  // What a reader is told, read or shown: the lesson's text and the alt text of its scores.
  const lessonText = (page: import("@playwright/test").Page) =>
    page.locator("article").evaluate((el) => {
      const alts = [...el.querySelectorAll("img[alt]")].map((i) => i.getAttribute("alt"));
      return [el.textContent ?? "", ...alts].join("\n");
    });
  const scores = (page: import("@playwright/test").Page) =>
    page
      .locator("article figure audio")
      .evaluateAll((els) => els.map((el) => el.getAttribute("src")!.replace(/\.mp3$/, "")));
  const SCORE = "/assets/articles/block-chords/";
  // A score read bar by bar: each onset's right-hand notes, left-hand notes and note type.
  const STEP: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  type Onset = { rh: number[]; lh: number[]; type: string };
  const bars = (xml: string): Onset[][] =>
    xml
      .split("<measure ")
      .slice(1)
      .map((bar) => {
        const onsets: Onset[] = [];
        const count = { 1: 0, 2: 0 };
        for (const [, note] of bar.matchAll(/<note\b[^>]*>([\s\S]*?)<\/note>/g)) {
          const staff = note.includes("<staff>2</staff>") ? 2 : 1;
          if (!note.includes("<chord/>")) count[staff]++;
          const i = count[staff] - 1;
          onsets[i] ??= { rh: [], lh: [], type: note.match(/<type>(\w+)<\/type>/)![1] };
          const step = note.match(/<step>([A-G])<\/step>/)?.[1];
          if (!step) continue; // a rest
          const midi =
            Number(note.match(/<octave>(\d)<\/octave>/)![1]) * 12 +
            STEP[step] +
            Number(note.match(/<alter>(-?\d)<\/alter>/)?.[1] ?? 0);
          (staff === 1 ? onsets[i].rh : onsets[i].lh).push(midi);
        }
        return onsets;
      });
  // The melody: the top of each block, or the left hand an octave higher where the right rests.
  const melody = (o: Onset) => (o.rh.length ? Math.max(...o.rh) : Math.max(...o.lh) + 12);
  const names = (ms: number[]) =>
    ms.map((m) => ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"][m % 12]);
  // Lesson 18's line: each chord's scale from its root, ascending, then the top C.
  const LINE = [
    ["D", "E", "F", "G", "A", "B", "C"],
    ["G", "A", "B", "C", "D", "E", "F"],
    ["C", "D", "E", "F", "G", "Ab", "A", "B"],
    ["C"],
  ];

  test("is five published lessons, reachable from the outline", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(BASE);
    const item = page.locator(`nav.course-index ${PART}`).nth(3);
    await expect(item.locator(".course-part-title")).toHaveText("Harmonising a 2 5 1 progression");
    await expect(item.locator(".coming-soon")).toHaveCount(0);
    await expect(item.locator(".planned-lesson")).toHaveCount(0);
    await expect(item.locator(".track-station a")).toHaveText(titles);
    expect(part4.map((l) => l.h1)).toEqual(titles);
    for (const [i, lesson] of part4.entries()) {
      await page.goto(BASE);
      await item.locator("summary").click();
      await item.locator(".track-station a").nth(i).click();
      await expect(page).toHaveURL(new RegExp(`${lesson.path}$`));
      await expect(page.locator("article h1")).toHaveText(lesson.h1);
      await expect(page.locator(".course-eyebrow")).toContainText("Part 4");
    }
  });

  test("follows on from the last Part 3 lesson", async ({ page }) => {
    await page.goto(lessons[lastOfPart3].path);
    const nav = page.locator("nav.lesson-nav");
    // No longer announced as coming soon: a link on to Part 4.
    await expect(nav.locator(".lesson-nav-upcoming")).toHaveCount(0);
    const next = nav.locator('a[rel="next"]');
    // Through Part 4's cover, which starts its first lesson.
    await expect(next).toHaveAttribute("href", coverOf(4));
    await next.click();
    await page.getByRole("link", { name: "Start", exact: true }).click();
    await expect(page.locator("article h1")).toHaveText(part4[0].h1);
    await expect(page.locator(".course-eyebrow")).toContainText("Part 4");
    await expect(page.locator('nav.lesson-nav a[rel="prev"]')).toHaveAttribute("href", coverOf(4));
  });

  // Like the first lessons of Parts 2 and 3: the blocks, then the first exercise of each part,
  // ascending only, one after the other.
  test("opens on the chord tones of the 2 5 1, then the chord tones exercise", async ({ page }) => {
    await page.goto(part4[0].path);
    const article = page.locator("article");
    await expect(article.locator("> figure")).toHaveCount(1);
    await expect(article.locator("> figure audio")).toHaveAttribute(
      "src",
      `${SCORE}exercise-progression-chord-tones.mp3`,
    );
    const exercise = article.locator("details.exercise");
    await expect(exercise.locator("summary")).toContainText(
      "Preparation for block chords in a 2 5 1",
    );
  });

  // Lesson 17's exercise: Dm7 D F A C | G7 G B D F | C6 C E G A in quarter notes, a block on
  // every note, then the top C as a whole note.
  test("plays the chord tones of each chord in quarter notes, from its root, then the top C", async ({
    request,
  }) => {
    const xml = await (await request.get(`${SCORE}exercise-progression-chord-tones.musicxml`)).text();
    const score = bars(xml);
    expect(score.map((bar) => names(bar.map(melody)))).toEqual([
      ["D", "F", "A", "C"],
      ["G", "B", "D", "F"],
      ["C", "E", "G", "A"],
      ["C"],
    ]);
    for (const bar of score.slice(0, 3)) {
      expect(bar.map((o) => o.type)).toEqual(["quarter", "quarter", "quarter", "quarter"]);
      for (const o of bar) expect(o.rh.length).toBe(4);
    }
    expect(score[3][0].type).toBe("whole");
    expect(score[3][0].rh.length).toBe(4);
  });

  // Lesson 18's exercise: each scale in the left hand, the right hand's block on the chord tones
  // only, resting on the passing tones; the Dm7 and G7 bars end on a quarter note.
  test("plays each scale in the left hand, blocks on the chord tones only", async ({ request }) => {
    const xml = await (await request.get(`${SCORE}exercise-progression-scales.musicxml`)).text();
    const score = bars(xml);
    const lh = score.map((bar) => names(bar.map((o) => Math.max(...o.lh))));
    expect(lh).toEqual(LINE);
    const tones = [["D", "F", "A", "C"], ["G", "B", "D", "F"], ["C", "E", "G", "A"], ["C"]];
    score.forEach((bar, i) =>
      bar.forEach((o, j) =>
        expect(o.rh.length, `bar ${i + 1} note ${j + 1}`).toBe(tones[i].includes(lh[i][j]) ? 4 : 0),
      ),
    );
    const group = [...Array(6).fill("eighth"), "quarter"];
    expect(score.map((bar) => bar.map((o) => o.type))).toEqual([group, group, Array(8).fill("eighth"), ["whole"]]);
  });

  // Lessons 19 to 21: lesson 18's line, a block on every note.
  for (const name of [
    "progression-diminished",
    "exercise-progression-diminished",
    "progression-chromatic",
    "exercise-progression-chromatic",
    "progression-diatonic",
    "exercise-progression-diatonic",
  ]) {
    test(`${name} puts a block on every note of lesson 18's line`, async ({ request }) => {
      const score = bars(await (await request.get(`${SCORE}${name}.musicxml`)).text());
      expect(score.map((bar) => names(bar.map(melody)))).toEqual(LINE);
      for (const bar of score) for (const o of bar) expect(o.rh.length).toBe(4);
    });
  }

  // Every line in Part 4 ascends: within each bar, every melody note is higher than the one
  // before. A detail figure shows blocks side by side, not a line, so it is left out.
  test("ascends in every bar of every line", async ({ page, request }) => {
    for (const lesson of part4) {
      await page.goto(lesson.path);
      for (const base of (await scores(page)).filter((b) => !b.split("/").pop()!.startsWith("detail-"))) {
        const score = bars(await (await request.get(`${base}.musicxml`)).text());
        for (const [i, bar] of score.entries()) {
          const ms = bar.filter((o) => o.rh.length || o.lh.length).map(melody);
          for (let j = 1; j < ms.length; j++)
            expect(ms[j], `${base} bar ${i + 1} note ${j + 1}`).toBeGreaterThan(ms[j - 1]);
        }
      }
    }
  });

  test("numbers its examples without a gap, straight on from Part 3", async () => {
    let next = part3.at(-1)!.firstExample + part3.at(-1)!.examples!;
    for (const lesson of part4) {
      expect(lesson.firstExample, lesson.path).toBe(next);
      next += lesson.examples!;
    }
  });

  for (const lesson of part4) {
    test(`numbers the ${lesson.examples} examples of “${lesson.h1}”, then one exercise`, async ({
      page,
    }) => {
      await page.goto(lesson.path);
      await expect(page.locator("article .example-title")).toHaveCount(lesson.examples!);
      await expect(page.locator("article .example-title").last()).toHaveText(
        `Example ${lesson.firstExample + lesson.examples! - 1}`,
      );
      await expect(page.locator("article details.exercise figure")).toHaveCount(1);
    });

    test(`plays every example of “${lesson.h1}” from its own score, keys and timings`, async ({
      page,
      request,
    }) => {
      await page.goto(lesson.path);
      const bases = await scores(page);
      expect(bases.length).toBeGreaterThan(0);
      await expect(page.locator("article details.exercise figure audio")).toHaveCount(1);
      for (const base of bases) {
        for (const ext of [".mp3", ".svg", ".cursor.json", ".keys.json", ".keyboard.svg"])
          expect((await request.get(base + ext)).status(), base + ext).toBe(200);
        const cursor = await (await request.get(`${base}.cursor.json`)).json();
        const keys = await (await request.get(`${base}.keys.json`)).json();
        expect(cursor.length).toBeGreaterThan(0);
        expect(keys.chords.length).toBe(cursor.length);
      }
    });
  }

  // The point of the part: a melody harmonised in block chords over the whole progression, the
  // Dm7 bar, then G7, then C6, every melody note with its own block.
  test("harmonises a melody in block chords over the whole Dm7–G7–C6 progression", async ({
    page,
    request,
  }) => {
    let found = 0;
    for (const lesson of part4.slice(2)) {
      await page.goto(lesson.path);
      for (const base of await scores(page)) {
        const xml = await (await request.get(`${base}.musicxml`)).text();
        const bars = xml.split("<measure ").slice(1);
        const roots = bars.map((bar) => bar.match(/<root-step>([A-G])<\/root-step>/)?.[1]);
        if (roots.slice(0, 3).join("") !== "DGC") continue;
        // Every right-hand note sounds in a block of at least four notes.
        for (const bar of bars.slice(0, 3)) {
          const rh = [...bar.matchAll(/<note\b[^>]*>([\s\S]*?)<\/note>/g)]
            .map((m) => m[1])
            .filter((n) => n.includes("<staff>1</staff>") && !n.includes("<rest/>"));
          const heads = rh.filter((n) => !n.includes("<chord/>")).length;
          expect(heads, base).toBeGreaterThan(0);
          expect(rh.length, base).toBeGreaterThanOrEqual(heads * 4);
        }
        found++;
      }
    }
    expect(found).toBeGreaterThanOrEqual(4);
  });

  // Part 4 keeps each chord's own group of 7, as Parts 2 and 3 do, and no bebop scale.
  test("builds the line from the D Dorian and G Mixolydian groups of 7, not a bebop scale", async ({
    page,
  }) => {
    await page.goto(part4[1].path);
    const article = page.locator("article");
    await expect(article).toContainText("D Dorian");
    await expect(article).toContainText("G Mixolydian");
    await expect(article).toContainText("group of 7");
    for (const lesson of part4) {
      await page.goto(lesson.path);
      expect((await lessonText(page)).match(/bebop/gi) ?? [], lesson.path).toEqual([]);
    }
  });

  test("describes direction as ascending only", async ({ page }) => {
    for (const lesson of part4) {
      await page.goto(lesson.path);
      const text = await lessonText(page);
      expect(text.match(/\b(up|down|upwards?|downwards?|descend\w*)\b/gi) ?? [], lesson.path).toEqual([]);
    }
  });

  // Owner ruling, 18-12-2026: Part 4's scores are plain black, no passing tone in blue and no
  // caption announcing one, and they name only each bar's chord (Dm7, G7, C6), not every block.
  // Owner decision, 22-12-2026 (amypellegrini/jazzjamweb#92): the full-scale rule applies to Part 4
  // too, "chromatic approaches paired with their targets". So the one score about the chromatic
  // approaches, Example 65, colours and names each approach with its target; every other score
  // stays as the first ruling left it.
  const CHROMATIC = "progression-chromatic";
  const symbolsOf = (xml: string) =>
    [...xml.matchAll(/<harmony>(.*?)<\/harmony>/gs)].map(([, h]) => {
      const note = (step?: string, alter?: string) => (step ?? "") + ({ "1": "♯", "-1": "♭" }[alter ?? ""] ?? "");
      const root = note(h.match(/<root-step>([A-G])/)?.[1], h.match(/<root-alter>(-?\d)/)?.[1]);
      const bass = h.match(/<bass-step>([A-G])/)?.[1];
      return root + (h.match(/<kind[^>]*text="([^"]*)"/)?.[1] ?? "") + (bass ? `/${note(bass, h.match(/<bass-alter>(-?\d)/)?.[1])}` : "");
    });
  test("is plain black and names only Dm7, G7 and C6, but for the chromatic approaches of Example 65", async ({
    page,
    request,
  }) => {
    for (const lesson of part4) {
      await page.goto(lesson.path);
      await expect(page.locator("article .passing")).toHaveCount(0);
      await expect(page.locator("article figcaption")).not.toContainText([/blue/i]);
      for (const base of await scores(page)) {
        const xml = await (await request.get(`${base}.musicxml`)).text();
        if (base.endsWith(`/${CHROMATIC}`)) continue; // the next test
        expect(xml.match(/color="#[0-9A-Fa-f]{6}"/g) ?? [], base).toEqual([]);
        // One chord a bar: Dm7, G7, C6, and on the scores of the whole line C6 again on the top C.
        const named = symbolsOf(xml);
        expect(named.slice(0, 3), base).toEqual(["Dm7", "G7", "C6"]);
        expect(named.slice(3), base).toEqual(base.split("/").pop()!.startsWith("exercise-") ? [] : ["C6"]);
      }
    }
  });

  test("names each bar's chord, then each chromatic approach with its target, in Example 65", async ({
    page,
    request,
  }) => {
    await page.goto(part4[4].path);
    const fig = page.locator("article > figure", { has: page.locator(`audio[src$="/${CHROMATIC}.mp3"]`) });
    await expect(fig.locator(".example-title")).toHaveText("Example 65");
    const xml = await (await request.get(`${SCORE}${CHROMATIC}.musicxml`)).text();
    expect(symbolsOf(xml)).toEqual([
      "Dm7", "C♯m7/E", "Dm7/F", "C♯m7/B", "Dm7/C",
      "G7", "F♯7/E", "G7/F",
      "C6", "G♯m7", "Am7", "B6",
      "C6",
    ]);
    // Only the blue of an explained chord, and only on those five pairs: ten blocks of five notes.
    const colours = xml.match(/<note color="#[0-9A-Fa-f]{6}"/g) ?? [];
    expect(new Set(colours)).toEqual(new Set(['<note color="#2563EB"']));
    expect(colours).toHaveLength(50);
    // The caption keeps the owner's wording and names no chord, so it bolds none.
    await expect(fig.locator("figcaption")).toHaveText("The 2 5 1 line with chromatic passing tones (ascending).");
    await expect(fig.locator("figcaption .explained")).toHaveCount(0);
    // The page inlines the score's SVG in place of its <img>, the alt text becoming its label.
    const alt = (await fig.locator(".score svg").getAttribute("aria-label")) ?? "";
    for (const said of [
      "The D minor seventh bar is marked Dm7 on the first beat",
      "on E, C sharp minor seventh over E approaching D minor seventh over F on F",
      "on B, C sharp minor seventh over B approaching D minor seventh over C on C",
      "The G seventh bar is marked G7 on the first beat",
      "on E, F sharp seventh over E approaching G seventh over F on F",
      "The C sixth bar is marked C6 on the first beat",
      "on G sharp, G sharp minor seventh approaching A minor seventh on A",
      "on B, B sixth approaching C sixth on the top C",
    ])
      expect(alt).toContain(said);
    expect(alt).not.toMatch(/[♭♯]/);
    // The exercise under it stays plain, naming only each bar's chord.
    const exercise = await (await request.get(`${SCORE}exercise-${CHROMATIC}.musicxml`)).text();
    expect(exercise.match(/color="#[0-9A-Fa-f]{6}"/g) ?? []).toEqual([]);
    expect(symbolsOf(exercise)).toEqual(["Dm7", "G7", "C6"]);
  });
});

// Part 5, "Consolidating the 2 5 1" (amypellegrini/jazzjamweb#105): the last part of the course.
// Each run of Part 4 gets a descending lesson, in Part 4's order, then the one harmonisation Part 4
// leaves out, the 2 5 1 passing tones on the 1 chord, ascending and descending. One exercise a
// lesson. What the scores play is pinned in unit/courses/part5-scores.test.mjs, against Part 4's.
test.describe("Block chords course Part 5", () => {
  const part4 = lessons.filter((l) => l.part === 4);
  const part5 = lessons.filter((l) => l.part === 5);
  const titles = [
    "The 2 5 1 block chords (descending)",
    "The 2 5 1 scales (descending)",
    "Diminished passing tones on a 2 5 1 (descending)",
    "Diatonic passing tones on a 2 5 1 (descending)",
    "Chromatic passing tones on a 2 5 1 (descending)",
    "2 5 1 passing tones on the 1 chord",
    "2 5 1 passing tones on the 1 chord (descending)",
  ];
  const SCORE = "/assets/articles/block-chords/";
  const lessonText = (page: import("@playwright/test").Page) =>
    page.locator("article").evaluate((el) => {
      const alts = [...el.querySelectorAll("img[alt]")].map((i) => i.getAttribute("alt"));
      return [el.textContent ?? "", ...alts].join("\n");
    });
  const scores = (page: import("@playwright/test").Page) =>
    page
      .locator("article figure audio")
      .evaluateAll((els) => els.map((el) => el.getAttribute("src")!.replace(/\.mp3$/, "")));

  test("is seven published lessons, reachable from the outline", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(BASE);
    const item = page.locator(`nav.course-index ${PART}`).nth(4);
    await expect(item.locator(".course-part-number")).toHaveText("Part 5");
    await expect(item.locator(".course-part-title")).toHaveText("Consolidating the 2 5 1");
    await expect(item.locator(".coming-soon")).toHaveCount(0);
    await expect(item.locator(".planned-lesson")).toHaveCount(0);
    await expect(item.locator(".course-track a")).toHaveText(titles);
    expect(part5.map((l) => l.h1)).toEqual(titles);
    for (const [i, lesson] of part5.entries()) {
      await page.goto(BASE);
      await item.locator("summary").click();
      await item.locator(".course-track a").nth(i).click();
      await expect(page).toHaveURL(new RegExp(`${lesson.path}$`));
      await expect(page.locator("article h1")).toHaveText(lesson.h1);
      await expect(page.locator(".course-eyebrow")).toContainText(`Part 5 · Lesson ${lastOfPart4 + 2 + i}`);
    }
  });

  // Every Part 4 lesson has its descending lesson, in the same order, playing its own score.
  test("gives every Part 4 run a descending lesson", async ({ page }) => {
    const mirrors = [
      "exercise-progression-descending-chord-tones",
      "exercise-progression-descending-scales",
      "exercise-progression-descending-diminished",
      "exercise-progression-descending-diatonic",
      "exercise-progression-descending-chromatic",
    ];
    expect(part4.length).toBe(mirrors.length);
    for (const [i, lesson] of part4.entries()) {
      const mirror = part5[i];
      expect(mirror.path).toBe(lesson.path.replace(/\/$/, "-descending/"));
      await page.goto(mirror.path);
      await expect(page.locator("article details.exercise figure audio")).toHaveAttribute(
        "src",
        `${SCORE}${mirrors[i]}.mp3`,
      );
      await expect(page.locator("article details.exercise summary")).toContainText("descending");
    }
  });

  // The variant the issue names: the chromatic approach to the sixth degree harmonised as Dm7.
  test("covers the 2 5 1 passing tones Part 4 leaves out, ascending then descending", async ({ page }) => {
    await page.goto(part5[5].path);
    const article = page.locator("article");
    await expect(article).toContainText("sixth degree");
    await expect(article).toContainText("C♯m7");
    await expect(article).toContainText("Dm7");
    await expect(article.locator("> figure audio")).toHaveAttribute("src", `${SCORE}progression-two-five-one.mp3`);
    await expect(article.locator("details.exercise figure audio")).toHaveAttribute(
      "src",
      `${SCORE}exercise-progression-two-five-one.mp3`,
    );
    await page.goto(part5[6].path);
    await expect(article).toContainText("D♭6/A♭");
    await expect(article).toContainText("C6/G");
    await expect(article.locator("> figure audio")).toHaveAttribute(
      "src",
      `${SCORE}progression-descending-two-five-one.mp3`,
    );
    await expect(article.locator("details.exercise figure audio")).toHaveAttribute(
      "src",
      `${SCORE}exercise-progression-descending-two-five-one.mp3`,
    );
  });

  test("follows on from the last Part 4 lesson", async ({ page }) => {
    await page.goto(lessons[lastOfPart4].path);
    const nav = page.locator("nav.lesson-nav");
    // No longer announced as coming soon: a link on to Part 5, which opens on its cover
    // (amypellegrini/jazzjamweb#151).
    await expect(nav.locator(".lesson-nav-upcoming")).toHaveCount(0);
    const next = nav.locator('a[rel="next"]');
    await expect(next).toHaveAttribute("href", coverOf(5));
    await next.click();
    const cover = page.locator("main.part-cover");
    await expect(cover.locator(".part-cover-number")).toHaveText("Part 5");
    await expect(page.locator("article")).toHaveCount(0);
    // The lessons start from the cover, at the first Part 5 lesson, which steps back to it.
    await cover.getByRole("link", { name: "Start", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${part5[0].path}$`));
    await expect(page.locator("article h1")).toHaveText(part5[0].h1);
    await expect(page.locator(".course-eyebrow")).toContainText("Part 5");
    await expect(page.locator('nav.lesson-nav a[rel="prev"]')).toHaveAttribute("href", coverOf(5));
  });

  // The last part of the course: the outline ends on Part 5, with no Part 6 and nothing still to come.
  test("ends the course: no Part 6, and nothing announced as coming soon", async ({ page }) => {
    for (const path of [BASE, lessons[0].path, part5.at(-1)!.path]) {
      await page.goto(path);
      const index = page.locator("nav.course-index");
      await expect(index.locator(PART)).toHaveCount(5);
      await expect(index.locator(".course-part-number").last()).toHaveText("Part 5");
      await expect(index).not.toContainText("Part 6");
      await expect(page.locator("body")).not.toContainText("Coming soon");
    }
    expect(lessons.at(-1)).toBe(part5.at(-1));
    await expect(page.locator('nav.lesson-nav a[rel="next"]')).toHaveCount(0);
  });

  test("numbers its examples without a gap, straight on from Part 4", async () => {
    let next = part4.at(-1)!.firstExample + part4.at(-1)!.examples!;
    for (const lesson of part5) {
      expect(lesson.firstExample, lesson.path).toBe(next);
      next += lesson.examples!;
    }
  });

  for (const [i, lesson] of part5.entries()) {
    test(`numbers the ${lesson.examples} examples of “${lesson.h1}”, then exercise ${22 + i} alone`, async ({
      page,
    }) => {
      await page.goto(lesson.path);
      await expect(page.locator("article .example-title")).toHaveCount(lesson.examples!);
      await expect(page.locator("article .example-title").last()).toHaveText(
        `Example ${lesson.firstExample + lesson.examples! - 1}`,
      );
      // One exercise per lesson, the last thing in it.
      await expect(page.locator("article details.exercise")).toHaveCount(1);
      await expect(page.locator("article details.exercise figure")).toHaveCount(1);
      await expect(page.locator("article details.exercise .exercise-label")).toHaveText(`Exercise ${22 + i}`);
      expect(
        await page
          .locator("article")
          .evaluate((el) => el.lastElementChild!.matches("details.exercise + .signin-alert + section.drills")),
      ).toBe(true);
    });

    test(`plays every example of “${lesson.h1}” from its own score, keys and timings`, async ({
      page,
      request,
    }) => {
      await page.goto(lesson.path);
      const bases = await scores(page);
      expect(bases.length).toBe(lesson.examples! + 1);
      for (const base of bases) {
        for (const ext of [".mp3", ".svg", ".musicxml", ".cursor.json", ".keys.json", ".keyboard.svg"])
          expect((await request.get(base + ext)).status(), base + ext).toBe(200);
        const cursor = await (await request.get(`${base}.cursor.json`)).json();
        const keys = await (await request.get(`${base}.keys.json`)).json();
        expect(cursor.length).toBeGreaterThan(0);
        expect(keys.chords.length).toBe(cursor.length);
      }
    });
  }

  // The course's wording rules, as Parts 2 to 4 hold them: direction is ascending or descending,
  // the scales are groups of 7, and no caption says what is highlighted.
  test("describes direction as ascending or descending only, with no bebop scale", async ({ page }) => {
    for (const lesson of part5) {
      await page.goto(lesson.path);
      const text = await lessonText(page);
      expect(text.match(/\b(up|down|upwards?|downwards?|back)\b/gi) ?? [], lesson.path).toEqual([]);
      expect(text.match(/bebop/gi) ?? [], lesson.path).toEqual([]);
      expect(text, lesson.path).toMatch(/descending|ascending/);
      await expect(page.locator("article .passing")).toHaveCount(0);
      expect(text.match(/highlight\w*|\bblue\b/gi) ?? [], lesson.path).toEqual([]);
    }
    await page.goto(part5[1].path);
    await expect(page.locator("article")).toContainText("D Dorian group of 7");
    await expect(page.locator("article")).toContainText("G Mixolydian group of 7");
  });
});

// Course-wide wording: the course always says "melody", never "tune".
test.describe("Block chords course wording", () => {
  for (const path of [BASE, ...covers, ...lessons.map((l) => l.path)]) {
    test(`never says "tune" on ${path}`, async ({ page }) => {
      await page.goto(path);
      // What a reader sees: the rendered text of the whole page, sidebar included.
      await page.locator("nav.course-index details").evaluateAll((all) =>
        all.forEach((d) => ((d as HTMLDetailsElement).open = true)),
      );
      await page.locator("details.exercise").evaluateAll((all) =>
        all.forEach((d) => ((d as HTMLDetailsElement).open = true)),
      );
      const text = await page.locator("body").innerText();
      expect(text.length).toBeGreaterThan(0);
      expect(text.match(/\btunes?\b/gi) ?? []).toEqual([]);
    });
  }

  // Direction is always "ascending" or "descending": never "up and down", "coming down", "going
  // up", "a half step up" and the like, in the text, exercise titles, captions or alt text
  // (docs/course-style-guide.md; sign-off 18-12-2026 on amypellegrini/jazzjamweb#92, no exceptions).
  // "Lines up with the beat" is not a direction, and the one use of "up" that stays.
  for (const path of [BASE, ...covers, ...lessons.map((l) => l.path)]) {
    test(`names direction only as ascending or descending on ${path}`, async ({ page }) => {
      await page.goto(path);
      await page.locator("nav.course-index details").evaluateAll((all) =>
        all.forEach((d) => ((d as HTMLDetailsElement).open = true)),
      );
      await page.locator("details.exercise").evaluateAll((all) =>
        all.forEach((d) => ((d as HTMLDetailsElement).open = true)),
      );
      const text = await page.locator("body").innerText();
      // A score's <img> is inlined as an SVG whose aria-label carries the alt text.
      const alts = await page
        .locator("article figure img[alt], article figure [aria-label]")
        .evaluateAll((all) => all.map((el) => el.getAttribute("alt") ?? el.getAttribute("aria-label") ?? ""));
      const offending = [text, ...alts]
        .flatMap((t) => t.replace(/\s+/g, " ").replace(/\blines up with\b/g, "").match(/[^.;:]*\b(?:up|down|upwards?|downwards?)\b[^.;:]*/gi) ?? [])
        .map((t) => t.trim());
      expect(offending).toEqual([]);
    });
  }

  // The course data's exercise and drill titles too, wherever they are shown.
  test("names direction only as ascending or descending in the course data", () => {
    const data = readFileSync("src/courses/block-chords/block-chords.11tydata.json", "utf8");
    const strings = [...data.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map(([, s]) => s);
    expect(strings.filter((s) => /\b(?:up|down|upwards?|downwards?)\b/i.test(s))).toEqual([]);
  });

  // The sheet music shows what is highlighted; no caption or alt text says so
  // (docs/course-style-guide.md, sign-off 18-12-2026 on amypellegrini/jazzjamweb#92).
  for (const path of [BASE, ...lessons.map((l) => l.path)]) {
    test(`never says what is highlighted in a caption or alt text on ${path}`, async ({ page }) => {
      await page.goto(path);
      const said = /highlight|in blue|in green/i;
      const captions = await page.locator("article figcaption").allTextContents();
      // A score's <img> is inlined as an SVG whose aria-label carries the alt text.
      const alts = await page
        .locator("article figure img[alt], article figure [aria-label]")
        .evaluateAll((all) => all.map((el) => el.getAttribute("alt") ?? el.getAttribute("aria-label") ?? ""));
      const offending = [...captions, ...alts].map((t) => t.replace(/\s+/g, " ").trim()).filter((t) => said.test(t));
      expect(offending).toEqual([]);
    });
  }
});

// A caption bolds, in the blue of the sheet music, exactly the chords its figure lights: those the
// lesson text explains (docs/course-style-guide.md; unit/sheet-music/figure-colours.test.mjs pins
// the sheet music side). A plain figure's caption bolds nothing in that blue.
test.describe("Block chords course explained chords", () => {
  const explained: Record<string, string[]> = {
    "diminished.mp3": ["G7♭9"],
    "rootless-major-ninth.mp3": ["rootless Cmaj9"],
    "dominant-seventh.mp3": ["rootless Cmaj9", "G7", "G7♭9"],
    "chromatic.mp3": ["G♯m7", "Am7", "B6", "C6"],
    "chromatic-descending.mp3": ["B♭m7/A♭", "Am7/G", "B♭m7/F", "Am7/E"],
    "two-five-one.mp3": ["C♯m7", "Dm7"],
    "two-five-one-descending.mp3": ["C6/G", "D♭6/A♭"],
    "m7-dorian-am7.mp3": ["Am7 (A–C–E–G)"],
    "m7-c-diatonic.mp3": ["Am7"],
    "m7-group-am7.mp3": ["Am7"],
    "m7-group-g7.mp3": ["G7"],
    "m7-chromatic-ascending.mp3": ["C♯m7/E", "Dm7/F", "C♯m7/B", "Dm7/C"],
    "dom7-mixolydian-dm7.mp3": ["Dm7 (D–F–A–C)"],
    "dom7-c-diatonic.mp3": ["Dm7"],
    "dom7-group-dm7.mp3": ["Dm7"],
    "dom7-group-c6.mp3": ["C6"],
    "dom7-chromatic-ascending.mp3": ["F♯7/E", "G7/F"],
    "dom7-chromatic-descending.mp3": ["A♭7/C", "G7/B"],
  };
  for (const path of lessons.map((l) => l.path)) {
    test(`bolds only the explained chords in the captions on ${path}`, async ({ page }) => {
      await page.goto(path);
      const figures = await page.locator("article figure:has(audio)").evaluateAll((all) =>
        all.map((fig) => ({
          audio: (fig.querySelector("audio")?.getAttribute("src") ?? "").split("/").pop() ?? "",
          bold: [...fig.querySelectorAll("figcaption .explained")].map((b) => (b.textContent ?? "").replace(/\s+/g, " ").trim()),
        })),
      );
      for (const { audio, bold } of figures) expect(bold, audio).toEqual(explained[audio] ?? []);
    });
  }
});

test.describe("Block chords course lesson 1", () => {
  const path = `${BASE}building-block-chords/`;

  test("opens on the introduction, without the course's goal callout", async ({
    page,
  }) => {
    await page.goto(path);
    await expect(page.locator("article .lede")).toHaveCount(0);
    await expect(page.locator("article > p").first()).toHaveText(
      /^Block chords, also called locked hands/,
    );
  });

  test("shows the three pianists the introduction names, in its order", async ({
    page,
  }) => {
    await page.goto(path);
    const row = page.locator("article > .pianists");
    // Right after the paragraph that names them.
    const after = await row.evaluate(
      (el) => el.previousElementSibling?.textContent?.includes("Oscar Peterson") ?? false,
    );
    expect(after).toBe(true);
    await expect(row.locator(".person-name")).toHaveText([
      "George Shearing",
      "Red Garland",
      "Oscar Peterson",
    ]);
    const images = row.locator("img");
    await expect(images).toHaveCount(3);
    for (let i = 0; i < 3; i++) {
      await expect(images.nth(i)).toHaveAttribute("alt", /.+/);
      expect(await images.nth(i).evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
    }
    // The CC BY-SA photo of Red Garland carries its credit and licence, linked to the source.
    const credit = row.locator(".person").nth(1).locator(".person-credit");
    await expect(credit).toContainText("Brian McMillen");
    await expect(credit).toContainText("CC BY-SA 3.0");
    await expect(credit.locator("a").first()).toHaveAttribute(
      "href",
      "https://commons.wikimedia.org/wiki/File:Red_Garland_9A.jpg",
    );
  });

  test("keeps the three photos side by side on a phone", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(path);
    const boxes = await page
      .locator("article > .pianists img")
      .evaluateAll((imgs) => imgs.map((i) => i.getBoundingClientRect().top));
    expect(new Set(boxes.map((t) => Math.round(t))).size).toBe(1);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow).toBe(false);
  });
});

// The lesson on the minor 7th's chromatic passing tones shows its ascending approaches in the whole
// scale (amypellegrini/jazzjamweb#92, owner rulings 21-12-2026: "Example 38 should be re-worked to
// include the whole scale, with the chromatic ascending approach and target notes highlighted").
test.describe("Block chords course lesson 11", () => {
  const path = `${BASE}minor-seventh-chromatic-passing-tones/`;

  test("numbers its six examples in page order, the whole ascending scale as Example 38", async ({ page }) => {
    await page.goto(path);
    const examples = await page.locator("article figure:has(audio)").evaluateAll((all) =>
      all
        .filter((fig) => !fig.closest(".exercise"))
        .map((fig) => [
          fig.querySelector(".example-title")?.textContent,
          (fig.querySelector("audio")?.getAttribute("src") ?? "").split("/").pop()?.replace(".mp3", ""),
          fig.classList.contains("detail"),
        ]),
    );
    expect(examples).toEqual([
      ["Example 35", "m7-group-half-steps", false],
      ["Example 36", "detail-m7-chromatic-e", true],
      ["Example 37", "detail-m7-chromatic-b", true],
      ["Example 38", "m7-chromatic-ascending", false],
      ["Example 39", "detail-m7-am7-g", true],
      ["Example 40", "m7-chromatic-up-down", false],
    ]);
  });

  // "Example 39 and the preceding paragraph […] should be converted to a Note component, as it is
  // clarification, not new content (no need to show the full scale here)."
  test("sets the Am7 on G aside in a note that holds its own detail example", async ({ page }) => {
    await page.goto(path);
    const text = "G is a whole step below A, so it keeps the Am7 voicing from the diatonic technique.";
    const note = page.locator("article > aside.note");
    await expect(note).toHaveCount(1);
    await expect(note.locator(":scope > p")).toHaveText(text);
    await expect(page.locator("article > p", { hasText: text })).toHaveCount(0);
    const fig = note.locator(":scope > figure.detail");
    await expect(fig).toHaveCount(1);
    await expect(fig.locator(".example-title")).toHaveText("Example 39");
    await expect(fig.locator("audio")).toHaveAttribute("src", /\/detail-m7-am7-g\.mp3$/);
    // The note comes after the whole ascending scale and before the paragraph on descending.
    const order = await page.locator("article > :is(p, aside, figure)").evaluateAll((all) =>
      all.map((el) => (el.matches("aside") ? "note" : (el.querySelector("audio")?.getAttribute("src") ?? "").split("/").pop() ?? "p")),
    );
    expect(order.slice(order.indexOf("m7-chromatic-ascending.mp3"), order.indexOf("m7-chromatic-up-down.mp3") + 1)).toEqual([
      "m7-chromatic-ascending.mp3", "note", "", "m7-chromatic-up-down.mp3",
    ]);
  });

  // The note's paragraph keeps its words, so it keeps its recording.
  test("still reads the note along", async ({ page, request }) => {
    await page.goto(path);
    const manifest: { hash: string }[] = await (
      await request.get("/assets/courses/block-chords/narration/minor-seventh-chromatic-passing-tones/narration.json")
    ).json();
    const blocks = page.locator("article > :is(h1, h2, h3, p, aside)");
    await expect(blocks).toHaveCount(manifest.length);
    await expect(page.locator("article > aside.note > p .w").first()).toBeAttached();
  });

  test("captions the ascending scale with each chromatic approach and its target, its alt text written out", async ({ page }) => {
    await page.goto(path);
    const fig = page.locator("article > figure", { has: page.locator('audio[src$="/m7-chromatic-ascending.mp3"]') });
    const caption = fig.locator("figcaption");
    await expect(caption).toContainText("The ascending D Dorian group of 7");
    await expect(caption.locator(".explained")).toHaveText(["C♯m7/E", "Dm7/F", "C♯m7/B", "Dm7/C"]);
    expect((await caption.innerText()).trim()).toBe(
      "The ascending D Dorian group of 7, with C♯m7/E on E approaching Dm7/F on F, and C♯m7/B on B approaching Dm7/C on C.",
    );
    // The page inlines the score's SVG in place of its <img>, the alt text becoming its label.
    const alt = await fig.locator(".score svg").getAttribute("aria-label");
    expect(alt).toContain("ascending");
    expect(alt).toContain("marked Dm7 on the first beat");
    expect(alt).toContain("on E, C sharp minor seventh over E approaching D minor seventh over F on F");
    expect(alt).toContain("on B, C sharp minor seventh over B approaching D minor seventh over C on C");
    expect(alt).not.toMatch(/[♭♯]/);
  });
});

// The lesson on the dominant's chromatic passing tones shows each approach in the whole scale right
// after the detail that spells it out, so the closing figure is no longer the only full scale on the
// page (amypellegrini/jazzjamweb#92, sign-off 21-12-2026).
test.describe("Block chords course lesson 16", () => {
  const path = `${BASE}dominant-seventh-chromatic-passing-tones/`;
  const scoreOf = (page: import("@playwright/test").Page, audio: string) =>
    page.locator("article > figure", { has: page.locator(`audio[src$="/${audio}.mp3"]`) });

  test("follows each chromatic detail with the whole scale in that direction", async ({ page }) => {
    await page.goto(path);
    const examples = await page.locator("article > figure").evaluateAll((all) =>
      all.map((fig) => [
        fig.querySelector(".example-title")?.textContent,
        (fig.querySelector("audio")?.getAttribute("src") ?? "").split("/").pop()?.replace(".mp3", ""),
      ]),
    );
    expect(examples).toEqual([
      ["Example 54", "dom7-group-half-steps"],
      ["Example 55", "detail-dom7-chromatic-e"],
      ["Example 56", "dom7-chromatic-ascending"],
      ["Example 57", "detail-dom7-chromatic-c"],
      ["Example 58", "dom7-chromatic-descending"],
      ["Example 59", "dom7-chromatic-ascending-descending"],
    ]);
  });

  // Each names the approach with the G7 it approaches, as a pair, and the G7 that governs the bar
  // (sign-off 21-12-2026: "Both the approach and the target harmony should be notated and
  // highlighted"; "G7 displayed once at the beginning of the bar").
  for (const { audio, direction, pair, on, spoken } of [
    { audio: "dom7-chromatic-ascending", direction: "ascending", pair: ["F♯7/E", "G7/F"], on: ["E", "F"], spoken: "on E, F sharp 7 over E approaching G7 over F on F" },
    { audio: "dom7-chromatic-descending", direction: "descending", pair: ["A♭7/C", "G7/B"], on: ["C", "B"], spoken: "on C, A flat 7 over C approaching G7 over B on B" },
  ]) {
    test(`captions the ${direction} scale with ${pair.join(" and ")}, its alt text written out`, async ({ page }) => {
      await page.goto(path);
      const fig = scoreOf(page, audio);
      const caption = fig.locator("figcaption");
      await expect(caption).toContainText(`The ${direction} G Mixolydian group of 7`);
      await expect(caption.locator(".explained")).toHaveText(pair);
      expect(
        (await caption.innerText()).trim().endsWith(`with ${pair[0]} on ${on[0]} approaching ${pair[1]} on ${on[1]}.`),
      ).toBe(true);
      // The page inlines the score's SVG in place of its <img>, the alt text becoming its label.
      const alt = await fig.locator(".score svg").getAttribute("aria-label");
      expect(alt).toContain(direction);
      expect(alt).toContain("marked G7 on the first beat");
      expect(alt).toContain(spoken);
      expect(alt).not.toMatch(/[♭♯]/);
    });
  }
});

// A full-scale figure prints the chord that governs each bar on its first beat, then symbols only on
// the blocks it colours (docs/course-style-guide.md; unit/sheet-music/full-scale-symbols.test.mjs
// guards the sheet music), so no alt text may describe symbols the score does not print.
//
// Every chord symbol in a piece of alt text: any root or slash bass, its accidental as a glyph, in
// ASCII or written out ("F sharp 7/E", as alt text is read aloud), and every chord type the course
// prints.
const ACCIDENTAL = "(?:[♭♯b#]| flat| sharp)";
const CHORD_SYMBOL = new RegExp(
  `[A-G](?:[♭♯b#]| flat ?| sharp ?)?(?:maj9|maj7|m7(?:♭5|b5)?|°7|dim7|7(?:♭9|b9| flat 9)?|6)(?:/[A-G]${ACCIDENTAL}?)?`,
  "g",
);
const markedSymbols = (alt: string) =>
  [...alt.matchAll(/marked ([^;:]*)/g)].flatMap(([, list]) => list.match(CHORD_SYMBOL) ?? []);

test.describe("Block chords course full-scale figures", () => {
  test("reads every chord symbol a marked label can hold", () => {
    expect(markedSymbols("marked F♯7/E, A♭7/C, G7♭9, D7♭9 and G°7")).toEqual(["F♯7/E", "A♭7/C", "G7♭9", "D7♭9", "G°7"]);
    expect(markedSymbols("marked F sharp 7/E and A flat 7/C; then marked D flat 6/A flat")).toEqual([
      "F sharp 7/E",
      "A flat 7/C",
      "D flat 6/A flat",
    ]);
    expect(markedSymbols("marked Dm7/A and C6/E, Cmaj9, Fmaj7, Bm7♭5, G7 flat 9, C#m7 and Bbm7/Ab")).toEqual([
      "Dm7/A", "C6/E", "Cmaj9", "Fmaj7", "Bm7♭5", "G7 flat 9", "C#m7", "Bbm7/Ab",
    ]);
    expect(markedSymbols("D minor seventh blocks on D, F, A and C, marked Dm7 on the first beat: G seventh on B")).toEqual(["Dm7"]);
  });

  // Each figure's alt names, after "marked", the symbols its score prints: the governing chord on
  // the first beat, then the coloured blocks.
  const marked: Record<string, string[]> = {
    "m7-group-am7": ["Dm7", "Am7/E", "Am7/G"],
    "m7-group-g7": ["Dm7", "G7/B"],
    "m7-chromatic-ascending": ["Dm7"],
    "m7-chromatic-up-down": ["Dm7", "G7/B", "Am7/G", "Am7/E"],
    "dom7-group-dm7": ["G7", "Dm7/A", "Dm7/C"],
    "dom7-group-c6": ["G7", "C6/E"],
    "dom7-chromatic-ascending": ["G7"],
    "dom7-chromatic-descending": ["G7"],
    "dom7-chromatic-ascending-descending": ["G7", "Dm7/A", "Dm7/C", "C6/E", "Dm7/A"],
    // A bar a chord, each marked on its first beat.
    "progression-chromatic": ["Dm7", "G7", "C6"],
  };
  for (const lesson of lessons) {
    test(`describes only the chord symbols still printed on ${lesson.path}`, async ({ page }) => {
      await page.goto(lesson.path);
      const figures = await page.locator("article figure:has(audio)").evaluateAll((all) =>
        all.map((fig) => ({
          audio: (fig.querySelector("audio")?.getAttribute("src") ?? "").split("/").pop()?.replace(".mp3", "") ?? "",
          alt:
            fig.querySelector("img")?.getAttribute("alt") ??
            fig.querySelector(".score svg")?.getAttribute("aria-label") ??
            "",
        })),
      );
      for (const { audio, alt } of figures) {
        expect(alt, audio).not.toMatch(/every block named/i);
        const symbols = markedSymbols(alt);
        if (audio in marked || symbols.length) expect(symbols, audio).toEqual(marked[audio] ?? []);
      }
    });
  }
});

// Descending, the A-flat passing tone is named for the C6/G it approaches, on the page itself
// rather than by an example on another lesson's page (amypellegrini/jazzjamweb#92).
test.describe("Block chords course lesson 6", () => {
  const path = `${BASE}two-five-one-passing-tones/`;

  test("names the falling A-flat chord without pointing to another lesson", async ({ page }) => {
    await page.goto(path);
    await expect(page.locator("article > p", { hasText: "Descending the scale" })).toHaveText(
      "Descending the scale, the G♯/A♭ chromatic passing tone approaches the upcoming C6/G as D♭6/A♭ (or Am7/G as B♭m7/A♭).",
      { useInnerText: true },
    );
    await expect(page.locator("article")).not.toContainText("Example 16");
  });

  test("captions the falling example with C6/G and D♭6/A♭", async ({ page }) => {
    await page.goto(path);
    const fig = page.locator("article figure", {
      has: page.locator('audio[src$="/two-five-one-descending.mp3"]'),
    });
    await expect(fig.locator("figcaption")).toContainText("C6/G on G");
    await expect(fig.locator("figcaption")).toContainText("D♭6/A♭ on A♭");
    await expect(fig.locator("figcaption")).not.toContainText("B♭m7");
    // The page inlines the score's SVG in place of its <img>, the alt text becoming its label.
    const alt = await fig.locator(".score svg").getAttribute("aria-label");
    expect(alt).toContain("C6 over G on G");
    expect(alt).toContain("D flat 6 over A flat on A flat");
    expect(alt).not.toContain("B flat minor seventh");
  });

  // Highlighting marks only the chords the text explains, never every passing tone. The caption
  // names those chords but never says they are highlighted; the sheet music shows it
  // (amypellegrini/jazzjamweb#92, sign-offs 17-12-2026 and 18-12-2026).
  for (const { audio, chords, ending } of [
    { audio: "two-five-one.mp3", chords: ["C♯m7", "Dm7"], ending: "Dm7 on A." },
    { audio: "two-five-one-descending.mp3", chords: ["C6/G", "D♭6/A♭"], ending: "D♭6/A♭ on A♭." },
  ]) {
    test(`captions ${audio.replace(".mp3", "")} with only its highlighted chords`, async ({ page }) => {
      await page.goto(path);
      const fig = page.locator("article figure", {
        has: page.locator(`audio[src$="/${audio}"]`),
      });
      const caption = fig.locator("figcaption");
      await expect(caption.locator(".explained")).toHaveText(chords);
      expect((await caption.innerText()).trim().endsWith(ending)).toBe(true);
      await expect(caption).not.toContainText(/highlighted|in blue/i);
      await expect(caption).not.toContainText("Coming down");
      expect(await fig.locator(".score svg").getAttribute("aria-label")).not.toMatch(/highlighted|in blue/i);
    });
  }
});

test.describe("Block chords course landing page", () => {
  test("introduces the course and starts it at the introduction, before Part 1's cover", async ({
    page,
  }) => {
    const response = await page.goto(BASE);
    expect(response?.status()).toBe(200);
    await expect(page.locator("h1")).toHaveText("Piano Block Chords");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      `https://jazzjam.app${BASE}`,
    );
    await expect(
      page.locator(
        'script[src="https://plausible.io/js/pa-6gVA4g1_BezmrRwhMYs_B.js"]',
      ),
    ).toHaveCount(1);
    // The summary: the course's goal as a callout, then the introduction to block chords.
    const summary = page.locator("main .course-summary");
    await expect(summary.locator("p")).toHaveText([
      "In this course we’ll learn different harmonisation techniques for playing block chords at the piano.",
      "Block chords, also called locked hands, harmonise a melody so that every note gets its own chord, moving in parallel with the melody. The sound is closely associated with George Shearing, Red Garland and Oscar Peterson, and it's one of the quickest ways to make a melody sound like a full horn section at the piano.",
    ]);
    await expect(summary.locator("p").first()).toHaveClass(/lede/);
    // The call to action leads to the introduction, the first entry of the outline, which steps on
    // to Part 1's cover, which starts lesson 1.
    const start = page.getByRole("link", { name: "Start the course" });
    await expect(start).toBeVisible();
    await expect(start).toHaveAttribute("href", intro.path);
    await start.click();
    await expect(page.locator("article h1")).toHaveText(intro.h1);
    await page.locator('nav.lesson-nav a[rel="next"]').click();
    await expect(page).toHaveURL(new RegExp(`${coverOf(1)}$`));
    await page.getByRole("link", { name: "Start", exact: true }).click();
    await expect(page.locator("article h1")).toHaveText(lessons[0].h1);
  });

  test("outlines the course in the same sidebar as the lessons, left of the page", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(BASE);
    await expect(page.locator(".course-eyebrow")).toHaveText(
      `Course · ${parts.length} parts`,
    );
    // No separate contents section: the sidebar is the outline.
    await expect(page.locator(".course-contents")).toHaveCount(0);
    const index = page.locator("nav.course-index");
    await expectSyllabus(index);
    for (const [i, l] of lessons.entries())
      await expect(index.locator(".track-station a").nth(i)).toHaveAttribute("href", l.path);
    // Nothing is the current lesson on the landing page.
    await expect(index.locator(".is-current")).toHaveCount(0);

    const box = (await index.locator("ol").first().boundingBox())!;
    const main = (await page.locator("main h1").boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(8);
    expect(box.x + box.width).toBeLessThanOrEqual(main.x);
    expect(box.y).toBeLessThan(main.y + 200);
    // The page grows to fit the sidebar: the footer never runs over it.
    const listBottom = await index
      .locator(":scope > details")
      .evaluate((el) => el.getBoundingClientRect().bottom + window.scrollY);
    const footerTop = await page
      .locator("footer")
      .evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
    expect(listBottom).toBeLessThanOrEqual(footerTop);
  });

  test("folds the outline above the landing page on a phone", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(BASE);
    const index = page.locator("nav.course-index");
    await expect(index.locator("ol").first()).toBeHidden();
    await index.locator(":scope > details > summary").click();
    await expect(index.locator("ol").first()).toBeVisible();
  });

  test("links only to pages that exist", async ({ page, request }) => {
    for (const path of [BASE, intro.path, ...covers, ...lessons.map((l) => l.path)]) {
      await page.goto(path);
      const hrefs = await page.$$eval("a[href^='/']", (as) =>
        as.map((a) => a.getAttribute("href")!),
      );
      for (const href of new Set(hrefs)) {
        const res = await request.get(href);
        expect(res.status(), `${href} linked from ${path}`).toBe(200);
      }
    }
  });

  test("keeps the footer at the bottom of a window taller than the page", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 2000 });
    await page.goto(BASE);
    const { bottom, viewport, scrollable } = await page.evaluate(() => ({
      bottom: document.querySelector("footer")!.getBoundingClientRect().bottom,
      viewport: window.innerHeight,
      scrollable: document.documentElement.scrollHeight > window.innerHeight,
    }));
    expect(Math.abs(bottom - viewport)).toBeLessThanOrEqual(1);
    expect(scrollable).toBe(false);
  });

  test("fits a phone without sideways scrolling", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(BASE);
    await expect(page.getByRole("link", { name: "Start the course" })).toBeInViewport();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow).toBe(false);
  });
});

// The course index is a metro-style track: one stop per lesson, the current lesson marked on
// the line, and each stop a toggle the learner clicks to mark that lesson completed. Visiting a
// lesson never completes it; only the click does, and it is remembered in this browser.
test.describe("Block chords course progress track", () => {
  const stops = (page: import("@playwright/test").Page) =>
    page.locator("nav.course-index .course-track .track-stop");

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test("puts every lesson on the track as a stop, marking where you are", async ({ page }) => {
    await page.goto(lessons[2].path);
    const track = page.locator("nav.course-index .course-track");
    await expect(track.locator(".track-station a")).toHaveText(lessons.map((l) => l.h1));
    await expect(stops(page)).toHaveCount(lessons.length);
    // Exactly one station is the current one: this lesson's.
    const current = track.locator("li.is-current");
    await expect(current).toHaveCount(1);
    await expect(current.locator("a")).toHaveAttribute("aria-current", "page");
    await expect(current.locator("a")).toHaveText(lessons[2].h1);
    // The line itself joins the stops: drawn from the first stop to the last.
    const line = await track
      .first()
      .evaluate((el) => getComputedStyle(el, "::before").content);
    expect(line).not.toBe("none");
  });

  test("starts with no lesson completed, and visiting one does not complete it", async ({
    page,
  }) => {
    await page.goto(lessons[0].path);
    await page.goto(lessons[1].path);
    await expect(stops(page)).toHaveCount(lessons.length);
    for (const stop of await stops(page).all())
      await expect(stop).toHaveAttribute("aria-pressed", "false");
  });

  test("toggles a lesson completed by clicking its stop, without leaving the page", async ({
    page,
  }) => {
    await page.goto(lessons[0].path);
    const stop = stops(page).nth(3);
    await expect(stop).toHaveAccessibleName(`Mark “${lessons[3].h1}” as completed`);
    await stop.click();
    await expect(page).toHaveURL(new RegExp(`${lessons[0].path}$`));
    await expect(stop).toHaveAttribute("aria-pressed", "true");
    await expect(stop.locator("xpath=..")).toHaveClass(/is-completed/);

    // Remembered across pages and reloads.
    await page.goto(lessons[lastOfPart1].path);
    await expect(stops(page).nth(3)).toHaveAttribute("aria-pressed", "true");
    await expect(stops(page).nth(0)).toHaveAttribute("aria-pressed", "false");

    // A second click undoes it.
    await stops(page).nth(3).click();
    await expect(stops(page).nth(3)).toHaveAttribute("aria-pressed", "false");
    await page.reload();
    await expect(stops(page).nth(3)).toHaveAttribute("aria-pressed", "false");
  });

  test("shows the same progress on the landing page's contents", async ({ page }) => {
    await page.goto(lessons[0].path);
    await stops(page).nth(0).click();
    await page.goto(BASE);
    const landingStops = page.locator("nav.course-index .track-stop");
    await expect(landingStops).toHaveCount(lessons.length);
    await expect(landingStops.nth(0)).toHaveAttribute("aria-pressed", "true");
    await expect(landingStops.nth(1)).toHaveAttribute("aria-pressed", "false");
  });

  test("still lists every lesson when the browser blocks storage", async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, "localStorage", {
        get() {
          throw new Error("blocked");
        },
      });
    });
    await page.goto(lessons[0].path);
    await expect(stops(page)).toHaveCount(lessons.length);
    await stops(page).nth(0).click();
    await expect(stops(page).nth(0)).toHaveAttribute("aria-pressed", "true");
  });
});

// Every sheet music example, in the lesson or in an exercise, carries a caption describing it.
// The numbering as a reader meets it: lesson after lesson, every example once, from 1, with no gap
// and no number twice. Part 4 follows Lesson 16's six examples (54 to 59), so it runs 60 to 65,
// and Part 5 carries on from it, 66 to 73.
test("numbers every example of the course once, from 1, in lesson order", async ({ page }) => {
  const seen: string[] = [];
  for (const lesson of lessons) {
    await page.goto(lesson.path);
    seen.push(...(await page.locator("article .example-title").allTextContents()).map((t) => t.trim()));
  }
  expect(seen).toEqual(seen.map((_, i) => `Example ${i + 1}`));
  expect(seen.at(-1)).toBe("Example 73");
});

test("captions every sheet music example in the course", async ({ page }) => {
  for (const lesson of lessons) {
    await page.goto(lesson.path);
    const uncaptioned = await page
      .locator("article figure")
      .evaluateAll((figs) =>
        figs
          .filter((f) => !f.querySelector("figcaption")?.textContent?.trim())
          .map((f) => f.querySelector("img")?.getAttribute("src")),
      );
    expect(uncaptioned, lesson.path).toEqual([]);
  }
});

// The sidebar is a dark panel beside the light page, its parts collapsible: the part holding the
// current lesson (Part 1 on the landing page) opens by default and the rest stay folded, so it
// only scrolls when even that cannot fit the window.
test.describe("Block chords course sidebar", () => {
  const luminance = (rgb: string) => {
    const [r, g, b] = rgb.match(/\d+(\.\d+)?/g)!.map(Number);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  for (const [name, path, open] of [
    ["a Part 1 lesson", lessons[3].path, 0],
    ["a Part 2 lesson", lessons[lastOfPart1 + 2].path, 1],
    ["a Part 3 lesson", lessons[lastOfPart2 + 2].path, 2],
    ["a Part 4 lesson", lessons[lastOfPart3 + 2].path, 3],
    ["a Part 5 lesson", lessons[lastOfPart4 + 2].path, 4],
    ["the landing page", BASE, 0],
  ] as const) {
    test(`opens only the part you are in on ${name}`, async ({ page }) => {
      await page.goto(path);
      const toggles = page.locator(`nav.course-index ${PART} > details`);
      await expect(toggles).toHaveCount(parts.length);
      for (let i = 0; i < parts.length; i++) {
        if (i === open) await expect(toggles.nth(i)).toHaveAttribute("open", "");
        else await expect(toggles.nth(i)).not.toHaveAttribute("open");
      }
      // Folded that way it fits the window: no scrollbar of its own.
      const scrolls = await page
        .locator("nav.course-index > details")
        .evaluate((el) => el.scrollHeight > el.clientHeight);
      expect(scrolls).toBe(false);
    });
  }

  test("expands and collapses a part from its heading", async ({ page }) => {
    await page.goto(lessons[0].path);
    // The last part is written too: folded it shows no lesson, unfolded all of them, and nothing
    // in the outline is announced as coming soon.
    const part5 = page.locator(`nav.course-index ${PART}`).nth(4);
    await expect(page.locator("nav.course-index .coming-soon")).toHaveCount(0);
    await expect(part5.locator("details")).not.toHaveAttribute("open");
    await expect(part5.locator(".track-stop").first()).toBeHidden();
    await part5.locator("summary").click();
    await expect(part5.locator("details")).toHaveAttribute("open", "");
    await expect(part5.locator("a").first()).toBeVisible();
    await expect(part5.locator(".track-stop")).toHaveCount(parts[4].lessons.length);
    await part5.locator("summary").click();
    await expect(part5.locator("details")).not.toHaveAttribute("open");

    // A written part unfolds to its lessons, each a link with its own stop.
    const part2 = page.locator(`nav.course-index ${PART}`).nth(1);
    await expect(part2.locator(".track-stop").first()).toBeHidden();
    await part2.locator("summary").click();
    await expect(part2.locator(".track-station a").first()).toBeVisible();
    await expect(part2.locator(".track-stop")).toHaveCount(parts[1].lessons.length);

    const part1 = page.locator(`nav.course-index ${PART}`).nth(0);
    await part1.locator("summary").click();
    await expect(part1.locator(".track-stop").first()).toBeHidden();
  });

  test("keeps a folded written part on the line, filled once all its lessons are done", async ({ page }) => {
    await page.goto(lessons[lastOfPart1 + 1].path);
    const part1 = page.locator(`nav.course-index ${PART}`).nth(0);
    await expect(part1.locator("details")).not.toHaveAttribute("open");
    const station = () =>
      part1
        .locator(".course-part-title")
        .evaluate((el) => {
          const s = getComputedStyle(el, "::before");
          return {
            content: s.content,
            image: s.backgroundImage,
            background: s.backgroundColor,
            border: s.borderTopColor,
          };
        });
    const before = await station();
    expect(before.content).not.toBe("none");
    // Not yet done, the station is a ring with a dot in the middle, not a solid fill.
    expect(before.image).toContain("radial-gradient");

    await page.evaluate(
      (slugs) => localStorage.setItem("jazzjam:block-chords:completed", JSON.stringify(slugs)),
      await part1.locator(".track-station").evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.lesson)),
    );
    await page.reload();
    await expect(part1).toHaveClass(/is-completed/);
    const after = await station();
    expect(after.image).toBe("none");
    expect(after.background).toBe(after.border);
  });

  test("sets the sidebar dark against the light page", async ({ page }) => {
    await page.goto(lessons[0].path);
    const sidebar = await page
      .locator("nav.course-index")
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    const title = await page
      .locator("nav.course-index .course-part-title")
      .first()
      .evaluate((el) => getComputedStyle(el).color);
    const main = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(luminance(sidebar)).toBeLessThan(60);
    expect(luminance(title)).toBeGreaterThan(200);
    expect(luminance(main)).toBeGreaterThan(240);
  });

  test("lines the sidebar's heading up with its contents", async ({ page }) => {
    await page.goto(lessons[0].path);
    const heading = (await page.locator("nav.course-index > details > summary .course-index-heading").boundingBox())!;
    const label = (await page.locator(`nav.course-index ${PART} .course-part-number`).first().boundingBox())!;
    expect(Math.abs(heading.x - label.x)).toBeLessThanOrEqual(1);
  });
});

test.describe("Block chords course header", () => {
  for (const width of [1280, 1440, 1920]) {
    test(`lines the JazzJam logo up with the sidebar at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      for (const path of [BASE, lessons[0].path]) {
        await page.goto(path);
        const logo = (await page.locator(".site-header .site-logo").boundingBox())!;
        const heading = (await page.locator(".course-index-heading").boundingBox())!;
        expect(Math.abs(logo.x - heading.x), path).toBeLessThanOrEqual(1);
      }
    });
  }

  for (const width of [375, 1000]) {
    test(`lines the JazzJam logo up with the page at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      for (const path of [BASE, lessons[0].path]) {
        await page.goto(path);
        const logo = (await page.locator(".site-header .site-logo").boundingBox())!;
        const title = (await page.locator("h1").boundingBox())!;
        expect(Math.abs(logo.x - title.x), path).toBeLessThanOrEqual(1);
      }
    });
  }
});

test.describe("Retired block chords article", () => {
  for (const path of ["/articles/block-chords/", "/articles/block-chords"]) {
    test(`${path} redirects permanently to the course`, async ({ page, request }) => {
      const response = await request.get(path, { maxRedirects: 0 });
      expect(response.status()).toBe(301);
      expect(response.headers()["location"]).toBe(BASE);

      await page.goto(path);
      await expect(page).toHaveURL(new RegExp(`${BASE}$`));
    });
  }
});
