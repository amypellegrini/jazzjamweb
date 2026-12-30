import { test, expect, type Page } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { deliberately } from "./support/deliberately";
import { column, expectAllOnScreen, fitted } from "./support/drills-column";
import { openWholeLessons } from "./support/whole-lessons";

// "Everything stays inside the screen on desktop: when a drill is full screen on desktop there are
// no scroll bars, and all content is visible and well proportioned, in a vertical column with
// margins on the sides, not stretched out of proportion." (amypellegrini/jazzjamweb#148, owner,
// 30-12-2026.) And the sheet music is still larger there than in the lesson.
const course = JSON.parse(
  readFileSync(path.join(__dirname, "../src/courses/block-chords/block-chords.11tydata.json"), "utf8"),
);
const lessonOf = (score: string) => {
  const { lesson } = course.exercises.find((e: { id: string }) => e.id === `block-chords/${score}`);
  return course.lessons.find((l: { slug: string }) => l.slug === lesson).url;
};
const ONE_LINE = lessonOf("c6-positions");
// The course's tallest sheet music, in F.
const TALLEST = lessonOf("exercise-progression-descending-chord-tones");
const DESKTOPS = [[1280, 720], [1366, 768], [1280, 800], [1440, 900], [1536, 864], [1920, 1080], [2560, 1440]];

const box = (page: Page) => page.locator("article section.drills:not([data-demo])");
const button = (page: Page, name: string) => box(page).getByRole("button", { name, exact: true });
const key = (page: Page, name: string) => box(page).locator(`.drills-keys [data-key="${name}"]`);
const staff = (page: Page) => box(page).locator(".drills-score img");

async function drawn(page: Page, name?: string) {
  if (name) await expect(staff(page)).toHaveAttribute("src", new RegExp(`/${name}\\.svg$`));
  await expect.poll(() => staff(page).evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
  await expect(box(page).locator(".keyboard svg")).toBeVisible();
}

/** Opens the drill in full screen, and gives the width its sheet music had in the lesson. */
async function enter(page: Page, url: string) {
  await page.route("https://plausible.io/**", (route) => route.fulfill({ body: "" }));
  await openWholeLessons(page);
  await page.goto(url);
  await drawn(page);
  const inLesson = (await staff(page).boundingBox())!.width;
  await button(page, "Full screen").click();
  await expect(button(page, "Close full screen")).toBeVisible();
  return inLesson;
}

const pick = async (page: Page, name: string) => {
  await key(page, name).click();
  await drawn(page, name);
};

/** Runs the audio's clock this many times as fast; it can be changed on the way. */
const pace = (page: Page) =>
  page.addInitScript(() => {
    const clock = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, "currentTime")!;
    let last = 0;
    let at = 0;
    (window as any).pace = 1;
    Object.defineProperty(BaseAudioContext.prototype, "currentTime", {
      ...clock,
      get() {
        const now = clock.get!.call(this);
        at += (now - last) * (window as any).pace;
        last = now;
        return at;
      },
    });
  });
const setPace = (page: Page, to: number) => page.evaluate((to) => ((window as any).pace = to), to);

/** The size of the window, in the browser's full screen too, where Playwright cannot set it. */
async function resize(page: Page, width: number, height: number) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  await expect.poll(() => page.evaluate(() => [innerWidth, innerHeight])).toEqual([width, height]);
  await fitted(page);
}

/** As the live site is: with a render service, whose stand-in line under the controls goes. */
async function withService(page: Page, url: string) {
  await page.route("https://render.example/**", (route) => route.abort());
  await page.route(`**${url}`, async (route) => {
    const response = await route.fetch();
    const body = (await response.text())
      .replace(/"endpoint":(?:null|"[^"]*")/g, '"endpoint":"https://render.example"')
      .replace(/<div class="drills-standin">[^<]*<\/div>/g, "");
    await route.fulfill({ response, body });
  });
}

test.describe("Drills full screen on desktop", () => {
  for (const [width, height] of DESKTOPS)
    for (const [name, url, keyName] of [["one line", ONE_LINE, "Eb"], ["the tallest", TALLEST, "F"]])
      test(`keeps ${name} on a ${width}x${height} screen, from Play to the answer`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await pace(page);
        const inLesson = await enter(page, url);
        const home = await expectAllOnScreen(page);
        expect(home.staff).toBeGreaterThan(inLesson);
        // A column, with the rest of the screen at its sides.
        expect(home.panel[0]).toBeGreaterThan(width * 0.15);

        await pick(page, keyName);
        const idle = await expectAllOnScreen(page);
        expect(idle.staff).toBeGreaterThan(inLesson);
        const same = async () => {
          const now = await expectAllOnScreen(page);
          expect([now.staff, now.staffSides, now.sides]).toEqual([idle.staff, idle.staffSides, idle.sides]);
        };

        // Nothing changes size or place from one state to the next.
        await button(page, "Play").click();
        await expect(box(page)).toHaveAttribute("data-state", "playing", { timeout: 15_000 });
        await expect(box(page).locator(".drills-status")).toHaveText("Count-in");
        await same();
        await setPace(page, 4);
        await expect(box(page)).toHaveAttribute("data-block", /^[1-9]/, { timeout: 15_000 });
        await setPace(page, 0.001);
        await same();
        const off = await box(page).evaluate((el) => {
          const cursor = el.querySelector<HTMLElement>(".drills-cursor")!;
          const band = cursor.getBoundingClientRect();
          const music = el.querySelector(".drills-score img")!.getBoundingClientRect();
          return band.left + band.width / 2 - (music.left + (music.width * parseFloat(cursor.style.left)) / 100);
        });
        expect(Math.abs(off)).toBeLessThan(1);

        await setPace(page, 60);
        await expect(box(page)).toHaveAttribute("data-state", "assess", { timeout: 30_000 });
        await same();
        await expect(box(page).locator(".drills-controls")).toBeHidden();
        await deliberately(page);
        await box(page).locator('[data-assessment="done"]').click();
        await expect(box(page)).toHaveAttribute("data-state", "idle");
        await expect(box(page).locator(".drills-assess")).toBeHidden();
        await same();
      });

  test("keeps the wait for the audio and an error on the screen", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await withService(page, TALLEST);
    let fail = () => {};
    await page.route("https://render.example/**", async (route) => {
      await new Promise<void>((done) => (fail = done));
      await route.abort();
    });
    const inLesson = await enter(page, TALLEST);
    await pick(page, "F");
    const idle = await expectAllOnScreen(page);
    expect(idle.staff).toBeGreaterThan(inLesson);
    await expect(box(page).locator(".drills-standin")).toHaveCount(0);

    await button(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "loading");
    expect((await expectAllOnScreen(page)).staff).toBe(idle.staff);
    await page.waitForTimeout(100);
    fail();
    await expect(box(page).getByRole("alert")).toBeVisible();
    expect((await expectAllOnScreen(page)).staff).toBe(idle.staff);
  });

  test("keeps the introduction's drill on the screen", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    const inLesson = await enter(page, "/courses/block-chords/how-to-use-this-course/");
    expect((await expectAllOnScreen(page)).staff).toBeGreaterThan(inLesson);
  });

  for (const [width, height] of [[1180, 820], [1024, 768], [820, 1180], [768, 1024]])
    test(`keeps the tallest on a ${width}x${height} tablet`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      const inLesson = await enter(page, TALLEST);
      await pick(page, "F");
      expect((await expectAllOnScreen(page)).staff).toBeGreaterThan(inLesson);
    });

  test("fits again when the window is resized, with the run going on", async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await pace(page);
    await enter(page, TALLEST);
    await pick(page, "F");
    await button(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "playing", { timeout: 15_000 });
    const SIZES = [[1280, 720], [1440, 900], [1024, 768], [1920, 1080]];
    for (const [width, height] of SIZES) {
      await resize(page, width, height);
      await expectAllOnScreen(page);
      await expect(box(page)).toHaveAttribute("data-state", "playing");
    }
    await setPace(page, 60);
    await expect(box(page)).toHaveAttribute("data-state", "assess", { timeout: 30_000 });
    for (const [width, height] of SIZES) {
      await resize(page, width, height);
      await expectAllOnScreen(page);
      await expect(box(page).locator(".drills-assess")).toBeVisible();
    }
    // Back in the lesson, nothing of the fit is left.
    await button(page, "Close full screen").click();
    await expect(button(page, "Full screen")).toBeVisible();
    await expect(box(page).locator(".drills-score")).not.toHaveAttribute("style", /width/);
  });

  // A window where the browser refuses its own full screen can be shorter than any screen.
  test("scrolls in a window too short for it, with everything within reach", async ({ page }) => {
    await page.addInitScript(() => {
      Element.prototype.requestFullscreen = () => Promise.reject(new TypeError("refused"));
    });
    await page.setViewportSize({ width: 1280, height: 500 });
    await enter(page, TALLEST);
    await fitted(page);
    const seen = await column(page);
    expect(seen.scrolls[0]).toBeGreaterThan(0);
    expect(seen.scrolls[1]).toBe(0);
    for (const control of await box(page).getByRole("button").all()) {
      await control.scrollIntoViewIfNeeded();
      await expect(control).toBeInViewport({ ratio: 0.99 });
    }
    await staff(page).scrollIntoViewIfNeeded();
    expect((await staff(page).boundingBox())!.width).toBeGreaterThan(400);
  });
});

test.describe("Drills full screen on desktop, every exercise in every key", () => {
  for (const exercise of course.exercises)
    test(`Exercise ${exercise.number}`, async ({ page }) => {
      const score = exercise.id.replace("block-chords/", "");
      test.skip(
        !process.env.CI && !existsSync(path.join(__dirname, "../src/assets/courses/block-chords/drills", score)),
        "its drill scores are not rendered yet",
      );
      await page.setViewportSize({ width: 1280, height: 720 });
      const inLesson = await enter(page, lessonOf(score));
      for (const name of course.drills.keys) {
        await pick(page, name);
        const seen = await expectAllOnScreen(page);
        expect(seen.staff, name).toBeGreaterThan(inLesson);
      }
    });
});
