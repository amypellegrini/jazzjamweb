import { test, expect, type Page } from "@playwright/test";

// Stepping through a drill's chords without playing it (amypellegrini/jazzjamweb#146). In depth on
// Exercise 1 and on a score of two lines; tests/drills-every-lesson.spec.ts steps in every lesson's
// box, and unit/drills/stepper.test.mjs goes through every chord of every drill in every key.
const LESSON = "/courses/block-chords/building-block-chords/";
const TWO_LINES = "/courses/block-chords/two-five-one-block-chords/";
const DRILLS = "/assets/courses/block-chords/drills/";
const C6 = `${DRILLS}c6-positions/`;

const box = (page: Page) => page.locator("article section.drills");
const button = (page: Page, name: string) => box(page).getByRole("button", { name, exact: true });
const next = (page: Page) => button(page, "Next chord");
const previous = (page: Page) => button(page, "Previous chord");
const cursor = (page: Page) => box(page).locator(".drills-cursor");
const at = (page: Page) => box(page).locator(".drills-chord-at");

type Sound = { offset: number; seconds: number };
/** Records every sound the page starts: a chord is a cut of a stem, with where it starts in it. */
async function open(page: Page, lesson = LESSON) {
  await page.addInitScript(() => {
    const sounds: any[] = ((window as any).sounds = []);
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (when?: number, offset?: number, seconds?: number) {
      sounds.push({ offset, seconds });
      return seconds === undefined ? start.call(this, when) : start.call(this, when, offset, seconds);
    };
  });
  await page.goto(lesson);
  await expect(box(page)).toHaveAttribute("data-state", "idle");
  await expect(box(page).locator(".keyboard svg")).toBeVisible();
}
const sounds = (page: Page): Promise<Sound[]> => page.evaluate(() => (window as any).sounds);

const files = async (page: Page, base: string) => ({
  positions: (await (await page.request.get(`${base}.cursor.json`)).json()) as { x: number; top?: number; bottom?: number }[],
  chords: (await (await page.request.get(`${base}.keys.json`)).json()).chords as number[][],
});
const lit = (page: Page) =>
  box(page)
    .locator(".keyboard rect")
    .evaluateAll((all) => all.flatMap((r, i) => (r.classList.contains("sounding") ? [i] : [])));

/** Chord `i` is the one marked on the sheet, lit on the keyboard and named. */
async function selected(page: Page, { positions, chords }: Awaited<ReturnType<typeof files>>, i: number) {
  await expect(at(page)).toHaveText(`Step ${i + 1} of ${positions.length}`);
  await expect(cursor(page)).toBeVisible();
  expect(await cursor(page).evaluate((el) => parseFloat(el.style.left))).toBe(positions[i].x);
  await expect.poll(() => lit(page)).toEqual([...chords[i]].sort((a, b) => a - b));
}
async function nothingSelected(page: Page) {
  await expect(at(page)).toHaveText("Chord by chord");
  await expect(cursor(page)).toBeHidden();
  expect(await lit(page)).toEqual([]);
}

/** Where chord `i` is on the page. */
async function pointOf(page: Page, { x, top = 0, bottom = 100 }: { x: number; top?: number; bottom?: number }) {
  await box(page).locator(".drills-score").scrollIntoViewIfNeeded();
  const sheet = (await box(page).locator(".drills-score img").boundingBox())!;
  return { x: sheet.x + (sheet.width * x) / 100, y: sheet.y + (sheet.height * (top + bottom)) / 200 };
}

test("the controls step one chord at a time, each marked, lit and sounded once", async ({ page }) => {
  await open(page);
  const drill = await files(page, `${C6}C`);
  const last = drill.positions.length - 1;
  await nothingSelected(page);
  await expect(previous(page)).toHaveAttribute("aria-disabled", "true");

  for (let i = 0; i <= last; i++) {
    await next(page).click();
    await selected(page, drill, i);
    await expect.poll(async () => (await sounds(page)).length).toBe(i + 1);
  }
  // Each its own part of the piano, in order, and long enough to hear.
  const heard = await sounds(page);
  for (const [i, { offset, seconds }] of heard.entries()) {
    if (i) expect(offset).toBeGreaterThan(heard[i - 1].offset);
    expect(seconds).toBeGreaterThan(0.4);
  }

  // At the last chord there is no further to go, nothing sounds again, and the focus stays.
  await expect(next(page)).toHaveAttribute("aria-disabled", "true");
  await next(page).click({ force: true });
  await expect(next(page)).toBeFocused();
  await selected(page, drill, last);
  await previous(page).click();
  await selected(page, drill, last - 1);
  await expect.poll(async () => (await sounds(page)).length).toBe(last + 2);
  expect((await sounds(page)).at(-1)).toEqual(heard[last - 1]);
  await expect(box(page)).toHaveAttribute("data-state", "idle");
});

test("a click on a chord selects it, on the line it is on, and the arrow keys go on from there", async ({ page }) => {
  await open(page, TWO_LINES);
  const drill = await files(page, `${DRILLS}exercise-progression-chord-tones/C`);
  const lower = drill.positions.findIndex(({ top }) => top! > 50);
  for (const i of [lower + 1, 1, drill.positions.length - 1, 3]) {
    const { x, y } = await pointOf(page, drill.positions[i]);
    await page.mouse.click(x, y);
    await selected(page, drill, i);
  }
  await page.keyboard.press("ArrowRight");
  await selected(page, drill, 4);
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await selected(page, drill, 2);
  // Clicked again, it sounds again.
  const { x, y } = await pointOf(page, drill.positions[2]);
  await expect(box(page)).not.toHaveAttribute("data-chord-loading");
  const before = (await sounds(page)).length;
  await page.mouse.click(x, y);
  await expect.poll(async () => (await sounds(page)).length).toBe(before + 1);
  await selected(page, drill, 2);
});

test("steps by keyboard alone, and says where it is", async ({ page }) => {
  await open(page);
  const drill = await files(page, `${C6}C`);
  await next(page).focus();
  await page.keyboard.press("Enter");
  await selected(page, drill, 0);
  await page.keyboard.press("Space");
  await selected(page, drill, 1);
  await page.keyboard.press("Shift+Tab");
  await expect(previous(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await selected(page, drill, 0);
  await expect(previous(page)).toBeFocused();
  await expect(box(page).getByRole("group", { name: "Step through the chords" }).locator("[aria-live=polite]")).toContainText("Step 1 of 9");
});

test("steps in another key, from its first chord", async ({ page }) => {
  await open(page);
  await next(page).click();
  await next(page).click();
  await button(page, "E♭6, not started").click();
  await nothingSelected(page);
  // At once, whether the key's files have arrived or not.
  await next(page).click();
  await next(page).click();
  const drill = await files(page, `${C6}Eb`);
  await selected(page, drill, 1);
  const { x, y } = await pointOf(page, drill.positions[6]);
  await page.mouse.click(x, y);
  await selected(page, drill, 6);
});

test("is locked while the drill plays, which clears the chord, and is back when it stops", async ({ page }) => {
  await open(page);
  const drill = await files(page, `${C6}C`);
  await next(page).click();
  await selected(page, drill, 0);
  await button(page, "Play").click();
  await expect(next(page)).toBeDisabled();
  await expect(previous(page)).toBeDisabled();
  await expect(cursor(page)).toBeHidden();
  await expect(box(page)).toHaveAttribute("data-state", "playing", { timeout: 15_000 });
  const during = (await sounds(page)).length;
  const { x, y } = await pointOf(page, drill.positions[4]);
  await page.mouse.click(x, y);
  await page.keyboard.press("ArrowRight");
  await nothingSelected(page); // still counting in
  expect((await sounds(page)).length).toBe(during);
  await button(page, "Stop").click();
  await next(page).click();
  await selected(page, drill, 0);
});

test("with Piano off a chord is marked and lit, and stays silent", async ({ page }) => {
  await open(page);
  const drill = await files(page, `${C6}C`);
  await button(page, "Piano").click();
  await next(page).click();
  await selected(page, drill, 0);
  await button(page, "Piano").click();
  await next(page).click();
  await selected(page, drill, 1);
  await expect.poll(async () => (await sounds(page)).length).toBe(1);
});

test("an example that starts playing silences a chord, and a chord pauses it", async ({ page }) => {
  await open(page);
  await next(page).click();
  await expect.poll(async () => (await sounds(page)).length).toBe(1);
  const example = page.locator("article audio").first();
  await example.evaluate((audio: HTMLAudioElement) => void audio.play().catch(() => {}));
  await next(page).click();
  await expect.poll(() => example.evaluate((audio: HTMLAudioElement) => audio.paused)).toBe(true);
});

test("on a desktop the controls stand beside the keyboard, in every key, and take no height", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page, TWO_LINES); // among its keys are the widest keyboards of the course, 21 white keys
  let widest = 0;
  for (const key of await box(page).locator(".drills-keys button").all()) {
    await key.click();
    const { positions } = await files(page, `${DRILLS}exercise-progression-chord-tones/${await key.getAttribute("data-key")}`);
    await next(page).click();
    await expect(at(page)).toHaveText(`Step 1 of ${positions.length}`);
    await expect(box(page).locator(".keyboard rect.sounding").first()).toBeAttached();
    const seen = await box(page).evaluate((el) => {
      const rect = (selector: string) => el.querySelector(selector)!.getBoundingClientRect();
      const [back, forward] = [rect('[data-chord-step="-1"]'), rect('[data-chord-step="1"]')];
      const [chart, panel] = [rect(".keyboard svg"), rect(".drills-panel")];
      return {
        width: chart.width,
        beside: back.right <= chart.left && forward.left >= chart.right,
        inside: back.left >= panel.left && forward.right <= panel.right,
        level: Math.abs(back.top + back.height / 2 - (chart.top + chart.height / 2)),
        height: Math.min(back.height, forward.height),
        under: panel.bottom - chart.bottom,
        wordsOverScore: rect(".drills-chord-at").bottom - rect(".drills-score").top,
      };
    });
    widest = Math.max(widest, seen.width);
    expect(seen).toMatchObject({ beside: true, inside: true });
    expect(seen.level).toBeLessThan(6);
    expect(seen.height).toBeGreaterThanOrEqual(44);
    expect(seen.under).toBeLessThan(24);
    expect(seen.wordsOverScore).toBeLessThanOrEqual(1);
  }
  expect(widest).toBeGreaterThan(480);
});

test.describe("on a phone", () => {
  test.use({ hasTouch: true, isMobile: true });

  for (const [lesson, base, width] of [
    [LESSON, `${C6}C`, 390],
    [LESSON, `${C6}C`, 320],
    [TWO_LINES, `${DRILLS}exercise-progression-chord-tones/C`, 360],
  ] as const)
    test(`taps on a chord and on the controls both work, ${width}px wide: ${lesson}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 780 });
      await open(page, lesson);
      const drill = await files(page, base);
      const height = () => box(page).evaluate((el) => el.getBoundingClientRect().height);
      const before = await height();
      const { x, y } = await pointOf(page, drill.positions[5]);
      await page.touchscreen.tap(x, y);
      await selected(page, drill, 5);
      await next(page).tap();
      await selected(page, drill, 6);
      await previous(page).tap();
      await selected(page, drill, 5);
      for (const control of [next(page), previous(page)]) {
        const target = (await control.boundingBox())!;
        expect(target.height).toBeGreaterThanOrEqual(44);
        expect(target.width).toBeGreaterThanOrEqual(44);
      }
      // Selecting moves nothing, and nothing spills sideways.
      expect(await height()).toBe(before);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });
});

// The box as it is built with DRILLS_RENDER_URL set, its endpoint served by the test.
const ENDPOINT = "https://render.test/v1";
async function openAgainstEndpoint(page: Page, answer: (n: number) => Promise<number> | number) {
  const asked: URLSearchParams[] = [];
  const cors = { "Access-Control-Allow-Origin": "*" };
  await page.route(`**${LESSON}`, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace('"endpoint":""', `"endpoint":"${ENDPOINT}"`) });
  });
  await page.route("https://render.test/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/drills/events")) return route.fulfill({ status: 204, headers: cors });
    if (!url.pathname.endsWith("/drills/render")) {
      const wav = Buffer.alloc(44 + 20 * 8000, 128);
      wav.write("RIFF", 0);
      wav.writeUInt32LE(wav.length - 8, 4);
      wav.write("WAVEfmt ", 8);
      wav.writeUInt32LE(16, 16);
      wav.writeUInt16LE(1, 20);
      wav.writeUInt16LE(1, 22);
      wav.writeUInt32LE(8000, 24);
      wav.writeUInt32LE(8000, 28);
      wav.writeUInt16LE(1, 32);
      wav.writeUInt16LE(8, 34);
      wav.write("data", 36);
      wav.writeUInt32LE(wav.length - 44, 40);
      return route.fulfill({ body: wav, contentType: "audio/wav", headers: cors });
    }
    asked.push(url.searchParams);
    const status = await answer(asked.length);
    const body = {
      ...Object.fromEntries(url.searchParams),
      countInBeats: 8,
      durationSeconds: 19,
      stems: { piano: "/piano.wav", backing: "/backing.wav" },
      blocks: Array.from({ length: 9 }, (_, index) => ({ repeat: 0, index, startSeconds: 10 + index })),
    };
    await route.fulfill({ status, json: status === 200 ? body : { error: "busy" }, headers: cors });
  });
  await open(page);
  return asked;
}

test("while the audio is on its way the chords can be stepped, and only the last one sounds", async ({ page }) => {
  let release = () => {};
  const held = new Promise<number>((done) => (release = () => done(200)));
  const asked = await openAgainstEndpoint(page, () => held);
  const drill = await files(page, `${C6}C`);
  for (let i = 0; i < 4; i++) await next(page).click();
  await selected(page, drill, 3);
  await expect(box(page).locator(".drills-chord-spinner")).toBeVisible();
  expect(await sounds(page)).toEqual([]);
  release();
  await expect.poll(() => sounds(page)).toEqual([{ offset: 13, seconds: 1 }]);
  await expect(box(page).locator(".drills-chord-spinner")).toBeHidden();
  // One render for the key, the slowest, once through.
  expect(asked.map((q) => Object.fromEntries(q))).toEqual([{ score: `${C6}C.musicxml`, tempo: "40", repeats: "1" }]);
});

test("a sound that cannot be had is said once, and the next chord asks again", async ({ page }) => {
  const asked = await openAgainstEndpoint(page, (n) => (n === 1 ? 503 : 200));
  const drill = await files(page, `${C6}C`);
  await next(page).click();
  const error = box(page).locator(".drills-error");
  await expect(error).toHaveText("The sound of this chord could not be loaded. Please try again.");
  await selected(page, drill, 0);
  await next(page).click();
  await expect(error).toBeHidden();
  await selected(page, drill, 1);
  await expect.poll(() => sounds(page)).toEqual([{ offset: 11, seconds: 1 }]);
  expect(asked).toHaveLength(2);
});

test("leaving the page gives up a chord's audio, with no error to come back to", async ({ page }) => {
  let fail = () => {};
  const held = new Promise<number>((done) => (fail = () => done(503)));
  await openAgainstEndpoint(page, () => held);
  await next(page).click();
  await expect(box(page).locator(".drills-chord-spinner")).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await expect(box(page).locator(".drills-chord-spinner")).toBeHidden();
  const answered = page.waitForResponse("https://render.test/**/drills/render*");
  fail();
  await (await answered).finished();
  await page.waitForTimeout(300);
  await expect(box(page).locator(".drills-error")).toBeHidden();
});

test("Play while a chord's audio is on its way: the chord never sounds over the drill", async ({ page }) => {
  let release = () => {};
  const held = new Promise<number>((done) => (release = () => done(200)));
  await openAgainstEndpoint(page, (n) => (n === 1 ? held : 200));
  await next(page).click();
  await button(page, "Play").click();
  await expect(box(page)).toHaveAttribute("data-state", "playing", { timeout: 15_000 });
  release();
  await page.waitForTimeout(500);
  expect((await sounds(page)).filter(({ seconds }) => seconds !== undefined)).toEqual([]);
  await button(page, "Stop").click();
});
