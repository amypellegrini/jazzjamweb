import { test, expect, type BrowserContext } from "@playwright/test";

// The purchase wiring (src/assets/js/billing/purchases.mjs) in a real browser, against
// tests/support/auth-harness.mjs: the real Worker in its sandbox billing environment,
// with a fake Supabase. Nothing here reaches RevenueCat or Paddle. These tests call the
// module directly; the buy page that calls it for students is
// tests/block-chords-buy-checkout.spec.ts.
const AUTH_ORIGIN = `http://localhost:${process.env.PLAYWRIGHT_AUTH_PORT ?? 8788}`;
const FAKE = `${AUTH_ORIGIN}/__fake-supabase`;
const MODULE = "/assets/js/billing/purchases.mjs";
const SDK = "/assets/vendor/revenuecat/purchases.es.js";
const LESSON = "/courses/block-chords/";

test.use({ baseURL: AUTH_ORIGIN });

let counter = 0;
function uniqueEmail() {
  return `buyer-${Date.now()}-${++counter}@example.com`;
}

// Signs the browser in the way a finished sign-in leaves it, and says who as.
async function signIn(context: BrowserContext) {
  const email = uniqueEmail();
  const response = await context.request.post(`${FAKE}/__control/sessions`, { data: { email } });
  const session = await response.json();
  await context.addCookies([
    { name: "jj_at", value: session.access_token, url: AUTH_ORIGIN, httpOnly: true, secure: true, sameSite: "Lax" },
    { name: "jj_rt", value: session.refresh_token, url: AUTH_ORIGIN, httpOnly: true, secure: true, sameSite: "Lax" },
  ]);
  return { email, userId: session.user.id as string };
}

test.describe("Purchases", () => {
  test.beforeEach(async ({ page }) => {
    await page.route("https://plausible.io/**", (route) => route.fulfill({ body: "" }));
    // The SDK must not reach RevenueCat from a test run.
    await page.route(/https:\/\/[^/]*revenuecat\.com\//, (route) => route.abort());
  });

  test("a signed-out visitor who starts a purchase is sent to sign in, and the SDK is never fetched", async ({
    page,
  }) => {
    const sdkRequests: string[] = [];
    page.on("request", (request) => {
      if (new URL(request.url()).pathname === SDK) sdkRequests.push(request.url());
    });
    await page.goto(LESSON);

    const outcome = await page.evaluate(async (module) => {
      const { startPurchase } = await import(module);
      return startPurchase().then(
        () => "started",
        (error: { code?: string }) => error.code,
      );
    }, MODULE);

    expect(outcome).toBe("signed_out");
    await expect(page).toHaveURL(`${AUTH_ORIGIN}/account/sign-in/?next=${encodeURIComponent(LESSON)}`);
    expect(sdkRequests).toEqual([]);
  });

  test("a signed-out visitor is given no key or user id to buy with", async ({ page }) => {
    const response = await page.request.get("/billing/config");
    expect(response.status()).toBe(401);
    expect(await response.json()).toEqual({ error: "signed_out" });
  });

  test("a signed-in student's SDK is configured with their Supabase user id", async ({ page, context }) => {
    const { userId } = await signIn(context);
    await page.route(`**${SDK}`, (route) =>
      route.fulfill({
        contentType: "text/javascript",
        body: `export const Purchases = {
          configure(config) {
            window.__configuredWith = config;
            return { getAppUserId: () => config.appUserId, isAnonymous: () => false, isSandbox: () => false };
          },
        };`,
      }),
    );
    await page.goto(LESSON);

    await page.evaluate(async (module) => {
      const { purchases } = await import(module);
      await purchases();
    }, MODULE);

    const configuredWith = await page.evaluate(() => (window as unknown as { __configuredWith: unknown }).__configuredWith);
    expect(configuredWith).toEqual({ apiKey: "pdl_PlaywrightSandboxKey", appUserId: userId });
  });

  // One student opens the page; they sign out and another signs in from a second tab;
  // the purchase is then started on the first page, which was never reloaded.
  test("a page left open across a change of account opens the checkout as whoever is signed in now", async ({
    page,
    context,
  }) => {
    const first = await signIn(context);
    await page.route(`**${SDK}`, (route) =>
      route.fulfill({
        contentType: "text/javascript",
        body: `window.__purchasedAs = [];
        export const Purchases = {
          configure(config) {
            return {
              getAppUserId: () => config.appUserId,
              isAnonymous: () => false,
              isSandbox: () => false,
              getOfferings: async () => ({ current: { availablePackages: [{ identifier: "test" }] }, all: {} }),
              purchase: async ({ customerEmail }) => {
                window.__purchasedAs.push({ appUserId: config.appUserId, customerEmail });
                return {};
              },
            };
          },
        };`,
      }),
    );
    await page.goto(LESSON);
    const configuredAs = await page.evaluate(async (module) => {
      const { purchases } = await import(module);
      return (await purchases()).getAppUserId();
    }, MODULE);
    expect(configuredAs).toBe(first.userId);

    await context.clearCookies();
    const second = await signIn(context);
    expect(second.userId).not.toBe(first.userId);

    await page.evaluate(async (module) => {
      const { startPurchase } = await import(module);
      await startPurchase();
    }, MODULE);

    const purchasedAs = await page.evaluate(() => (window as unknown as { __purchasedAs: unknown }).__purchasedAs);
    expect(purchasedAs).toEqual([{ appUserId: second.userId, customerEmail: second.email }]);
  });

  test("the SDK the site serves accepts that configuration and is not anonymous", async ({ page, context }) => {
    const { userId } = await signIn(context);
    await page.goto(LESSON);

    const configured = await page.evaluate(async (module) => {
      const { purchases } = await import(module);
      const instance = await purchases();
      return { appUserId: instance.getAppUserId(), anonymous: instance.isAnonymous() };
    }, MODULE);

    expect(configured).toEqual({ appUserId: userId, anonymous: false });
  });

  // The build puts the SDK at this path. The content type here is the Eleventy dev
  // server's: what Cloudflare sends in production is not something this can show.
  test("the build includes the SDK at the path the purchase code loads it from", async ({ page }) => {
    const response = await page.request.get(SDK);
    expect(response.status()).toBe(200);
    expect(await response.text()).toContain("Purchases");
  });

  test("no page loads the purchase code until there is something to buy", async ({ page }) => {
    const loaded: string[] = [];
    page.on("request", (request) => {
      const { pathname } = new URL(request.url());
      if (pathname === SDK || pathname === MODULE || pathname === "/billing/config") loaded.push(pathname);
    });
    for (const path of ["/", LESSON, "/account/"]) {
      await page.goto(path);
      await page.waitForLoadState("load");
    }
    expect(loaded).toEqual([]);
  });
});
