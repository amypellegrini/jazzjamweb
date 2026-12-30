import { test, expect, type Page } from "@playwright/test";
import {
  AUTH_ORIGIN,
  FAKE,
  SDK,
  SELLS,
  checkouts,
  keepOffTheNetwork,
  planNamed,
  plans,
  signIn,
  standInForRevenueCat,
} from "./support/revenuecat-stand-in";

// Buying the Block Chords course from its buy page (amypellegrini/jazzjamweb#98): each
// plan's button opens the RevenueCat checkout for that plan, as the signed-in student.
//
// Run against tests/support/auth-harness.mjs: the real Worker in its sandbox billing
// environment, with a fake Supabase. The RevenueCat SDK is replaced by a stand-in
// (tests/support/revenuecat-stand-in.ts), so nothing here reaches RevenueCat or Paddle and
// no payment is ever made. What a real checkout looks like, and that a real payment
// grants the entitlement, are for the manual verification on the issue.
const BUY = "/courses/block-chords/buy/";
const CONFIRMATION = `${AUTH_ORIGIN}${BUY}confirmation/`;

test.use({ baseURL: AUTH_ORIGIN });

// The page gives the SDK a moment to finish before it steps in.
const LATER = { timeout: 15_000 };

const cta = (page: Page, id: string) =>
  page.locator(`[data-plan="${id}"]`).getByRole("button", { name: `${planNamed(id).name}: Buy now`, exact: true });

test.beforeEach(({ page }) => keepOffTheNetwork(page));

test.describe("Each plan's button opens the checkout for that plan", () => {
  for (const id of Object.keys(SELLS)) {
    test(`signed in, pressing ${id} opens the checkout for it, as the student`, async ({ page, context }) => {
      expect(planNamed(id)).toBeTruthy();
      const { email, userId } = await signIn(context);
      await standInForRevenueCat(page, { checkout: "open" });
      await page.goto(BUY);

      await cta(page, id).click();

      await expect.poll(() => checkouts(page)).toEqual([
        { offering: SELLS[id].offering, package: SELLS[id].package, appUserId: userId, customerEmail: email },
      ]);
    });
  }

  test("the page's own check finishing does not put the buttons back under an open checkout", async ({
    page,
    context,
  }) => {
    await signIn(context);
    await standInForRevenueCat(page, { customerInfoWaits: true, checkout: "open" });
    await page.goto(BUY);
    await page.waitForFunction(() => (window as unknown as { __asked: number }).__asked > 0);
    await cta(page, "monthly").click();
    await page.evaluate(() => (window as unknown as { __answer: () => void }).__answer());

    await expect.poll(async () => (await checkouts(page)).length).toBe(1);
    for (const plan of plans) await expect(cta(page, plan.id)).toBeDisabled();
  });

  test("every plan on the page has a button that buys", async ({ page }) => {
    await page.goto(BUY);
    expect(plans.map((plan) => plan.id).sort()).toEqual(Object.keys(SELLS).sort());
    for (const plan of plans) {
      const button = cta(page, plan.id);
      await expect(button).toBeVisible();
      await expect(button).toBeEnabled();
      await expect(button).not.toHaveAttribute("aria-disabled", "true");
      await expect(button).toHaveCSS("cursor", "pointer");
    }
  });

  test("works from the keyboard", async ({ page, context }) => {
    await signIn(context);
    await standInForRevenueCat(page, { checkout: "open" });
    await page.goto(BUY);
    await cta(page, "lifetime").focus();
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await checkouts(page)).length).toBe(1);
  });
});

test.describe("After the checkout", () => {
  for (const id of Object.keys(SELLS)) {
    test(`a completed payment for ${id} leads to the confirmation page by itself, and sells nothing more`, async ({
      page,
      context,
    }) => {
      await signIn(context);
      await standInForRevenueCat(page);
      await page.goto(BUY);
      await cta(page, id).click();

      await expect(page).toHaveURL(CONFIRMATION);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your purchase is confirmed");

      // Back on the buy page later, the same account is not sold the course again.
      await page.goto(BUY);
      await expect(page.locator("[data-buy-owned]")).toContainText("You already have this course");
      await expect(page.locator("[data-buy-plan]:visible")).toHaveCount(0);
    });
  }

  // The SDK adds a history entry of its own when a checkout opens, so Back reaches the buy page.
  test("Back from the confirmation page offers nothing more to buy", async ({ page, context }) => {
    await signIn(context);
    await standInForRevenueCat(page);
    await page.goto(BUY);
    await cta(page, "lifetime").click();
    await expect(page).toHaveURL(CONFIRMATION);
    await page.goBack();
    await expect(page).toHaveURL(`${AUTH_ORIGIN}${BUY}`);
    await expect(page.locator("[data-buy-owned]")).toContainText("You already have this course");
    await expect(page.locator("[data-buy-plan]:visible")).toHaveCount(0);
  });

  // A browser may bring the buy page back exactly as it was left, mid-purchase. Playwright's never
  // does, so the way out is held shut and the page told that it was brought back.
  test("the buy page, brought back as it was left, looks at the account again", async ({ page, context }) => {
    await signIn(context);
    await standInForRevenueCat(page);
    await page.route(CONFIRMATION, () => {});
    await page.addInitScript(() => {
      setInterval(() => {
        if (!sessionStorage.getItem("__bought") || sessionStorage.getItem("__back")) return;
        sessionStorage.setItem("__back", "yes");
        setTimeout(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })), 300);
      }, 50);
    });
    await page.goto(BUY);
    await cta(page, "monthly").click();
    await expect(page.locator("[data-buy-owned]")).toContainText("You already have this course");
    await expect(page.locator("[data-buy-plan]:visible")).toHaveCount(0);
  });

  test("closing the checkout without paying leaves the plans as they were, with no error", async ({
    page,
    context,
  }) => {
    await signIn(context);
    await standInForRevenueCat(page, { checkout: "cancel" });
    await page.goto(BUY);
    await cta(page, "monthly").click();
    await expect.poll(async () => (await checkouts(page)).length).toBe(1);

    for (const plan of plans) await expect(cta(page, plan.id)).toBeEnabled();
    await expect(page.locator("[data-buy-status]")).toBeHidden();
    await expect(page.locator("[data-buy-owned]")).toBeHidden();
  });

  // Once the checkout has opened, the SDK can fail after the card was charged: it polls
  // RevenueCat for the outcome, and gives up on a network error or after enough tries.
  test("a checkout that fails once open never says nothing was charged, and sells nothing more while it is unclear", async ({
    page,
    context,
  }) => {
    await signIn(context);
    await standInForRevenueCat(page, { checkout: "unconfirmed" });
    await page.goto(BUY);
    await cta(page, "lifetime").click();

    const status = page.locator("[data-buy-status]");
    await expect(status).toBeVisible();
    await expect(status).toContainText("couldn't confirm");
    await expect(status).toContainText("support@jazzjam.app");
    await expect(status).not.toContainText("not been charged");
    await expect(status).not.toContainText(/try again/i);
    await expect(page.locator("[data-buy-owned]")).toBeHidden();
    for (const plan of plans) await expect(cta(page, plan.id)).toBeDisabled();

    expect(await checkouts(page)).toHaveLength(1);

    // The payment had gone through: the entitlement lands, and the page finds it by itself.
    await page.evaluate(() => {
      (window as unknown as { __held: string[] }).__held.push("block_chords");
      sessionStorage.setItem("__bought", JSON.stringify(["block_chords"]));
    });
    await expect(page).toHaveURL(CONFIRMATION, { timeout: 15_000 });
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your purchase is confirmed");
  });

  test("a checkout that fails after the course reached the account leads to the confirmation page too", async ({
    page,
    context,
  }) => {
    await signIn(context);
    await standInForRevenueCat(page, { checkout: "landed" });
    await page.goto(BUY);
    await cta(page, "monthly").click();

    await expect(page).toHaveURL(CONFIRMATION);
  });

  // After a payment the SDK takes its checkout away and asks for the customer once more. When
  // that one request fails it never settles (tests/revenuecat-sdk.spec.ts).
  test("a paid checkout the SDK never finishes leads to the confirmation page by itself", async ({ page, context }) => {
    await signIn(context);
    await standInForRevenueCat(page, { checkout: "stuck" });
    await page.goto(BUY);
    await cta(page, "lifetime").click();

    await expect(page).toHaveURL(CONFIRMATION, LATER);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your purchase is confirmed");
  });

  test("a paid checkout the SDK never finishes, on an account that cannot be looked up, says not to buy again", async ({
    page,
    context,
  }) => {
    await signIn(context);
    await standInForRevenueCat(page, { checkout: "stuck", customerInfoStalls: true });
    await page.goto(BUY);
    await cta(page, "monthly").click();

    const status = page.locator("[data-buy-status]");
    await expect(status).toContainText("please don't buy again", LATER);
    await expect(status).toContainText("support@jazzjam.app");
    await expect(status).not.toContainText(/try again/i);
    for (const plan of plans) await expect(cta(page, plan.id)).toBeDisabled();

    // One look that never answers does not stop the next ones.
    await page.evaluate(() => {
      (window as unknown as { __stand: { customerInfoStalls: boolean } }).__stand.customerInfoStalls = false;
    });
    await expect(page).toHaveURL(CONFIRMATION, { timeout: 25_000 });
  });

  // The SDK goes on taking Back for the student closing the checkout, even once they have paid.
  test("Back once a paid checkout has gone does not put the plans back on sale", async ({ page, context }) => {
    await signIn(context);
    await standInForRevenueCat(page, { checkout: "stuck", customerInfoStalls: true });
    await page.goto(BUY);
    await cta(page, "lifetime").click();
    await expect(page.locator(".rcb-ui-root")).toBeEmpty();
    await page.evaluate(() => history.back());

    await expect(page.locator("[data-buy-status]")).toContainText("please don't buy again");
    for (const plan of plans) await expect(cta(page, plan.id)).toBeDisabled();
  });

  test("a checkout that is still open is not taken for a paid one", async ({ page, context }) => {
    await signIn(context);
    await standInForRevenueCat(page, { checkout: "open" });
    await page.clock.install();
    await page.goto(BUY);
    await cta(page, "lifetime").click();
    await expect.poll(async () => (await checkouts(page)).length).toBe(1);
    await page.clock.runFor(120_000);

    await expect(page).toHaveURL(`${AUTH_ORIGIN}${BUY}`);
    await expect(page.locator("[data-buy-status]")).toBeHidden();
    // Closed without paying after all: the plans are for sale again.
    await page.evaluate(() => history.back());
    for (const plan of plans) await expect(cta(page, plan.id)).toBeEnabled();
    await page.clock.runFor(120_000);
    await expect(page.locator("[data-buy-status]")).toBeHidden();
  });
});

test.describe("A signed-out visitor is asked to sign in first", () => {
  test("pressing a plan leads to sign-in, with the way back to that plan, and loads no SDK", async ({ page }) => {
    const sdkRequests: string[] = [];
    page.on("request", (request) => {
      if (new URL(request.url()).pathname === SDK) sdkRequests.push(request.url());
    });
    await page.goto(BUY);
    await cta(page, "monthly").click();

    await expect(page).toHaveURL(
      `${AUTH_ORIGIN}/account/sign-in/?next=${encodeURIComponent(`${BUY}?plan=monthly#plans`)}`,
    );
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(sdkRequests).toEqual([]);
  });

  test("signing in with the form brings them back and opens the checkout for the plan they pressed", async ({
    page,
    context,
  }) => {
    const email = `returning-${Date.now()}@example.com`;
    const password = "correct horse battery staple";
    await context.request.post(`${FAKE}/__control/users`, { data: { email, password } });
    await standInForRevenueCat(page, { checkout: "open" });
    await page.goto(BUY);
    await cta(page, "lifetime").click();
    await expect(page).toHaveURL(/\/account\/sign-in\/\?next=/);

    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();

    await expect.poll(() => checkouts(page)).toEqual([
      expect.objectContaining({ offering: "block_chords", package: "$rc_lifetime", customerEmail: email }),
    ]);
    // The plan is not left in the address: reloading the page opens no second checkout.
    await expect(page).toHaveURL(`${AUTH_ORIGIN}${BUY}#plans`);
  });

  // Back from sign-in, the page asks what the account holds before it opens the checkout.
  test("a plan pressed while the way back to another is still being checked opens no second checkout", async ({
    page,
    context,
  }) => {
    await signIn(context);
    await standInForRevenueCat(page, { customerInfoWaits: true, checkout: "open" });
    await page.goto(`${BUY}?plan=lifetime#plans`);
    await page.waitForFunction(() => (window as unknown as { __asked: number }).__asked > 0);

    await page.locator('[data-buy-plan="monthly"]').evaluate((button: HTMLButtonElement) => button.click());
    for (const plan of plans) await expect.soft(cta(page, plan.id)).toBeDisabled();
    await page.evaluate(() => (window as unknown as { __answer: () => void }).__answer());

    await expect.poll(async () => (await checkouts(page)).length).toBeGreaterThan(0);
    await page.waitForLoadState("networkidle");
    expect((await checkouts(page)).map((checkout) => checkout.package)).toEqual([SELLS.lifetime.package]);
    // Its checkout is still open, so nothing else can be bought.
    for (const plan of plans) await expect(cta(page, plan.id)).toBeDisabled();
  });

  // The plan is already out of the address by then, so dropping it here would lose it for good.
  test("one failed look at the account on the way back still opens the checkout for the plan", async ({
    page,
    context,
  }) => {
    await signIn(context);
    await standInForRevenueCat(page, { checkout: "open" });
    let refused = 0;
    await page.route("**/billing/config", (route) =>
      refused++ ? route.fallback() : route.fulfill({ status: 503, json: { error: "unavailable" } }),
    );
    await page.goto(`${BUY}?plan=monthly#plans`);

    await expect.poll(() => checkouts(page)).toEqual([
      expect.objectContaining({ offering: SELLS.monthly.offering, package: SELLS.monthly.package }),
    ]);
  });

  test("when the account cannot be looked at on the way back, the page says so and offers the plans", async ({
    page,
    context,
  }) => {
    await signIn(context);
    await standInForRevenueCat(page, { customerInfoFails: true });
    await page.goto(`${BUY}?plan=lifetime#plans`);

    const status = page.locator("[data-buy-status]");
    await expect(status).toContainText("you have not been charged");
    await expect(status).toContainText("support@jazzjam.app");
    for (const plan of plans) await expect(cta(page, plan.id)).toBeEnabled();
    expect(await checkouts(page)).toEqual([]);
  });

  test("a link back to a plan opens nothing for someone who is still signed out", async ({ page }) => {
    await standInForRevenueCat(page);
    await page.goto(`${BUY}?plan=lifetime#plans`);
    await expect(cta(page, "lifetime")).toBeEnabled();
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveURL(`${AUTH_ORIGIN}${BUY}#plans`);
    expect(await checkouts(page)).toEqual([]);
  });

  test("a link back to a plan the page does not sell opens nothing", async ({ page, context }) => {
    await signIn(context);
    await standInForRevenueCat(page);
    await page.goto(`${BUY}?plan=constructor`);
    await page.waitForLoadState("networkidle");
    expect(await checkouts(page)).toEqual([]);
    await expect(page.locator("[data-buy-status]")).toBeHidden();
  });
});

test.describe("An account that already owns the course cannot buy it again", () => {
  for (const [held, how] of [
    ["block_chords", "bought the course"],
    ["all_access", "subscribes"],
  ]) {
    test(`an account that ${how} sees that it has the course, and no plan button`, async ({ page, context }) => {
      await signIn(context);
      await standInForRevenueCat(page, { held: [held] });
      await page.goto(BUY);

      const owned = page.locator("[data-buy-owned]");
      await expect(owned).toBeVisible();
      await expect(owned).toContainText("You already have this course");
      await expect(owned.getByRole("link", { name: "Go to the course" })).toHaveAttribute(
        "href",
        "/courses/block-chords/",
      );
      await expect(page.locator("[data-buy-plan]:visible")).toHaveCount(0);
      expect(await checkouts(page)).toEqual([]);
    });
  }

  // The page was opened before the course was bought (in another tab, say), so its buttons
  // are still there: pressing one checks again, and sells nothing.
  test("a plan pressed on a page opened before the purchase opens no checkout", async ({ page, context }) => {
    await signIn(context);
    await standInForRevenueCat(page);
    await page.goto(BUY);
    await expect(cta(page, "lifetime")).toBeEnabled();
    await page.waitForLoadState("networkidle");
    await page.evaluate(() => {
      (window as unknown as { __held: string[] }).__held = ["block_chords"];
    });

    await cta(page, "monthly").click();

    await expect(page.locator("[data-buy-owned]")).toContainText("You already have this course");
    await expect(page.locator("[data-buy-plan]:visible")).toHaveCount(0);
    expect(await checkouts(page)).toEqual([]);
  });

  test("when what the account holds cannot be checked, pressing a plan opens no checkout and says so", async ({
    page,
    context,
  }) => {
    await signIn(context);
    await standInForRevenueCat(page, { customerInfoFails: true });
    await page.goto(BUY);
    await cta(page, "lifetime").click();

    const status = page.locator("[data-buy-status]");
    await expect(status).toContainText("support@jazzjam.app");
    // No checkout ever opened, so this one can say so, and pressing again is safe.
    await expect(status).toContainText("you have not been charged");
    expect(await checkouts(page)).toEqual([]);
    for (const plan of plans) await expect(cta(page, plan.id)).toBeEnabled();
  });

  test("an account with nothing bought sees the plans, and no such message", async ({ page, context }) => {
    await signIn(context);
    await standInForRevenueCat(page);
    await page.goto(BUY);
    await page.waitForLoadState("networkidle");
    await expect(page.locator("[data-buy-owned]")).toBeHidden();
    for (const plan of plans) await expect(cta(page, plan.id)).toBeVisible();
  });
});
