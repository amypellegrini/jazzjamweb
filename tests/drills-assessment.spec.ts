import { test, expect, type Page, type BrowserContext } from "@playwright/test";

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

  test("keeps key, tempo, repeats and Play locked until the student answers", async ({ page }) => {
    await open(page);
    await playFour(page, "C");
    for (const control of await box(page)
      .locator(".drills-keys button, .drills-step, .drills-repeats button, .drills-play")
      .all())
      await expect(control).toBeDisabled();
    await expect(button(page, "Piano")).toBeEnabled();

    await question(page).getByRole("button", { name: YES, exact: true }).click();
    await expect(box(page)).toHaveAttribute("data-state", "idle");
    await expect(question(page)).toBeHidden();
    await expect(button(page, "Play")).toBeEnabled();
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
