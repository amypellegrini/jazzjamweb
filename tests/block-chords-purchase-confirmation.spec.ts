import { test, expect, type BrowserContext, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import {
  AUTH_ORIGIN,
  keepOffTheNetwork,
  plans,
  signIn,
  standInForRevenueCat,
} from "./support/revenuecat-stand-in";

// Where a buyer lands after paying for the Block Chords course (amypellegrini/jazzjamweb#100):
// the purchase confirmed, how to get to the lessons, and the course's own "continue" button
// (tests/course-progress.spec.ts). How they get here is tests/block-chords-buy-checkout.spec.ts.
//
// The page goes by what the account holds, never by how it was reached, so its address alone
// never claims a payment. It must not tell someone who has paid that they have not, either.
const PAGE = "/courses/block-chords/buy/confirmation/";
const COURSE = "/courses/block-chords/";
const { lessons } = JSON.parse(
  readFileSync("src/courses/block-chords/block-chords.11tydata.json", "utf8"),
) as { lessons: { url: string; slug: string }[] };

// What only a buyer may be told.
const CLAIMS = /confirmed|thank you|payment went through|now on your account/i;

test.use({ baseURL: AUTH_ORIGIN });
test.beforeEach(({ page }) => keepOffTheNetwork(page));

// The page waits a moment before it says anything short of a confirmation.
const LATER = { timeout: 15_000 };

const heading = (page: Page) => page.getByRole("heading", { level: 1 });
const main = (page: Page) => page.locator("main");
// The text on show: toContainText would read the hidden messages too.
const shown = (page: Page) => main(page).innerText();

const markRead = async (context: BrowserContext, ...indexes: number[]) => {
  for (const i of indexes) {
    const response = await context.request.post(`${AUTH_ORIGIN}/api/lesson-reads`, {
      data: { lessonId: `block-chords/${lessons[i].slug}` },
    });
    expect(response.status()).toBe(201);
  }
};

test.describe("The course is on the account", () => {
  for (const [held, how] of [
    ["block_chords", "Lifetime"],
    ["all_access", "Monthly"],
  ]) {
    test(`with ${how}, it confirms the purchase and says how to get to the lessons`, async ({ page, context }) => {
      await signIn(context);
      await standInForRevenueCat(page, { held: [held] });
      await page.goto(PAGE);
      await expect(heading(page)).toHaveText("Your purchase is confirmed");
      await expect(main(page).getByText(/payment went through/)).toBeVisible();
      await expect(main(page).getByText(/signed in to this account/)).toBeVisible();
      await expect(main(page).getByRole("link", { name: "course page" })).toHaveAttribute("href", COURSE);
      for (const plan of plans) expect(await shown(page)).not.toContain(plan.price);

      await page.reload();
      await expect(heading(page)).toHaveText("Your purchase is confirmed");
    });
  }

  test("the button continues at the first unread lesson, a free one", async ({ page, context }) => {
    await signIn(context);
    await markRead(context, 0);
    await standInForRevenueCat(page, { held: ["block_chords"] });
    await page.goto(PAGE);
    await main(page).getByRole("link", { name: "Continue where you left off" }).click();
    await expect(page).toHaveURL(`${AUTH_ORIGIN}${lessons[1].url}`);
  });

  test("the first unread lesson counts, not the furthest one read", async ({ page, context }) => {
    await signIn(context);
    await markRead(context, 1, 2, 3);
    await standInForRevenueCat(page, { held: ["all_access"] });
    await page.goto(PAGE);
    await expect(main(page).getByRole("link", { name: "Continue where you left off" })).toHaveAttribute(
      "href",
      lessons[0].url,
    );
  });

  test("with nothing read yet, the button starts the course as the course page does", async ({ page, context }) => {
    await signIn(context);
    await standInForRevenueCat(page, { held: ["block_chords"] });
    await page.goto(COURSE);
    const start = await page.getByRole("link", { name: "Start the course" }).getAttribute("href");
    await page.goto(PAGE);
    await expect(main(page).getByRole("link", { name: "Start the course" })).toHaveAttribute("href", start!);
  });
});

test.describe("The address alone never claims a payment", () => {
  test("while the account is being looked up", async ({ page, context }) => {
    await signIn(context);
    await standInForRevenueCat(page, { held: ["block_chords"], customerInfoWaits: true });
    await page.goto(PAGE);
    await expect(heading(page)).toHaveText("Checking your purchase");
    expect(await shown(page)).not.toMatch(CLAIMS);
    await expect(page).not.toHaveTitle(CLAIMS);

    await page.evaluate(() => (window as unknown as { __answer: () => void }).__answer());
    await expect(heading(page)).toHaveText("Your purchase is confirmed");
  });

  test("signed out, it asks the visitor to sign in, and back here", async ({ page }) => {
    await page.goto(PAGE);
    await expect(heading(page)).toHaveText("Sign in to see your purchase");
    expect(await shown(page)).not.toMatch(CLAIMS);
    await expect(main(page).getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      `/account/sign-in/?next=${encodeURIComponent(PAGE)}`,
    );
  });

  test("signed in without the course, it says the course is not there, and leads to the plans", async ({
    page,
    context,
  }) => {
    await signIn(context);
    await standInForRevenueCat(page);
    await page.goto(PAGE);
    await expect(heading(page)).toHaveText("The course isn't on this account yet", LATER);
    const text = await shown(page);
    expect(text).not.toMatch(CLAIMS);
    // It may still be someone who has just paid, so it never says they have not.
    expect(text).toContain("don't buy it again");
    expect(text).toContain("support@jazzjam.app");
    await expect(main(page).getByRole("link", { name: "See the plans" })).toHaveAttribute(
      "href",
      "/courses/block-chords/buy/#plans",
    );
  });

  test("without JavaScript", async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false, baseURL: AUTH_ORIGIN });
    const page = await context.newPage();
    await keepOffTheNetwork(page);
    await page.goto(PAGE);
    const text = await shown(page);
    expect(text).toContain("needs JavaScript");
    expect(text).not.toMatch(CLAIMS);
    await context.close();
  });

  test("it is kept out of search results", async ({ page }) => {
    await page.goto(PAGE);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex");
  });
});

test.describe("Someone who has paid is never told they have not", () => {
  test("a purchase that lands late is confirmed by itself", async ({ page, context }) => {
    await signIn(context);
    await standInForRevenueCat(page);
    await page.goto(PAGE);
    await expect(heading(page)).toHaveText("The course isn't on this account yet", LATER);
    await page.evaluate(() => (window as unknown as { __held: string[] }).__held.push("all_access"));
    await expect(heading(page)).toHaveText("Your purchase is confirmed", LATER);
  });

  test("when the account cannot be looked up, it says that, and looks again", async ({ page, context }) => {
    await signIn(context);
    await standInForRevenueCat(page, { held: ["block_chords"], customerInfoFails: true });
    await page.goto(PAGE);
    await expect(heading(page)).toHaveText("We couldn't check your purchase", LATER);
    const text = await shown(page);
    expect(text).not.toMatch(CLAIMS);
    expect(text).toContain("don't buy the course again");
    expect(text).toContain("support@jazzjam.app");

    await page.evaluate(() => {
      (window as unknown as { __stand: { customerInfoFails: boolean } }).__stand.customerInfoFails = false;
    });
    await expect(heading(page)).toHaveText("Your purchase is confirmed", LATER);
  });

  for (const [what, stall] of [
    ["RevenueCat", (page: Page) => standInForRevenueCat(page, { held: ["block_chords"], customerInfoStalls: true })],
    ["the Worker", (page: Page) => page.route("**/billing/config", () => {})],
  ] as const) {
    test(`a check ${what} never answers says so, and does not go on for ever`, async ({ page, context }) => {
      await signIn(context);
      await standInForRevenueCat(page, { held: ["block_chords"] });
      await stall(page);
      await page.goto(PAGE);
      await expect(heading(page)).toHaveText("We couldn't check your purchase", LATER);
      const text = await shown(page);
      expect(text).not.toMatch(CLAIMS);
      expect(text).toContain("don't buy the course again");
      expect(text).toContain("support@jazzjam.app");

      // It has not given up: the next look that is answered confirms the purchase.
      await page.unroute("**/billing/config");
      await page.evaluate(() => {
        (window as unknown as { __stand: { customerInfoStalls: boolean } }).__stand.customerInfoStalls = false;
      });
      await expect(heading(page)).toHaveText("Your purchase is confirmed", { timeout: 25_000 });
    });
  }

  // It stops after a few minutes, and what it says must still be true then.
  test("it says that it looks for a few minutes only, and what to do after that", async ({ page, context }) => {
    await signIn(context);
    await standInForRevenueCat(page);
    await page.goto(PAGE);
    await expect(heading(page)).toHaveText("The course isn't on this account yet", LATER);
    await expect(main(page)).toContainText(/keeps looking for a few minutes; after that, reload it to look again/);
  });

  test("an outage that cannot say who is signed in is not taken for signed out", async ({ page, context }) => {
    await signIn(context);
    await page.route("**/billing/config", (route) => route.fulfill({ status: 503, json: { error: "unavailable" } }));
    await page.goto(PAGE);
    await expect(heading(page)).toHaveText("We couldn't check your purchase", LATER);
  });

  // Signing in or out elsewhere can change whose purchase this is.
  test("brought back by the browser as it was left, it looks at the account again", async ({ page, context }) => {
    await signIn(context);
    await standInForRevenueCat(page, { held: ["block_chords"] });
    await page.goto(PAGE);
    await expect(heading(page)).toHaveText("Your purchase is confirmed");
    await context.clearCookies();
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await expect(heading(page)).toHaveText("Sign in to see your purchase");
  });
});
