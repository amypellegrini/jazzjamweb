import { test, expect, type BrowserContext, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Buying the Block Chords course from its buy page (amypellegrini/jazzjamweb#98): each
// plan's button opens the RevenueCat checkout for that plan, as the signed-in student.
//
// Run against tests/support/auth-harness.mjs: the real Worker in its sandbox billing
// environment, with a fake Supabase. The RevenueCat SDK is replaced by a stand-in that
// records the checkouts it is asked to open, so nothing here reaches RevenueCat or Paddle
// and no payment is ever made. What a real checkout looks like, and that a real payment
// grants the entitlement, are for the manual verification on the issue.
const AUTH_ORIGIN = `http://localhost:${process.env.PLAYWRIGHT_AUTH_PORT ?? 8788}`;
const FAKE = `${AUTH_ORIGIN}/__fake-supabase`;
const BUY = "/courses/block-chords/buy/";
const SDK = "/assets/vendor/revenuecat/purchases.es.js";

type Plan = { id: string; name: string };
const plans: Plan[] = JSON.parse(
  readFileSync(join(__dirname, "..", "src", "_data", "shared.json"), "utf8"),
).web.plans;
const planNamed = (id: string) => plans.find((plan) => plan.id === id)!;

// What each plan sells, as set up in RevenueCat (docs/billing-setup.md).
const SELLS: Record<string, { offering: string; package: string; grants: string }> = {
  lifetime: { offering: "block_chords", package: "$rc_lifetime", grants: "block_chords" },
  monthly: { offering: "all-access", package: "$rc_monthly", grants: "all_access" },
};

test.use({ baseURL: AUTH_ORIGIN });

let counter = 0;
async function signIn(context: BrowserContext) {
  const email = `buyer-${Date.now()}-${++counter}@example.com`;
  const response = await context.request.post(`${FAKE}/__control/sessions`, { data: { email } });
  const session = await response.json();
  await context.addCookies([
    { name: "jj_at", value: session.access_token, url: AUTH_ORIGIN, httpOnly: true, secure: true, sameSite: "Lax" },
    { name: "jj_rt", value: session.refresh_token, url: AUTH_ORIGIN, httpOnly: true, secure: true, sameSite: "Lax" },
  ]);
  return { email, userId: session.user.id as string };
}

type Checkout = { offering: string; package: string; appUserId: string; customerEmail: string };
type Stand = {
  // What RevenueCat says the student holds: entitlement ids.
  held?: string[];
  // "cancel": the student closes the checkout; otherwise they pay. "unconfirmed": the SDK
  // then gives up asking RevenueCat how the payment went, before the entitlement has landed;
  // "landed": the same, but the entitlement is there by the time the page looks; "open":
  // the checkout stays open.
  checkout?: "pay" | "cancel" | "unconfirmed" | "landed" | "open";
  // RevenueCat answers what the student holds only once the test calls __answer().
  customerInfoWaits?: boolean;
  // RevenueCat cannot be asked what the student holds.
  customerInfoFails?: boolean;
};

// The slice of the RevenueCat SDK the site uses. A checkout that is paid for grants the
// entitlement its plan is set up to grant.
async function standInForRevenueCat(page: Page, stand: Stand = {}) {
  await page.addInitScript(
    ({ stand, sells }) => {
      const w = window as unknown as Record<string, unknown>;
      w.__stand = stand;
      w.__sells = sells;
      w.__checkouts = [];
      w.__held = [...(stand.held ?? [])];
      w.__asked = 0;
      w.__answered = stand.customerInfoWaits
        ? new Promise<void>((resolve) => (w.__answer = resolve))
        : Promise.resolve();
    },
    { stand, sells: SELLS },
  );
  await page.route(`**${SDK}`, (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `
        const info = () => ({
          entitlements: { active: Object.fromEntries(window.__held.map((id) => [id, { identifier: id, isSandbox: true }])) },
        });
        const offering = (plan) => ({
          identifier: plan.offering,
          availablePackages: [{ identifier: plan.package, offering: plan.offering, grants: plan.grants }],
        });
        export const Purchases = {
          configure(config) {
            return {
              getAppUserId: () => config.appUserId,
              isAnonymous: () => false,
              isSandbox: () => true,
              getCustomerInfo: async () => {
                window.__asked++;
                await window.__answered;
                if (window.__stand.customerInfoFails) throw new Error("RevenueCat is down");
                return info();
              },
              getOfferings: async () => ({
                current: { identifier: "default", availablePackages: [{ identifier: "$rc_annual", offering: "default" }] },
                all: Object.fromEntries(Object.values(window.__sells).map((plan) => [plan.offering, offering(plan)])),
              }),
              purchase: async ({ rcPackage, customerEmail }) => {
                window.__checkouts.push({
                  offering: rcPackage.offering,
                  package: rcPackage.identifier,
                  appUserId: config.appUserId,
                  customerEmail,
                });
                if (window.__stand.checkout === "cancel") throw Object.assign(new Error("cancelled"), { errorCode: 1 });
                if (window.__stand.checkout === "open") return new Promise(() => {});
                const givesUp = () =>
                  Object.assign(new Error("Max attempts reached trying to get successful purchase status"), { errorCode: 0 });
                if (window.__stand.checkout === "unconfirmed") throw givesUp();
                window.__held.push(rcPackage.grants);
                if (window.__stand.checkout === "landed") throw givesUp();
                return { customerInfo: info() };
              },
            };
          },
        };`,
    }),
  );
}

const checkouts = (page: Page) =>
  page.evaluate(() => (window as unknown as { __checkouts: Checkout[] }).__checkouts);

const cta = (page: Page, id: string) =>
  page.locator(`[data-plan="${id}"]`).getByRole("button", { name: `${planNamed(id).name}: Buy now`, exact: true });

test.beforeEach(async ({ page }) => {
  await page.route("https://plausible.io/**", (route) => route.fulfill({ body: "" }));
  // Nothing may reach RevenueCat or Paddle from a test run.
  await page.route(/https:\/\/[^/]*(revenuecat|paddle)\.com\//, (route) => route.abort());
});

test.describe("Each plan's button opens the checkout for that plan", () => {
  for (const id of Object.keys(SELLS)) {
    test(`signed in, pressing ${id} opens the checkout for it, as the student`, async ({ page, context }) => {
      expect(planNamed(id)).toBeTruthy();
      const { email, userId } = await signIn(context);
      await standInForRevenueCat(page);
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
    await standInForRevenueCat(page);
    await page.goto(BUY);
    await cta(page, "lifetime").focus();
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await checkouts(page)).length).toBe(1);
  });
});

test.describe("After the checkout", () => {
  for (const id of Object.keys(SELLS)) {
    test(`a completed payment for ${id} shows the course is now the student's, and sells nothing more`, async ({
      page,
      context,
    }) => {
      await signIn(context);
      await standInForRevenueCat(page);
      await page.goto(BUY);
      await cta(page, id).click();

      const owned = page.locator("[data-buy-owned]");
      await expect(owned).toBeVisible();
      await expect(owned).toContainText("Thank you");
      await expect(owned.getByRole("link", { name: "Go to the course" })).toHaveAttribute(
        "href",
        "/courses/block-chords/",
      );
      await expect(page.locator("[data-buy-plan]:visible")).toHaveCount(0);

      // Back on the page later, the same account is not sold the course again.
      await page.addInitScript((grants) => {
        (window as unknown as { __held: string[] }).__held = [grants];
      }, SELLS[id].grants);
      await page.reload();
      await expect(page.locator("[data-buy-owned]")).toContainText("You already have this course");
      await expect(page.locator("[data-buy-plan]:visible")).toHaveCount(0);
    });
  }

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

    // The payment had gone through: the entitlement lands, and the page finds it by itself.
    await page.evaluate(() => {
      (window as unknown as { __held: string[] }).__held.push("block_chords");
    });
    await expect(page.locator("[data-buy-owned]")).toContainText("Thank you", { timeout: 15_000 });
    await expect(status).toBeHidden();
    await expect(page.locator("[data-buy-plan]:visible")).toHaveCount(0);
    expect(await checkouts(page)).toHaveLength(1);
  });

  test("a checkout that fails after the course reached the account says the payment went through", async ({
    page,
    context,
  }) => {
    await signIn(context);
    await standInForRevenueCat(page, { checkout: "landed" });
    await page.goto(BUY);
    await cta(page, "monthly").click();

    await expect(page.locator("[data-buy-owned]")).toContainText("Thank you");
    await expect(page.locator("[data-buy-status]")).toBeHidden();
    await expect(page.locator("[data-buy-plan]:visible")).toHaveCount(0);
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
    await standInForRevenueCat(page);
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
    await standInForRevenueCat(page);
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
