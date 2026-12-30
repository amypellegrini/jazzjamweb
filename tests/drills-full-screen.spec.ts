import { test, expect, type Page } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { openWholeLessons } from "./support/whole-lessons";
import { deliberately } from "./support/deliberately";

// Full screen on the Drills box (amypellegrini/jazzjamweb#148): the box over the whole screen,
// with everything in it on the same two side margins, and back to the lesson where it was. What it
// is like on a desktop, one column with all of it on the screen, is in drills-desktop-full-screen. iPhone browsers have no full screen for a page's
// elements, so everything here has to hold without it, too.
const course = JSON.parse(
  readFileSync(path.join(__dirname, "../src/courses/block-chords/block-chords.11tydata.json"), "utf8"),
);
const LESSON = "/courses/block-chords/building-block-chords/";
const SIZES = [
  { name: "phone", width: 375, height: 667 },
  { name: "phone on its side", width: 667, height: 375 },
  { name: "tablet", width: 820, height: 1180 },
  { name: "desktop", width: 1280, height: 800 },
];

const box = (page: Page) => page.locator("article section.drills:not([data-demo])");
const button = (page: Page, name: string) => box(page).getByRole("button", { name, exact: true });
const native = (page: Page) => page.evaluate(() => document.fullscreenElement?.className ?? null);

/** As on an iPhone: the browser has no full screen to offer. */
const withoutNative = (page: Page) =>
  page.addInitScript(() => {
    delete (Element.prototype as any).requestFullscreen;
  });

async function open(page: Page, url = LESSON) {
  await page.route("https://plausible.io/**", (route) => route.fulfill({ body: "" }));
  await page.goto(url);
  await expect(box(page)).toHaveAttribute("data-state", "idle");
  await scoreLoaded(page);
}

const scoreLoaded = (page: Page) =>
  expect
    .poll(() => box(page).locator(".drills-score img").evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
    .toBeGreaterThan(0);

async function enter(page: Page) {
  await button(page, "Full screen").click();
  await expect(button(page, "Close full screen")).toBeVisible();
}

async function leave(page: Page) {
  await button(page, "Close full screen").click();
  await expect(button(page, "Full screen")).toBeVisible();
}

/** Scrolls the lesson until the box starts this far down the screen, or the lesson ends. */
async function placeBox(page: Page, top: number) {
  await box(page).evaluate(
    (el, y) => window.scrollBy({ top: el.getBoundingClientRect().top - y, behavior: "instant" }),
    top,
  );
  const atEnd = await page.evaluate(() => scrollY + innerHeight >= document.documentElement.scrollHeight - 1);
  if (!atEnd) expect(Math.abs((await box(page).boundingBox())!.y - top)).toBeLessThanOrEqual(1);
}

/** Turns the device. Playwright's own setViewportSize cannot resize a window in full screen. */
async function turn(page: Page, size: { width: number; height: number }) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setDeviceMetricsOverride", { ...size, deviceScaleFactor: 1, mobile: false });
  await expect.poll(() => page.evaluate(() => [innerWidth, innerHeight])).toEqual([size.width, size.height]);
}

const scoreWidth = async (page: Page) => (await box(page).locator(".drills-score img").boundingBox())!.width;

/** The box is the whole screen: its edges are the viewport's and nothing else shows on a grid of points. */
async function expectWholeScreen(page: Page) {
  const seen = () =>
    box(page).evaluate((el) => {
      const r = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      const { innerWidth: w, innerHeight: h } = window;
      let outside = 0;
      for (let i = 0; i <= 10; i++)
        for (let j = 0; j <= 10; j++) {
          const at = document.elementFromPoint(Math.min(w - 1, (w * i) / 10), Math.min(h - 1, (h * j) / 10));
          if (!at || !el.contains(at)) outside++;
        }
      return {
        edges: [r.left, r.top, w - r.right, h - r.bottom].map(Math.round),
        frame: [style.marginTop, style.marginLeft, style.borderTopWidth, style.borderTopLeftRadius],
        outside,
        spills: el.scrollWidth > el.clientWidth,
      };
    });
  await expect
    .poll(seen)
    .toEqual({ edges: [0, 0, 0, 0], frame: ["0px", "0px", "0px", "0px"], outside: 0, spills: false });
}

/**
 * The keys, the sheet music and the audio controls, which are in no box of their own, share one
 * margin (owner, 29-12-2026). The sheet music's white panel starts before it, so the staff has a
 * margin inside it: at the edge of a phone or tablet held upright, bar a scrollbar, and beside the
 * column on a desktop, where the staff may be narrower than the column to keep it on the screen.
 */
async function expectOneMargin(page: Page) {
  const { panel, transport, staff, ...margins } = await box(page).evaluate((el) => {
    const sides = (selector: string) => {
      const r = el.querySelector(selector)!.getBoundingClientRect();
      return [r.left, el.clientWidth - r.right].map(Math.round);
    };
    const { borderTopWidth, paddingTop, backgroundColor } = getComputedStyle(el.querySelector(".drills-transport")!);
    return {
      panel: sides(".drills-panel"),
      transport: [borderTopWidth, paddingTop, backgroundColor],
      keys: sides(".drills-keys"),
      chord: sides(".drills-panel-head"),
      staff: sides(".drills-score img"),
      controls: sides(".drills-controls"),
      progress: sides(".drills-progress"),
    };
  });
  const desktop = page.viewportSize()!.width >= 1280;
  const edge = margins.keys[0] - panel[0];
  expect(Math.abs(edge - 17.6)).toBeLessThanOrEqual(1);
  if (desktop) expect(panel[0]).toBeGreaterThan(200);
  else expect(panel).toEqual([0, 0]);
  expect(Math.abs(panel[0] - panel[1])).toBeLessThanOrEqual(1);
  if (desktop) expect(staff[0]).toBeGreaterThanOrEqual(margins.keys[0]);
  else expect(staff).toEqual(margins.keys);
  expect(Math.abs(staff[0] - staff[1])).toBeLessThanOrEqual(1);
  expect(transport).toEqual(["0px", "0px", "rgba(0, 0, 0, 0)"]);
  expect(margins.keys[0]).toBeGreaterThanOrEqual(16);
  expect(Math.abs(margins.keys[1] - margins.keys[0])).toBeLessThanOrEqual(1);
  for (const [name, sides] of Object.entries(margins)) expect(sides, name).toEqual(margins.keys);
}

test.describe("Drills full screen", () => {
  for (const size of SIZES)
    for (const offered of [true, false])
      test(`fills a ${size.name}, ${offered ? "with" : "without"} the browser's own full screen`, async ({ page }) => {
        await page.setViewportSize(size);
        if (!offered) await withoutNative(page);
        await open(page);
        const inPage = await scoreWidth(page);

        await enter(page);
        await expect.poll(() => native(page)).toBe(offered ? "drills" : null);
        await expectWholeScreen(page);
        await expectOneMargin(page);
        expect(await scoreWidth(page)).toBeGreaterThan(inPage);

        await leave(page);
        expect(await native(page)).toBeNull();
        expect(await scoreWidth(page)).toBe(inPage);
      });

  // The count-in's line is the panel's top edge (#147), so on a phone it runs from one edge of the
  // screen to the other, and its first dot, centred on the line's end, would be cut in half.
  for (const size of [SIZES[0], SIZES[3]])
    test(`shows the count-in whole on a ${size.name}`, async ({ page }) => {
      await page.setViewportSize(size);
      await open(page);
      await enter(page);
      const { line, panel, dots } = await box(page).evaluate((el) => {
        const sides = (part: Element) => [part.getBoundingClientRect().left, el.clientWidth - part.getBoundingClientRect().right];
        return {
          line: sides(el.querySelector(".drills-count-in")!),
          panel: sides(el.querySelector(".drills-panel")!),
          dots: [...el.querySelectorAll(".drills-count-in-stop")].map((dot) => Math.min(...sides(dot))),
        };
      });
      expect(line).toEqual(panel);
      if (size === SIZES[0]) expect(line).toEqual([0, 0]);
      expect(dots).toHaveLength(6);
      for (const room of dots) expect(room).toBeGreaterThanOrEqual(0);
    });

  test("fills a 320px phone, with every control reachable", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await withoutNative(page);
    await open(page);
    const inPage = await scoreWidth(page);
    await enter(page);
    await expectWholeScreen(page);
    await expectOneMargin(page);
    expect(await scoreWidth(page)).toBeGreaterThan(inPage);
    for (const control of await box(page).getByRole("button").all()) {
      await control.scrollIntoViewIfNeeded();
      await expect(control).toBeInViewport({ ratio: 0.99 }); // whole, bar a fraction of a pixel
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
  });

  test("closes back to the lesson where it was, with key, tempo, repeats and mute kept", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await withoutNative(page);
    await open(page);
    await button(page, "Full screen").scrollIntoViewIfNeeded();
    const top = (await box(page).boundingBox())!.y;

    await enter(page);
    await box(page).locator('[data-key="Eb"]').click();
    await button(page, "Faster").click();
    await button(page, "8×").click();
    await button(page, "Piano").click();
    await leave(page);

    expect(Math.abs((await box(page).boundingBox())!.y - top)).toBeLessThanOrEqual(1);
    await expect(button(page, "Full screen")).toBeInViewport();
    await expect(button(page, "Full screen")).toBeFocused();
    await expect(box(page).locator('.drills-keys [aria-pressed="true"]')).toHaveAttribute("data-key", "Eb");
    await expect(box(page).locator(".drills-chord")).toHaveText("E♭6");
    await expect(box(page).locator(".drills-tempo-value")).toHaveText("65");
    await expect(button(page, "8×")).toHaveAttribute("aria-pressed", "true");
    await expect(button(page, "Piano")).toHaveAttribute("aria-pressed", "false");
    await expect(button(page, "Backing")).toHaveAttribute("aria-pressed", "true");
    // The lesson scrolls and answers again.
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page.locator("#listen")).toBeVisible();
    expect(await page.locator("[inert]").count()).toBe(0);
  });

  // Turned while open, the page has another width and height: the same offset may be off the screen.
  for (const offered of [true, false])
    for (const phone of [SIZES[0], { width: 390, height: 844 }, { width: 320, height: 568 }, SIZES[2]]) {
      const upright = { width: phone.width, height: phone.height };
      const onItsSide = { width: phone.height, height: phone.width };
      for (const [from, to] of [[upright, onItsSide], [onItsSide, upright]])
        test(`closes back to the box after turning ${from.width}x${from.height} to ${to.width}x${to.height}, ${offered ? "with" : "without"} the browser's own full screen`, async ({ page }) => {
          if (!offered) await withoutNative(page);
          await page.setViewportSize(from);
          await open(page);
          // Low on the screen (its button just in view), half-way down, and at the top.
          for (const top of [from.height - 90, from.height / 2, 0]) {
            await turn(page, from);
            await placeBox(page, top);
            await enter(page);
            await expect.poll(() => native(page)).toBe(offered ? "drills" : null);
            await turn(page, to);
            await expectWholeScreen(page);
            await leave(page);
            await expect(button(page, "Full screen")).toBeInViewport({ ratio: 1 });
            const { y, height } = (await box(page).boundingBox())!;
            const showing = Math.min(to.height, y + height) - Math.max(0, y);
            // Half the screen, or the whole box where it is shorter than that.
            expect(showing, `opened with the box ${top}px down`).toBeGreaterThanOrEqual(Math.min(to.height / 2, height));
          }
        });
    }

  test("closes to the same place when turned and turned back", async ({ page }) => {
    await withoutNative(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page);
    await placeBox(page, 422);
    await enter(page);
    await page.setViewportSize({ width: 844, height: 390 });
    await expectWholeScreen(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await expectWholeScreen(page);
    await leave(page);
    expect(Math.abs((await box(page).boundingBox())!.y - 422)).toBeLessThanOrEqual(1);
  });

  // A phone browser's address bar comes and goes, which changes the height alone.
  test("closes to the same place when only the height changed", async ({ page }) => {
    await withoutNative(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page);
    await placeBox(page, 422);
    await enter(page);
    await page.setViewportSize({ width: 390, height: 788 });
    await expectWholeScreen(page);
    await leave(page);
    expect(Math.abs((await box(page).boundingBox())!.y - 422)).toBeLessThanOrEqual(1);
  });

  for (const offered of [true, false])
    test(`plays, mutes and assesses ${offered ? "with" : "without"} the browser's own full screen`, async ({ page }) => {
      test.setTimeout(60_000);
      await page.setViewportSize({ width: 375, height: 667 });
      if (!offered) await withoutNative(page);
      await open(page);
      await enter(page);
      await box(page).locator('[data-key="F"]').click();
      while (await button(page, "Faster").isEnabled()) await button(page, "Faster").click();
      await button(page, "Play").click();
      await expect(box(page)).toHaveAttribute("data-block", /^[1-9]$/, { timeout: 20_000 });
      await expect(box(page).locator(".drills-cursor")).toBeVisible();
      // On its block of the staff, margin and all: its place is a share of the staff's own width.
      const off = await box(page).evaluate((el) => {
        const cursor = el.querySelector<HTMLElement>(".drills-cursor")!;
        const band = cursor.getBoundingClientRect();
        const staff = el.querySelector(".drills-score img")!.getBoundingClientRect();
        return band.left + band.width / 2 - (staff.left + (staff.width * parseFloat(cursor.style.left)) / 100);
      });
      expect(Math.abs(off)).toBeLessThan(1);
      await button(page, "Piano").click();
      await expect(button(page, "Piano")).toHaveAttribute("aria-pressed", "false");
      await expect(box(page)).toHaveAttribute("data-state", "assess", { timeout: 30_000 });
      await expectWholeScreen(page);
      await deliberately(page);
      await box(page).locator('[data-assessment="done"]').click();
      await expect(box(page).locator('[data-key="F"]')).toHaveAttribute("aria-label", "F6, done at 240 bpm");
      await leave(page);
      await expect(box(page).locator('[data-key="F"]')).toHaveAttribute("aria-label", "F6, done at 240 bpm");
    });

  test("opens and closes during a run without stopping it", async ({ page }) => {
    await open(page);
    await button(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "playing", { timeout: 15_000 });
    await enter(page);
    await expect(box(page)).toHaveAttribute("data-state", "playing");
    await leave(page);
    await expect(box(page)).toHaveAttribute("data-state", "playing");
    await button(page, "Stop").click();
  });

  test("keeps the keyboard inside the box, and Escape closes it", async ({ page }) => {
    await withoutNative(page);
    await open(page);
    await enter(page);
    // Not even focus reaches the lesson behind it.
    const focused = await page.evaluate(() => {
      const link = document.querySelector<HTMLElement>("a[href]")!;
      link.focus();
      return document.activeElement === link;
    });
    expect(focused).toBe(false);
    await page.keyboard.press("Escape");
    await expect(button(page, "Full screen")).toBeVisible();
    expect(await page.locator("[inert]").count()).toBe(0);
  });

  test("closes when the browser leaves its own full screen", async ({ page }) => {
    await open(page);
    await enter(page);
    await expect.poll(() => native(page)).toBe("drills");
    // What Escape, or Back on Android, does in a browser's full screen.
    await page.evaluate(() => document.exitFullscreen());
    await expect(button(page, "Full screen")).toBeVisible();
    await expect(box(page)).toHaveCSS("position", "static");
  });

  test("fills the screen when the browser refuses its own full screen", async ({ page }) => {
    await page.addInitScript(() => {
      Element.prototype.requestFullscreen = () => Promise.reject(new TypeError("refused"));
    });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await open(page);
    await enter(page);
    await expectWholeScreen(page);
    await leave(page);
    expect(errors).toEqual([]);
  });

  test("is offered on the introduction's drill, and not on its self-assessment example", async ({ page }) => {
    await open(page, "/courses/block-chords/how-to-use-this-course/");
    await expect(page.locator(".drills[data-demo]").getByRole("button", { name: "Full screen" })).toHaveCount(0);
    await enter(page);
    await expectWholeScreen(page);
    await leave(page);
  });
});

test.describe("Drills full screen on every exercise", () => {
  test.beforeEach(({ page }) => openWholeLessons(page));

  for (const exercise of course.exercises) {
    const lesson = course.lessons.find((l: { slug: string }) => l.slug === exercise.lesson);
    const score = exercise.id.replace("block-chords/", "");
    test(`Exercise ${exercise.number}: ${lesson.title}`, async ({ page }) => {
      // Not rendered yet: the Render Assets workflow does it once the exercise is pushed.
      test.skip(
        !process.env.CI && !existsSync(path.join(__dirname, "../src/assets/courses/block-chords/drills", score)),
        "its drill scores are not rendered yet",
      );
      for (const size of [SIZES[0], SIZES[3]]) {
        await page.setViewportSize(size);
        await open(page, lesson.url);
        const inPage = await scoreWidth(page);
        await enter(page);
        await expectWholeScreen(page);
        await expectOneMargin(page);
        expect(await scoreWidth(page)).toBeGreaterThan(inPage);
        await leave(page);
      }
    });
  }
});
