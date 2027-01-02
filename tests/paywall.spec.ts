import { test, expect, type BrowserContext, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";

// From lesson 3 on the course has to be bought (amypellegrini/jazzjamweb#96): without it, a lesson's
// title, opening and first example, then the prompt to buy; with it, all of the lesson. Runs against
// the auth harness (tests/support/auth-harness.mjs): the real Worker in front of a fake Supabase, on
// which a test says what an account holds. That nothing of the rest is published anywhere is
// unit/courses/login-gate.test.mjs, and what counts as having bought it is worker/test/.
const course = JSON.parse(
  readFileSync(path.join(__dirname, "../src/courses/block-chords/block-chords.11tydata.json"), "utf8"),
);
const lessons: { url: string; title: string; slug: string; exampleStart: number }[] = course.lessons;
const paid = lessons.slice(2);
const LESSON = paid[0].url;
const LATER = lessons[16].url;
const BUY = "/courses/block-chords/buy/";
const SITE = `http://localhost:${process.env.PLAYWRIGHT_PORT ?? 8080}`;
const AUTH_ORIGIN = `http://localhost:${process.env.PLAYWRIGHT_AUTH_PORT ?? 8788}`;
const FAKE = `${AUTH_ORIGIN}/__fake-supabase`;

const buyPrompt = (page: Page) => page.getByRole("region", { name: "Get the course to continue this lesson" });
const tryAgain = (page: Page) => page.getByRole("region", { name: "We can't open the rest of this lesson right now" });

let counter = 0;
// Signs the browser in to a new account that holds these entitlements; "unknown", one whose
// entitlements cannot be read.
async function signIn(context: BrowserContext, held: string[] | "unknown" = []) {
  const email = `paywall-${Date.now()}-${++counter}@example.com`;
  const session = await (await context.request.post(`${FAKE}/__control/sessions`, { data: { email } })).json();
  await context.request.post(`${FAKE}/__control/entitlements`, {
    data: { email, held: held === "unknown" ? [] : held, unavailable: held === "unknown" },
  });
  await context.addCookies(
    [["jj_at", session.access_token], ["jj_rt", session.refresh_token]].map(([name, value]) => ({
      name, value, url: AUTH_ORIGIN, httpOnly: true, secure: true, sameSite: "Lax" as const,
    })),
  );
  return email;
}

// The title, the opening and one example; nothing that comes after it.
async function expectTeaser(page: Page, title: string) {
  await expect(page.locator("article h1")).toHaveText(title);
  expect(await page.locator("article > p").count()).toBeGreaterThan(0);
  await expect(page.locator("article figure")).toHaveCount(1);
  await expect(page.locator("article :is(.exercise, .drills, .signin-alert, aside)")).toHaveCount(0);
  // The prompt is where the rest would be: right after the example, and last.
  await expect(page.locator("article > figure ~ section")).toHaveCount(1);
  await expect(page.locator("article > section:last-child")).toHaveClass(/lesson-prompt/);
}

async function expectWhole(page: Page) {
  await expect(page.locator("article details.exercise")).toHaveCount(1);
  await expect(page.locator("article section.drills")).toHaveAttribute("data-state", "idle");
  expect(await page.locator("article figure").count()).toBeGreaterThan(1);
  await expect(page.locator(".lesson-prompt")).toHaveCount(0);
}

test.describe("the paywall from lesson 3 on", () => {
  test.use({ baseURL: AUTH_ORIGIN });
  test.beforeEach(async ({ page }) => {
    await page.route("https://plausible.io/**", (route) => route.fulfill({ body: "" }));
  });

  for (const who of ["signed in without the course", "signed out"])
    test(`${who}, every lesson from 3 on is its opening, first example and the prompt to buy`, async ({ page, context }) => {
      test.setTimeout(120_000);
      if (who !== "signed out") await signIn(context);
      for (const lesson of paid) {
        await page.goto(lesson.url, { waitUntil: "domcontentloaded" });
        await expectTeaser(page, lesson.title);
        await expect(buyPrompt(page)).toBeVisible();
        await expect(page.locator("article .example-title")).toHaveText(`Example ${lesson.exampleStart + 1}`);
      }
    });

  test("the prompt leads to the buy page, and only there", async ({ page, context }) => {
    await signIn(context);
    await page.goto(LESSON);
    await expect(buyPrompt(page).getByRole("link")).toHaveCount(1);
    await buyPrompt(page).getByRole("link", { name: "Get the full course" }).click();
    await expect(page).toHaveURL(`${AUTH_ORIGIN}${BUY}`);
  });

  test("the prompt says how to read on, and shows no price", async ({ page }) => {
    await page.goto(LESSON);
    await expect(buyPrompt(page).locator("h2, p, a")).toHaveText([
      "Get the course to continue this lesson",
      "Already bought it? Sign in with the account you used and you can read on.",
      "Get the full course",
    ]);
    expect(await buyPrompt(page).textContent()).not.toMatch(/[$€£]|\d+[.,]\d\d/);
  });

  test("the first example plays, its notes and keys lighting up", async ({ page, context }) => {
    await signIn(context);
    await page.goto(LESSON);
    const example = page.locator("article figure");
    await expect(example.locator(".score svg")).toBeVisible();
    await expect(example.locator(".keyboard svg")).toBeVisible();
    await example.locator("audio").evaluate((audio: HTMLAudioElement) => audio.play());
    await expect(example.locator(".score .sounding").first()).toBeAttached();
    await expect(example.locator(".keyboard .sounding").first()).toBeAttached();
  });

  for (const [plan, entitlement] of [["the lifetime purchase", "block_chords"], ["the subscription", "all_access"]])
    test(`with ${plan}, every lesson from 3 on is whole`, async ({ page, context }) => {
      test.setTimeout(120_000);
      await signIn(context, [entitlement]);
      for (const lesson of paid) {
        await page.goto(lesson.url, { waitUntil: "domcontentloaded" });
        await expect(page.locator("article h1")).toHaveText(lesson.title);
        await expectWhole(page);
      }
    });

  test("the lesson opens on a reload once the course is bought, and closes on signing out", async ({ page, context }) => {
    const email = await signIn(context);
    await page.goto(LATER);
    await expect(buyPrompt(page)).toBeVisible();
    await context.request.post(`${FAKE}/__control/entitlements`, { data: { email, held: ["block_chords"] } });
    await page.reload();
    await expectWhole(page);
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(buyPrompt(page)).toBeVisible();
    await page.goBack();
    await expect(page.locator("article section.drills")).toHaveCount(0);
  });

  test("a buyer who is signed out can sign in from the page and read on", async ({ page, context }) => {
    const email = `paywall-back-${Date.now()}@example.com`;
    await context.request.post(`${FAKE}/__control/users`, { data: { email, password: "correct horse battery" } });
    await context.request.post(`${FAKE}/__control/entitlements`, { data: { email, held: ["block_chords"] } });
    await page.goto(LESSON);
    await page.getByRole("navigation", { name: "Account" }).getByRole("link", { name: "Sign in" }).click();
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill("correct horse battery");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(`${AUTH_ORIGIN}${LESSON}`);
    await expectWhole(page);
  });

  test("when the purchase cannot be checked the reader is asked to try again, not to buy", async ({ page, context }) => {
    const email = await signIn(context, "unknown");
    const response = await page.goto(LESSON);
    expect(response!.status()).toBe(503);
    await expectTeaser(page, paid[0].title);
    await expect(tryAgain(page)).toBeVisible();
    expect(await response!.text()).not.toMatch(/buy-prompt|Get the full course|bought/);
    await context.request.post(`${FAKE}/__control/entitlements`, { data: { email, held: ["all_access"] } });
    await tryAgain(page).getByRole("link", { name: "Try again" }).click();
    await expectWhole(page);
  });

  // The Eleventy server is the published site with no Worker in front of it: what a request the
  // Worker never sees would be given.
  for (const [what, origin] of [["the Worker", AUTH_ORIGIN], ["the published files alone", SITE]])
    test(`the rest of a lesson is never sent without the course, by ${what}`, async ({ request }) => {
      for (const lesson of [LESSON, LATER, paid.at(-1)!.url])
        for (const address of [
          lesson,
          lesson.slice(0, -1),
          `${lesson}index.html`,
          lesson.replace("chords/", "chords/%2e/"),
          `${lesson}?key=C`,
          `/_gated${lesson}index.html`,
          "/_gated/lessons.mjs",
        ]) {
          const body = await (await request.get(`${origin}${address}`)).text();
          expect(body, address).not.toMatch(/class="(exercise|drills)"/);
          expect(body.match(/<figure/g) ?? [], address).toHaveLength(body.includes("<article") ? 1 : 0);
        }
    });

  test("lesson 1 stays open and lesson 2 needs only a login", async ({ page, context }) => {
    await page.goto(lessons[0].url);
    await expectWhole(page);
    await page.goto(lessons[1].url);
    await expect(page.getByRole("region", { name: "Sign in to continue this lesson" })).toBeVisible();
    await signIn(context);
    for (const lesson of lessons.slice(0, 2)) {
      await page.goto(lesson.url);
      await expectWhole(page);
    }
  });

  test("the teaser offers no read-along and runs clean", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    // The first has recordings for all its lesson; the second's would fit what the teaser shows.
    for (const url of [LESSON, LATER]) {
      await page.goto(url);
      await page.waitForLoadState("networkidle");
      await expect(page.locator("#listen")).toBeHidden();
    }
    expect(errors).toEqual([]);
  });

  test("a drill's link leads a reader without the course to the prompt", async ({ page }) => {
    await page.goto("/courses/block-chords/minor-seventh-block-chords/?key=Gb#drill-m7-positions");
    await expect(buyPrompt(page)).toBeVisible();
  });

  for (const width of [320, 375, 1280])
    for (const held of [[], "unknown"] as const)
      test(`${held === "unknown" ? "try again" : "buy"} fits a ${width}px window, with a button big enough for a thumb`, async ({ page, context }) => {
        await signIn(context, held === "unknown" ? held : []);
        await page.setViewportSize({ width, height: 844 });
        await page.goto(LESSON);
        expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
        const { x, width: w, height } = (await page.locator(".lesson-prompt a").boundingBox())!;
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x + w).toBeLessThanOrEqual(width);
        expect(height).toBeGreaterThanOrEqual(44);
      });
});
