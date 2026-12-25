import { test, expect, type Page } from "@playwright/test";

// Lesson 2 needs a login (amypellegrini/jazzjamweb#198): signed out, its title and opening with a way
// in; signed in, all of it. Runs against the auth harness (tests/support/auth-harness.mjs): the real
// Worker in front of a fake Supabase that, like the real project, asks for email confirmation.
const LESSON_1 = "/courses/block-chords/building-block-chords/";
const LESSON = "/courses/block-chords/sixth-diminished-scale/";
const SITE = `http://localhost:${process.env.PLAYWRIGHT_PORT ?? 8080}`;
const AUTH_ORIGIN = `http://localhost:${process.env.PLAYWRIGHT_AUTH_PORT ?? 8788}`;
const FAKE = `${AUTH_ORIGIN}/__fake-supabase`;
const PASSWORD = "correct horse battery";
// From the lesson's second paragraph, its exercise and its Drills box.
const HIDDEN = [/starting with the chord tones/, /resting on the passing tones/, /class="exercise"/, /class="drills"/, /<figure/];

const prompt = (page: Page) => page.getByRole("region", { name: "Sign in to continue this lesson" });
let counter = 0;
const uniqueEmail = () => `login-gate-${Date.now()}-${++counter}@example.com`;

async function expectTeaser(page: Page) {
  await expect(page.locator("article h1")).toHaveText("Harmonising the sixth-diminished scale");
  await expect(page.locator("article > p")).toHaveCount(1);
  await expect(page.locator("article > p")).toContainText("we'll use Barry Harris's sixth-diminished scale");
  await expect(prompt(page)).toBeVisible();
  await expect(page.locator("article :is(figure, .exercise, .drills)")).toHaveCount(0);
}

async function expectWholeLesson(page: Page) {
  await expect(page).toHaveURL(`${AUTH_ORIGIN}${LESSON}`);
  await expect(page.locator("article > p")).toHaveCount(2);
  await expect(page.locator("article > figure")).toHaveCount(2);
  await expect(page.locator("article details.exercise")).toHaveCount(1);
  await expect(page.locator("article section.drills")).toHaveAttribute("data-state", "idle");
  await expect(prompt(page)).toHaveCount(0);
  await expect(page.locator("article .signin-alert")).toBeHidden();
}

async function fill(page: Page, email: string, button: string) {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: button }).click();
}

const createAccount = (page: Page, email: string) =>
  page.request.post(`${FAKE}/__control/users`, { data: { email, password: PASSWORD } });

test.describe("the login gate on lesson 2", () => {
  test.use({ baseURL: AUTH_ORIGIN });
  test.beforeEach(async ({ page }) => {
    await page.route("https://plausible.io/**", (route) => route.fulfill({ body: "" }));
  });

  test("shows a signed-out visitor the title, the opening and a way in", async ({ page }) => {
    await page.goto(LESSON);
    await expectTeaser(page);
    const next = encodeURIComponent(LESSON);
    await expect(prompt(page).getByRole("link", { name: "Sign in" })).toHaveAttribute("href", `/account/sign-in/?next=${next}`);
    await expect(prompt(page).getByRole("link", { name: "Create an account" })).toHaveAttribute(
      "href",
      `/account/sign-up/?next=${next}`,
    );
  });

  // The Eleventy server is the published site with no Worker in front of it: what a request the
  // Worker never sees would be given.
  for (const [what, origin] of [["the Worker", AUTH_ORIGIN], ["the published files alone", SITE]])
    test(`never sends a signed-out visitor the rest of the lesson, from ${what}`, async ({ request }) => {
      for (const path of [
        LESSON,
        LESSON.slice(0, -1),
        `${LESSON}index.html`,
        LESSON.replace("sixth", "%73ixth"),
        `${LESSON}?next=${LESSON}`,
        `/_gated${LESSON}`,
        `/_gated${LESSON}index.html`,
        `/%5fgated${LESSON}index.html`,
      ]) {
        const body = await (await request.get(`${origin}${path}`)).text();
        for (const text of HIDDEN) expect(body, path).not.toMatch(text);
      }
    });

  test("signing in from the prompt opens the whole lesson, also after a wrong password", async ({ page }) => {
    const email = uniqueEmail();
    await createAccount(page, email);
    await page.goto(LESSON);
    await prompt(page).getByRole("link", { name: "Sign in" }).click();
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill("not it");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.locator("[data-account-message]")).toContainText("don't match");
    await fill(page, email, "Sign in");
    await expectWholeLesson(page);
  });

  test("creating an account from the prompt opens the whole lesson once the email is confirmed", async ({ page }) => {
    const email = uniqueEmail();
    await page.goto(LESSON);
    await prompt(page).getByRole("link", { name: "Create an account" }).click();
    await fill(page, email, "Create account");
    await expect(page.locator("[data-account-message]")).toHaveText(/Check your email/);
    const sent = await (await page.request.get(`${FAKE}/__control/outbox?email=${encodeURIComponent(email)}`)).json();
    await page.goto(`${sent.redirect_to}?token_hash=${sent.token_hash}&type=email`);
    await page.getByRole("button", { name: "Confirm my email" }).click();
    await expectWholeLesson(page);
  });

  for (const way of ["Sign in", "Create an account"])
    test(`Continue with Google, through "${way}", opens the whole lesson`, async ({ page }) => {
      await page.goto(LESSON);
      await prompt(page).getByRole("link", { name: way }).click();
      await page.getByRole("link", { name: "Continue with Google" }).click();
      await expectWholeLesson(page);
    });

  test("signing out on the lesson leaves only the teaser, also going back", async ({ page }) => {
    const email = uniqueEmail();
    await createAccount(page, email);
    await page.goto(`/account/sign-in/?next=${encodeURIComponent(LESSON)}`);
    await fill(page, email, "Sign in");
    await expectWholeLesson(page);
    await page.getByRole("button", { name: "Sign out" }).click();
    await expectTeaser(page);
    await page.goto(LESSON_1);
    await page.goBack();
    await expectTeaser(page);
  });

  test("lesson 1 stays whole for a signed-out visitor, and its drills play", async ({ page }) => {
    await page.goto(LESSON_1);
    await expect(page.locator(".login-prompt")).toHaveCount(0);
    await expect(page.locator("article details.exercise")).toHaveCount(1);
    const drills = page.locator("article section.drills");
    await drills.getByRole("button", { name: "Play", exact: true }).click();
    await expect(drills).toHaveAttribute("data-state", "playing", { timeout: 15_000 });
  });

  test("the teaser offers no read-along, whose recordings are of the whole lesson, and runs clean", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    await page.goto(LESSON);
    await page.waitForLoadState("networkidle");
    await expect(page.locator("#listen")).toBeHidden();
    expect(errors).toEqual([]);
  });

  for (const width of [320, 375, 1280])
    test(`fits a ${width}px window, with buttons big enough for a thumb`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(LESSON);
      expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
      for (const link of await prompt(page).getByRole("link").all()) {
        const { x, width: w, height } = (await link.boundingBox())!;
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x + w).toBeLessThanOrEqual(width);
        expect(height).toBeGreaterThanOrEqual(44);
      }
    });
});
