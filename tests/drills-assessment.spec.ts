import { test, expect, type Page, type BrowserContext } from "@playwright/test";
import { openWholeLessons } from "./support/whole-lessons";

// Recording proficiency (amypellegrini/jazzjamweb#118): after a run of four or more completed
// repeats the Drills box asks the student how it went, and the key shows its latest answer in
// colour. The site under test plays the stand-in render (src/assets/js/drills/standin.mjs); at
// 240 bpm a pass of the exercise takes three seconds. The signed-in tests run against the auth
// harness (tests/support/auth-harness.mjs): the real Worker in front of a fake Supabase.
const LESSON = "/courses/block-chords/building-block-chords/";
const AUTH_ORIGIN = `http://localhost:${process.env.PLAYWRIGHT_AUTH_PORT ?? 8788}`;
const FAKE = `${AUTH_ORIGIN}/__fake-supabase`;
const QUESTION = (tempo: number) =>
  `Were you able to play at least 4 reps at ${tempo} bpm without committing mistakes?`;
// The owner's wording, verbatim (sign-off 17-12-2026), in the order done / progress / attempted.
const YES = "Yes, I can play at least 4 reps without mistakes";
const ALMOST = "Almost, I had a few mistakes (I need more reps)";
const CANT = "I can't play this exercise (too difficult)";
const ANSWERS = [YES, ALMOST, CANT];

const box = (page: Page) => page.locator("article section.drills");
const button = (page: Page, name: string) => box(page).getByRole("button", { name, exact: true });
const key = (page: Page, name: string) => box(page).locator(`.drills-keys button[data-key="${name}"]`);
const question = (page: Page) => box(page).locator(".drills-assess");

async function open(page: Page, path = LESSON) {
  await page.route("https://plausible.io/**", (route) => route.fulfill({ body: "" }));
  await page.goto(path);
  await expect(box(page)).toHaveAttribute("data-state", "idle");
}

/** 240 bpm, the fastest drill, with the given repeats. */
async function fastest(page: Page, repeats: string) {
  while (await button(page, "Faster").isEnabled()) await button(page, "Faster").click();
  await expect(box(page).locator(".drills-tempo-value")).toHaveText("240");
  await button(page, repeats).click();
}

/** Plays four repeats at 240 bpm in the given key, to the end. */
async function playFour(page: Page, keyName: string) {
  await key(page, keyName).click();
  await fastest(page, "4×");
  await button(page, "Play").click();
  await expect(box(page)).toHaveAttribute("data-state", "assess", { timeout: 30_000 });
}

// Signs the browser in the way a finished sign-in leaves it: the Worker's two cookies.
async function seedSession(context: BrowserContext, email: string) {
  const response = await context.request.post(`${FAKE}/__control/sessions`, { data: { email } });
  const session = await response.json();
  await context.addCookies([
    { name: "jj_at", value: session.access_token, url: AUTH_ORIGIN, httpOnly: true, secure: true, sameSite: "Lax" },
    { name: "jj_rt", value: session.refresh_token, url: AUTH_ORIGIN, httpOnly: true, secure: true, sameSite: "Lax" },
  ]);
}

test.describe("Drills self-assessment", () => {
  test.describe.configure({ timeout: 60_000 });

  test("asks about the run's tempo, with exactly three answers, after four completed repeats", async ({ page }) => {
    await open(page);
    await expect(question(page)).toBeHidden();
    await playFour(page, "Eb");

    await expect(question(page)).toBeVisible();
    await expect(question(page).locator(".drills-assess-question")).toHaveText(QUESTION(240));
    await expect(question(page).getByRole("button")).toHaveText(ANSWERS);
  });

  test("fits its answers on a 320px phone", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 844 });
    await open(page);
    await playFour(page, "C");
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
    const frame = (await box(page).boundingBox())!;
    for (const answer of await question(page).getByRole("button").all()) {
      const r = (await answer.boundingBox())!;
      expect(r.x).toBeGreaterThanOrEqual(frame.x);
      expect(r.x + r.width).toBeLessThanOrEqual(frame.x + frame.width);
      expect(r.height).toBeGreaterThanOrEqual(44);
    }
  });

  test("locks the keys until the student answers, and shows no other control", async ({ page }) => {
    await open(page);
    await playFour(page, "C");
    for (const control of await box(page).locator(".drills-keys button").all()) await expect(control).toBeDisabled();
    await expect(box(page).locator("button:enabled:visible")).toHaveCount(ANSWERS.length + 1); // and Full screen

    await question(page).getByRole("button", { name: YES, exact: true }).click();
    await expect(box(page)).toHaveAttribute("data-state", "idle");
    await expect(question(page)).toBeHidden();
    for (const control of ["Play", "Slower", "4×", "Piano", "Backing"]) await expect(button(page, control)).toBeEnabled();
  });

  test("asks after a run stopped once four repeats were complete", async ({ page }) => {
    await open(page);
    await fastest(page, "8×");
    await button(page, "Play").click();
    await expect(box(page).locator(".drills-status")).toHaveText("Repeat 5 of 8", { timeout: 30_000 });
    await button(page, "Stop").click();
    await expect(box(page)).toHaveAttribute("data-state", "assess");
    await expect(question(page).locator(".drills-assess-question")).toHaveText(QUESTION(240));
  });

  test("does not ask after a run of fewer than four completed repeats", async ({ page }) => {
    await open(page);
    await fastest(page, "1×");
    await button(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "playing");
    await expect(box(page)).toHaveAttribute("data-state", "idle", { timeout: 15_000 });
    await expect(question(page)).toBeHidden();

    // Nor after eight repeats stopped during the fourth.
    await button(page, "8×").click();
    await button(page, "Play").click();
    await expect(box(page).locator(".drills-status")).toHaveText("Repeat 4 of 8", { timeout: 30_000 });
    await button(page, "Stop").click();
    await expect(box(page)).toHaveAttribute("data-state", "idle");
    await expect(question(page)).toBeHidden();
  });

  test("colours the key with its answer, and a new answer replaces it", async ({ page }) => {
    await open(page);
    await expect(key(page, "Eb")).toHaveAttribute("aria-label", "E♭6, not started");

    await playFour(page, "Eb");
    await question(page).getByRole("button", { name: YES, exact: true }).click();
    await expect(key(page, "Eb")).toHaveAttribute("data-status", "done");
    await expect(key(page, "Eb")).toHaveAttribute("aria-label", "E♭6, done at 240 bpm");
    await expect(key(page, "Eb").locator(".drills-key-tempo")).toHaveText("✓ 240");
    // #4C2F96 fill, white text.
    await expect(key(page, "Eb")).toHaveCSS("background-color", "rgb(76, 47, 150)");
    await expect(key(page, "Eb")).toHaveCSS("color", "rgb(255, 255, 255)");
    await expect(key(page, "C")).toHaveAttribute("aria-label", "C6, not started");

    await playFour(page, "Eb");
    await question(page).getByRole("button", { name: CANT, exact: true }).click();
    await expect(key(page, "Eb")).toHaveAttribute("data-status", "attempted");
    await expect(key(page, "Eb")).toHaveAttribute("aria-label", "E♭6, attempted at 240 bpm");
    await expect(key(page, "Eb").locator(".drills-key-tempo")).toHaveText("↓ 240");
    await expect(key(page, "Eb")).toHaveCSS("background-color", "rgb(251, 233, 200)");

    await playFour(page, "Eb");
    await question(page).getByRole("button", { name: ALMOST, exact: true }).click();
    await expect(key(page, "Eb")).toHaveAttribute("data-status", "progress");
    await expect(key(page, "Eb")).toHaveAttribute("aria-label", "E♭6, in progress at 240 bpm");
    await expect(key(page, "Eb").locator(".drills-key-tempo")).toHaveText("240");
    await expect(key(page, "Eb")).toHaveCSS("background-color", "rgb(220, 210, 245)");
  });

  test("explains the colours in a legend under the keys", async ({ page }) => {
    await open(page);
    const legend = box(page).locator(".drills-legend");
    await expect(legend).toBeVisible();
    await expect(legend.locator("li")).toHaveText(["Done", "In progress", "Attempted", "Not started"]);
    const swatches = await legend
      .locator(".drills-swatch")
      .evaluateAll((els) => els.map((el) => getComputedStyle(el).backgroundColor));
    expect(swatches).toEqual(["rgb(76, 47, 150)", "rgb(220, 210, 245)", "rgb(251, 233, 200)", "rgb(255, 255, 255)"]);
  });

  // The question takes the place of the controls until it is answered (#148, owner 29-12-2026).
  test.describe("in place of the controls", () => {
    const part = (page: Page, name: string) => box(page).locator(`.drills-${name}`);
    const place = (page: Page, name: string) =>
      part(page, name).evaluate((el) => {
        const r = el.getBoundingClientRect();
        const block = el.closest(".drills-transport")!.getBoundingClientRect();
        return [r.left, r.top - block.top, r.width].map(Math.round);
      });

    /** Runs the audio's clock forty times as fast: these tests are about what follows a run. */
    const hurry = (page: Page) =>
      page.addInitScript(() => {
        const clock = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, "currentTime")!;
        Object.defineProperty(BaseAudioContext.prototype, "currentTime", {
          ...clock,
          get() {
            return clock.get!.call(this) * 40;
          },
        });
      });

    async function ready(page: Page, path = LESSON) {
      await openWholeLessons(page);
      await hurry(page);
      await open(page, path);
      await expect(box(page).locator(".keyboard svg")).toBeVisible();
      await expect
        .poll(() => box(page).locator(".drills-score img").evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
        .toBeGreaterThan(0);
    }

    /** Whole, bar a fraction of a pixel. */
    async function expectQuestionOnScreen(page: Page) {
      await expect(part(page, "assess-question")).toBeInViewport({ ratio: 0.99 });
      for (const answer of await question(page).getByRole("button").all())
        await expect(answer).toBeInViewport({ ratio: 0.99 });
      // Clear of the lesson's Listen button, which floats over the foot of the page.
      const covered = await question(page).evaluate((el) => {
        const last = [...el.querySelectorAll("button")].at(-1)!.getBoundingClientRect();
        return el.contains(document.elementFromPoint(last.right - 8, last.bottom - 8)) ? "" : "covered";
      });
      expect(covered).toBe("");
    }

    for (const [name, path] of [
      ["one line", LESSON],
      ["several lines", "/courses/block-chords/diatonic-passing-tones/"],
    ])
      for (const { width, height } of [
        { width: 375, height: 667 },
        { width: 390, height: 844 },
        { width: 667, height: 375 },
        { width: 1280, height: 800 },
      ])
        for (const fullScreen of [false, true])
          test(`is whole on a ${width}x${height} screen, ${fullScreen ? "in full screen" : "in the lesson"}, with ${name} of music`, async ({
            page,
          }) => {
            await page.setViewportSize({ width, height });
            await ready(page, path);
            if (fullScreen) await button(page, "Full screen").click();
            const controls = await place(page, "controls");
            // The student has Play at the bottom edge, and as much of the music in view as fits.
            await button(page, "Play").evaluate((el) => el.scrollIntoView({ block: "end", behavior: "instant" }));
            await button(page, "Play").click();
            await expect(box(page)).toHaveAttribute("data-state", "assess", { timeout: 30_000 });

            await expectQuestionOnScreen(page);
            for (const gone of ["controls", "progress"]) await expect(part(page, gone)).toBeHidden();
            expect(await place(page, "assess")).toEqual(controls);

            await question(page).getByRole("button", { name: ALMOST, exact: true }).click();
            await expect(question(page)).toBeHidden();
            for (const back of ["controls", "progress"]) await expect(part(page, back)).toBeVisible();
            await expect(button(page, "Play")).toBeInViewport({ ratio: 0.99 });
            expect(await place(page, "controls")).toEqual(controls);
          });

    test("hands the keyboard from Stop to the question, and from the answer to Play", async ({ page }) => {
      await ready(page);
      await button(page, "8×").click();
      await button(page, "Play").focus();
      await page.keyboard.press("Enter");
      await expect(part(page, "status")).toHaveText(/^Repeat [5-8] of 8$/, { timeout: 30_000 });
      await page.keyboard.press("Enter");
      await expect(box(page)).toHaveAttribute("data-state", "assess");
      // On the question, which is what a screen reader then says, and on no answer yet.
      await expect(question(page)).toBeFocused();
      await expect(question(page)).toHaveAccessibleName(QUESTION(60));
      await page.keyboard.press("Enter");
      await expect(box(page)).toHaveAttribute("data-state", "assess");

      await page.keyboard.press("Tab");
      await expect(question(page).getByRole("button", { name: YES, exact: true })).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(box(page)).toHaveAttribute("data-state", "idle");
      await expect(button(page, "Play")).toBeFocused();
    });

    test("stays on the screen when full screen is opened and closed", async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 667 });
      await ready(page);
      await button(page, "Play").click();
      await expect(box(page)).toHaveAttribute("data-state", "assess", { timeout: 30_000 });
      await button(page, "Full screen").click();
      await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
      await expectQuestionOnScreen(page);
      await button(page, "Close full screen").click();
      await expect(button(page, "Full screen")).toBeAttached();
      await expectQuestionOnScreen(page);
    });

    // Something else played on the page ends the run, too. The student is there, not at the drill.
    test("waits without moving the page when the student has started an example", async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 667 });
      await ready(page);
      await button(page, "8×").click();
      await button(page, "Play").click();
      await expect(part(page, "status")).toHaveText(/^Repeat [5-8] of 8$/, { timeout: 30_000 });
      const before = await page.evaluate(() => {
        window.scrollTo({ top: 0, behavior: "instant" });
        document.querySelector<HTMLAudioElement>("article > figure audio")!.play();
        return scrollY;
      });
      await expect(box(page)).toHaveAttribute("data-state", "assess");
      expect(await page.evaluate(() => scrollY)).toBe(before);
      await expect(question(page)).not.toBeFocused();
    });
  });

  test.describe("signed in", () => {
    test.use({ baseURL: AUTH_ORIGIN });
    let counter = 0;
    const uniqueEmail = () => `drills-${Date.now()}-${++counter}@example.com`;

    test("stores the answer, so the key keeps its colour after a reload", async ({ page, context }) => {
      await seedSession(context, uniqueEmail());
      await open(page);
      await playFour(page, "Ab");
      const stored = page.waitForResponse(
        (response) => response.url().endsWith("/api/practice-sessions") && response.request().method() === "POST",
      );
      await question(page).getByRole("button", { name: ALMOST, exact: true }).click();
      const response = await stored;
      expect(response.status()).toBe(201);
      expect(response.request().postDataJSON()).toEqual({
        exerciseId: "block-chords/c6-positions",
        key: "Ab",
        tempoBpm: 240,
        repeats: 4,
        assessment: "progress",
      });

      await page.reload();
      await expect(key(page, "Ab")).toHaveAttribute("data-status", "progress");
      await expect(key(page, "Ab")).toHaveAttribute("aria-label", "A♭6, in progress at 240 bpm");
      await expect(key(page, "C")).toHaveAttribute("aria-label", "C6, not started");
    });

    test("shows each key's latest stored answer when the page opens", async ({ page, context }) => {
      await seedSession(context, uniqueEmail());
      const post = (key: string, tempoBpm: number, assessment: string) =>
        context.request.post(`${AUTH_ORIGIN}/api/practice-sessions`, {
          data: { exerciseId: "block-chords/c6-positions", key, tempoBpm, repeats: 4, assessment },
          headers: { origin: AUTH_ORIGIN },
        });
      expect((await post("F", 100, "done")).status()).toBe(201);
      expect((await post("F", 104, "attempted")).status()).toBe(201);
      expect((await post("D", 80, "done")).status()).toBe(201);

      await open(page);
      await expect(key(page, "F")).toHaveAttribute("aria-label", "F6, attempted at 104 bpm");
      await expect(key(page, "D")).toHaveAttribute("aria-label", "D6, done at 80 bpm");
      await expect(key(page, "D").locator(".drills-key-tempo")).toHaveText("✓ 80");
    });
  });
});
