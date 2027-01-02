import { test, expect, type Page } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { openWholeLessons } from "./support/whole-lessons";
import { deliberately } from "./support/deliberately";

// A Drills box on every exercise of the course (amypellegrini/jazzjamweb#142), each of its own
// exercise, with every feature Exercise 1's has. tests/drills-*.spec.ts cover the features in depth
// on Exercise 1; here, that each lesson's box has them and plays its own score. What the drills
// are is worked out in scripts/drills/drill-of.mjs (unit/drills/drill-of.test.mjs).
const course = JSON.parse(
  readFileSync(path.join(__dirname, "../src/courses/block-chords/block-chords.11tydata.json"), "utf8"),
);
const DRILLS = "/assets/courses/block-chords/drills";
const AUTH_ORIGIN = `http://localhost:${process.env.PLAYWRIGHT_AUTH_PORT ?? 8788}`;
// The key a part's drills open on, and what its keys are called: the button is the chord's root,
// or the key a 2 5 1 resolves to (owner, 23-12-2026).
const PARTS: Record<number, { home: string; opens: string; dFlat: string; gFlat: string }> = {
  1: { home: "C", opens: "C6", dFlat: "D♭6", gFlat: "G♭6" },
  2: { home: "D", opens: "Dm7", dFlat: "C♯m7", gFlat: "F♯m7" },
  3: { home: "G", opens: "G7", dFlat: "D♭7", gFlat: "F♯7" },
  4: { home: "C", opens: "2 5 1 in C", dFlat: "2 5 1 in D♭", gFlat: "2 5 1 in G♭" },
  5: { home: "C", opens: "2 5 1 in C", dFlat: "2 5 1 in D♭", gFlat: "2 5 1 in G♭" },
};

test.beforeEach(({ page }) => openWholeLessons(page));
const box = (page: Page) => page.locator("article section.drills");
const key = (page: Page, name: string) => box(page).locator(`.drills-keys button[data-key="${name}"]`);
const overflows = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);

// Not rendered yet: the Render Assets workflow does it once the exercise is pushed. CI never skips.
const unrendered = (score: string) =>
  !process.env.CI && !existsSync(path.join(__dirname, "../src/assets/courses/block-chords/drills", score));

for (const exercise of course.exercises) {
  const lesson = course.lessons.find((l: { slug: string }) => l.slug === exercise.lesson);
  const score = exercise.id.replace("block-chords/", "");
  const part = PARTS[lesson.part];

  test(`Exercise ${exercise.number}: ${lesson.title} has a Drills box of its own exercise`, async ({ page, request }) => {
    test.skip(unrendered(score), "its drill scores are not rendered yet");
    await page.route("https://plausible.io/**", (route) => route.fulfill({ body: "" }));
    await page.setViewportSize({ width: 375, height: 844 });
    await page.goto(lesson.url);
    await expect(box(page)).toHaveCount(1);

    // It opens on the exercise as the lesson prints it.
    await expect(box(page).locator('.drills-keys button[aria-pressed="true"]')).toHaveAttribute("data-key", part.home);
    await expect(key(page, part.home)).toHaveAttribute("aria-label", `${part.opens}, not started`);
    await expect(box(page).locator(".drills-chord")).toHaveText(part.opens);
    const image = box(page).locator(".drills-score img");
    await expect(image).toHaveAttribute("src", `${DRILLS}/${score}/${part.home}.svg`);
    await expect(image).toHaveAttribute("alt", `Sheet music for the ${part.opens} drill`);
    const home = await (await request.get(`${DRILLS}/${score}/${part.home}.musicxml`)).text();
    expect(home).toBe(await (await request.get(`/assets/articles/block-chords/${score}.musicxml`)).text());

    // Every key has its files, and is called what its score is written in.
    await expect(box(page).locator(".drills-keys button")).toHaveCount(12);
    await expect(key(page, "Db")).toHaveAttribute("aria-label", `${part.dFlat}, not started`);
    await expect(key(page, "Gb")).toHaveAttribute("aria-label", `${part.gFlat}, not started`);
    for (const name of course.drills.keys)
      for (const type of ["svg", "musicxml", "cursor.json", "keyboard.svg", "keys.json"])
        expect((await request.get(`${DRILLS}/${score}/${name}.${type}`)).status(), `${name}.${type}`).toBe(200);

    // Every control of the box, on a phone, with nothing spilling sideways.
    for (const name of ["Play", "Slower", "Faster", "1×", "4×", "8×", "Piano", "Backing"])
      await expect(box(page).getByRole("button", { name, exact: true })).toBeVisible();
    await expect(box(page).locator(".drills-legend li")).toHaveText(["Done", "In progress", "Attempted", "Not started"]);
    await expect(box(page).locator(".drills-assess")).toBeHidden();
    await expect(page.locator(".signin-alert")).toHaveCount(1);
    expect(await overflows(page)).toBe(false);

    // One keyboard chart under the score, as under the exercise's own (#145), whole and big enough
    // to read: a white key is never drawn narrower than 12 pixels.
    const chart = box(page).locator(".keyboard svg");
    await expect(chart).toHaveCount(1);
    await expect(chart).toBeVisible();
    const fit = await box(page).evaluate((el) => {
      const panel = el.querySelector(".drills-panel")!.getBoundingClientRect();
      const svg = el.querySelector(".keyboard svg")!.getBoundingClientRect();
      const white = el.querySelector(".keyboard rect")!.getBoundingClientRect();
      return { inside: svg.left >= panel.left && svg.right <= panel.right, white: white.width };
    });
    expect(fit.inside).toBe(true);
    expect(fit.white).toBeGreaterThanOrEqual(12);

    // Another key plays that key's score, a block for every cursor position.
    await key(page, "Gb").click();
    await expect(box(page).locator(".drills-chord")).toHaveText(part.gFlat);
    await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);

    // Its chords can be stepped through too (#146): marked on the score, lit on the keyboard. That
    // every chord of every key can be is checked from the files in unit/drills/stepper.test.mjs.
    const { chords } = await (await request.get(`${DRILLS}/${score}/Gb.keys.json`)).json();
    await box(page).getByRole("button", { name: "Next chord" }).click();
    await expect(box(page).locator(".drills-stepper")).toContainText(`Step 1 of ${chords.length}`);
    await expect(box(page).locator(".drills-cursor")).toBeVisible();
    await expect(box(page).locator(".keyboard rect.sounding")).toHaveCount(chords[0].length);

    await box(page).getByRole("button", { name: "Play", exact: true }).click();
    await expect(box(page)).toHaveAttribute("data-state", "playing", { timeout: 15_000 });
    // The count-in shows on this drill too: the number being counted, and the stops it has passed.
    await expect(box(page).locator(".drills-count-in-number")).toHaveText(/^[1-4]$/);
    await expect(box(page).locator(".drills-count-in-stop").first()).toHaveAttribute("data-passed", "");
    const playing = await box(page).evaluate((el: any) => ({
      score: el.drills.request().score,
      blocks: el.drills.render().blocks.filter((b: { repeat: number }) => b.repeat === 0).length,
    }));
    const positions = await (await request.get(`${DRILLS}/${score}/Gb.cursor.json`)).json();
    expect(playing).toEqual({ score: `${DRILLS}/${score}/Gb.musicxml`, blocks: positions.length });
    await box(page).getByRole("button", { name: "Stop", exact: true }).click();
    await expect(box(page)).toHaveAttribute("data-state", "idle");
  });
}

test("the cursor follows a four-bar drill from its first line to its second", async ({ page }) => {
  test.setTimeout(60_000);
  const score = "exercise-progression-chord-tones";
  test.skip(unrendered(score), "its drill scores are not rendered yet");
  await page.route("https://plausible.io/**", (route) => route.fulfill({ body: "" }));
  await page.setViewportSize({ width: 375, height: 844 });
  await page.goto("/courses/block-chords/two-five-one-block-chords/");
  for (let i = 0; i < 36; i++) await box(page).getByRole("button", { name: "Faster" }).click();
  await box(page).getByRole("button", { name: "1×", exact: true }).click();
  await box(page).getByRole("button", { name: "Play", exact: true }).click();
  const middle = () =>
    box(page).evaluate((el) => {
      const cursor = el.querySelector(".drills-cursor")!.getBoundingClientRect();
      const sheet = el.querySelector(".drills-score img")!.getBoundingClientRect();
      return (cursor.top + cursor.height / 2 - sheet.top) / sheet.height;
    });
  await expect(box(page)).toHaveAttribute("data-block", /^[2-5]$/, { timeout: 20_000 });
  expect(await middle()).toBeLessThan(0.5);
  await expect(box(page)).toHaveAttribute("data-block", /^(8|9|1[0-2])$/, { timeout: 20_000 });
  expect(await middle()).toBeGreaterThan(0.5);
});

test("a Dm7 drill's progress is stored under the chord root of its key button", async ({ page, context }) => {
  test.setTimeout(60_000);
  test.skip(unrendered("m7-positions"), "its drill scores are not rendered yet");
  await page.route("https://plausible.io/**", (route) => route.fulfill({ body: "" }));
  const response = await context.request.post(`${AUTH_ORIGIN}/__fake-supabase/__control/sessions`, {
    data: { email: "roots@example.com" },
  });
  const session = await response.json();
  await context.addCookies(
    [["jj_at", session.access_token], ["jj_rt", session.refresh_token]].map(([name, value]) => ({
      name, value, url: AUTH_ORIGIN, httpOnly: true, secure: true, sameSite: "Lax" as const,
    })),
  );
  await page.goto(`${AUTH_ORIGIN}/courses/block-chords/minor-seventh-block-chords/`);
  for (let i = 0; i < 36; i++) await box(page).getByRole("button", { name: "Faster" }).click();
  await box(page).getByRole("button", { name: "Play", exact: true }).click();
  await expect(box(page)).toHaveAttribute("data-state", "assess", { timeout: 40_000 });
  const posted = page.waitForRequest((r) => r.url().endsWith("/api/practice-sessions") && r.method() === "POST");
  await deliberately(page);
  await box(page).locator('[data-assessment="done"]').click();
  expect((await posted).postDataJSON()).toMatchObject({ exerciseId: "block-chords/m7-positions", key: "D" });
  await expect(key(page, "D")).toHaveAttribute("aria-label", "Dm7, done at 240 bpm");
  expect((await (await posted).response())!.status()).toBe(201);
  await page.reload();
  await expect(key(page, "D")).toHaveAttribute("aria-label", "Dm7, done at 240 bpm");
});
