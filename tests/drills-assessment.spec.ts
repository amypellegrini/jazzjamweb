import { test, expect, type Page, type BrowserContext } from "@playwright/test";
import { openWholeLessons } from "./support/whole-lessons";
import { deliberately } from "./support/deliberately";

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

/** Plays four repeats at 240 bpm in the given key, to the end, and reads the question. */
async function playFour(page: Page, keyName: string) {
  await key(page, keyName).click();
  await fastest(page, "4×");
  await button(page, "Play").click();
  await expect(box(page)).toHaveAttribute("data-state", "assess", { timeout: 30_000 });
  await deliberately(page);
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

    await deliberately(page);
    await playFour(page, "Eb");
    await question(page).getByRole("button", { name: CANT, exact: true }).click();
    await expect(key(page, "Eb")).toHaveAttribute("data-status", "attempted");
    await expect(key(page, "Eb")).toHaveAttribute("aria-label", "E♭6, attempted at 240 bpm");
    await expect(key(page, "Eb").locator(".drills-key-tempo")).toHaveText("↓ 240");
    await expect(key(page, "Eb")).toHaveCSS("background-color", "rgb(251, 233, 200)");

    await deliberately(page);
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

            await deliberately(page);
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
      await deliberately(page);
      // Twice on the answer is one answer, and no new run.
      await page.keyboard.press("Enter");
      await page.keyboard.press("Enter");
      await expect(button(page, "Play")).toBeFocused();
      await expect(key(page, "C")).toHaveAttribute("data-status", "done");
      await deliberately(page);
      await expect(box(page)).toHaveAttribute("data-state", "idle");
      await page.keyboard.press("Enter");
      await expect(button(page, "Stop")).toBeFocused();
    });

    test("starts no run while the key that answered is held down", async ({ page }) => {
      await ready(page);
      await button(page, "Play").click();
      await expect(box(page)).toHaveAttribute("data-state", "assess", { timeout: 30_000 });
      await deliberately(page);
      await question(page).getByRole("button", { name: YES, exact: true }).focus();
      await page.keyboard.down("Enter");
      await expect(button(page, "Play")).toBeFocused();
      await deliberately(page);
      await page.keyboard.down("Enter"); // the key repeating
      await page.waitForTimeout(100);
      await page.keyboard.up("Enter");
      await expect(box(page)).toHaveAttribute("data-state", "idle");
      await expect(button(page, "Play")).toBeVisible();
    });

    // The answers stand where the controls were, so a press aimed at a control can land on one.
    // Where that control is once the student has scrolled it to that part of the screen.
    const centre = async (page: Page, name: string, block: "center" | "end") => {
      await button(page, name).evaluate((el, block) => el.scrollIntoView({ block, behavior: "instant" }), block);
      const r = (await button(page, name).boundingBox())!;
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    };
    /** Presses whatever is at that point this long after the question appears. */
    const pressAfter = (page: Page, at: { x: number; y: number }, ms: number) =>
      box(page).evaluate(
        (el, { at, ms }) =>
          new MutationObserver((_, observer) => {
            if (el.dataset.state !== "assess") return;
            observer.disconnect();
            setTimeout(() => {
              const hit = document.elementFromPoint(at.x, at.y)!.closest<HTMLElement>("button");
              hit?.click();
              (window as any).pressed = hit?.dataset.assessment ?? "no answer";
            }, ms);
          }).observe(el, { attributes: true, attributeFilter: ["data-state"] }),
        { at, ms },
      );
    /** The press landed on an answer, which was not taken; the same answer, meant, is. */
    async function expectNotTaken(page: Page) {
      const pressed = () => page.evaluate(() => (window as any).pressed);
      await expect.poll(pressed, { timeout: 30_000 }).toMatch(/^(done|progress|attempted)$/);
      await expect(box(page)).toHaveAttribute("data-state", "assess");
      await expect(key(page, "C")).not.toHaveAttribute("data-status");
      await deliberately(page);
      await question(page).locator(`[data-assessment="${await pressed()}"]`).click();
      await expect(key(page, "C")).toHaveAttribute("data-status", await pressed());
    }

    for (const [width, height] of [[1280, 800], [375, 667], [320, 568], [844, 390]])
      for (const gap of [120, 300])
        test(`takes no answer from a double click on Stop, ${gap}ms apart, at ${width}x${height}`, async ({ page }) => {
          await page.setViewportSize({ width, height });
          await ready(page);
          await button(page, "Full screen").click();
          await button(page, "8×").click();
          await button(page, "Play").click();
          await expect(part(page, "status")).toHaveText(/^Repeat [5-8] of 8$/, { timeout: 30_000 });
          const stop = await centre(page, "Stop", "end");
          await pressAfter(page, stop, gap);
          await page.mouse.click(stop.x, stop.y);
          await expectNotTaken(page);
        });

    for (const { name, control, size, fullScreen } of [
      { name: "Stop in full screen", control: "Stop", size: { width: 1280, height: 800 }, fullScreen: true },
      { name: "Piano in full screen", control: "Piano", size: { width: 375, height: 667 }, fullScreen: true },
      { name: "Piano in the lesson", control: "Piano", size: { width: 390, height: 844 }, fullScreen: false },
    ])
      test(`takes no answer from a press meant for ${name} as the run ends by itself`, async ({ page }) => {
        await page.setViewportSize(size);
        await ready(page);
        if (fullScreen) await button(page, "Full screen").click();
        await button(page, "Play").click();
        await expect(button(page, "Stop")).toBeVisible();
        await pressAfter(page, await centre(page, control, "center"), 100);
        await expectNotTaken(page);
      });

    test("changes no control with a double click on an answer", async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await ready(page);
      await button(page, "Full screen").click();
      const settings = () => part(page, "controls").evaluate((el) => el.outerHTML);
      const before = await settings();
      for (const name of ANSWERS) {
        await button(page, "Play").click();
        await expect(box(page)).toHaveAttribute("data-state", "assess", { timeout: 30_000 });
        await deliberately(page);
        // Near its top right corner, where +, 8× and Backing come back.
        const { width } = (await question(page).getByRole("button", { name, exact: true }).boundingBox())!;
        await question(page).getByRole("button", { name, exact: true }).dblclick({ position: { x: width - 30, y: 10 } });
        await deliberately(page);
        await expect(box(page)).toHaveAttribute("data-state", "idle");
        expect(await settings()).toBe(before);
      }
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

    /** Turns the device. Playwright's own setViewportSize cannot resize a window in full screen. */
    async function resize(page: Page, width: number, height: number) {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
      await expect.poll(() => page.evaluate(() => [innerWidth, innerHeight])).toEqual([width, height]);
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    }
    /** The end of a run on a phone of this size, in the lesson or in full screen of either kind. */
    async function asked(page: Page, where: string, width: number, height: number) {
      if (where === "covering the page")
        await page.addInitScript(() => {
          delete (Element.prototype as any).requestFullscreen;
        });
      await page.setViewportSize({ width, height });
      await ready(page);
      if (where !== "in the lesson") {
        await button(page, "Full screen").click();
        const native = where === "in the browser's full screen";
        await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(native);
      }
      await button(page, "Play").click();
      await expect(box(page)).toHaveAttribute("data-state", "assess", { timeout: 30_000 });
      await expectQuestionOnScreen(page);
    }
    const questionTop = (page: Page) => question(page).evaluate((el) => Math.round(el.getBoundingClientRect().top));

    for (const where of ["in the lesson", "covering the page", "in the browser's full screen"]) {
      for (const [width, height] of [[390, 844], [375, 667], [320, 568]])
        test(`stays on a ${width}x${height} screen as it is turned and turned back, ${where}`, async ({ page }) => {
          await asked(page, where, width, height);
          await resize(page, height, width);
          await expectQuestionOnScreen(page);
          await resize(page, width, height);
          await expectQuestionOnScreen(page);
        });

      // A phone's address bar comes and goes as the student scrolls, which changes the height alone.
      test(`leaves a student who has scrolled away when only the height changes, ${where}`, async ({ page }) => {
        await asked(page, where, 667, 375);
        await box(page).evaluate((el) => {
          for (const scroller of [el, document.documentElement]) scroller.scrollTo({ top: 0, behavior: "instant" });
        });
        await expect(question(page)).not.toBeInViewport();
        const before = await questionTop(page);
        await resize(page, 667, 330);
        expect(await questionTop(page)).toBe(before);
      });
    }

    // In full screen the drill is all there is; in the lesson the student may be reading.
    test("leaves a student reading elsewhere in the lesson when the phone is turned", async ({ page }) => {
      await asked(page, "in the lesson", 390, 844);
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
      await expect(question(page)).not.toBeInViewport();
      await resize(page, 844, 390);
      await expect(question(page)).not.toBeInViewport();
    });

    // On a tablet the lesson's column, and the box with it, is as wide both ways up.
    for (const [width, height] of [[768, 1024], [820, 1180], [834, 1194], [1024, 1366]])
      test(`stays on a ${width}x${height} tablet as it is turned either way, in the lesson`, async ({ page }) => {
        await asked(page, "in the lesson", width, height);
        for (const [from, to] of [[[width, height], [height, width]], [[height, width], [width, height]]])
          // Where the question is before the turn: above the Listen button, half-way, at the top.
          for (const place of ["low", "half-way", "high"]) {
            await resize(page, from[0], from[1]);
            await question(page).evaluate((el, place) => {
              const { top, height } = el.getBoundingClientRect();
              const free = innerHeight - height;
              const to = { low: free - 80, "half-way": free / 2, high: 16 }[place]!;
              window.scrollBy({ top: top - to, behavior: "instant" });
            }, place);
            await test.step(`${from.join("x")}, ${place}`, async () => {
              await expectQuestionOnScreen(page);
              await resize(page, to[0], to[1]);
              await expectQuestionOnScreen(page);
            });
          }
      });

    test("leaves a student reading elsewhere in the lesson when a tablet is turned", async ({ page }) => {
      await asked(page, "in the lesson", 820, 1180);
      for (const [width, height] of [[1180, 820], [820, 1180]]) {
        await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
        await expect(question(page)).not.toBeInViewport();
        await resize(page, width, height);
        expect(await page.evaluate(() => scrollY)).toBe(0);
      }
    });

    for (const [width, height] of [[390, 844], [820, 1180]])
      test(`moves nothing at the foot of a ${width}x${height} screen when only the height changes`, async ({ page }) => {
        await asked(page, "in the lesson", width, height);
        const before = await questionTop(page);
        await resize(page, width, height - 100);
        expect(await questionTop(page)).toBe(before);
        await resize(page, width, height);
        expect(await questionTop(page)).toBe(before);
      });

    for (const where of ["covering the page", "in the browser's full screen"])
      for (const [width, height] of [[390, 844], [820, 1180]])
        test(`stays on a ${width}x${height} screen turned between opening and closing, ${where}`, async ({ page }) => {
          await asked(page, where, width, height);
          await resize(page, height, width);
          await expectQuestionOnScreen(page);
          // On a phone's side the button is above the screen: reaching it takes the question off.
          await button(page, "Close full screen").click();
          await expect(button(page, "Full screen")).toBeAttached();
          await expectQuestionOnScreen(page);
          await button(page, "Full screen").click();
          await resize(page, width, height);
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

    test("stores the repeats really played, not the ones jumped over or the setting", async ({ page, context }) => {
      await seedSession(context, uniqueEmail());
      await open(page);
      await fastest(page, "8×");
      await button(page, "Play").click();
      // Into the third repeat, back to the very start, and on into the fourth: two and three.
      const into = (repeat: number) =>
        expect(box(page).locator(".drills-status")).toHaveText(`Repeat ${repeat} of 8`, { timeout: 30_000 });
      await into(3);
      await box(page).getByRole("slider", { name: "Position in the drill" }).press("Home");
      await into(4);
      await button(page, "Stop").click();
      await deliberately(page);
      const stored = page.waitForResponse(
        (response) => response.url().endsWith("/api/practice-sessions") && response.request().method() === "POST",
      );
      await question(page).getByRole("button", { name: YES, exact: true }).click();
      const response = await stored;
      expect(response.status()).toBe(201);
      expect(response.request().postDataJSON()).toMatchObject({ repeats: 5, assessment: "done" });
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
