import { test, expect, type Page } from "@playwright/test";

// The page Paddle's default payment link points at (amypellegrini/jazzjamweb#138), against
// tests/support/auth-harness.mjs: the real Worker in its sandbox billing environment.
// Paddle.js is always a stub: nothing here reaches Paddle.
const AUTH_ORIGIN = `http://localhost:${process.env.PLAYWRIGHT_AUTH_PORT ?? 8788}`;
const PAGE = "/account/payment/";
const LINK = `${PAGE}?_ptxn=txn_playwright`;
const PADDLE_JS = "https://cdn.paddle.com/paddle/v2/paddle.js";

// Records what the page asks of Paddle.js, in order, and keeps its event callback.
const STUB = `window.__paddle = [];
window.Paddle = {
  Environment: { set: (name) => window.__paddle.push(["environment", name]) },
  Initialize: ({ token, eventCallback }) => {
    window.__paddle.push(["initialize", token]);
    window.__emit = (name) => eventCallback({ name });
  },
};`;

type PaddleWindow = Window & { __paddle: unknown[]; __emit: (name: string) => void };
const calls = (page: Page) => page.evaluate(() => (window as unknown as PaddleWindow).__paddle);
const emit = (page: Page, name: string) =>
  page.evaluate((event) => (window as unknown as PaddleWindow).__emit(event), name);

test.use({ baseURL: AUTH_ORIGIN });

test.describe("Payment page", () => {
  let paddleRequests: string[];

  test.beforeEach(async ({ page }) => {
    paddleRequests = [];
    page.on("request", (request) => {
      if (new URL(request.url()).hostname.endsWith("paddle.com")) paddleRequests.push(request.url());
    });
    await page.route("https://plausible.io/**", (route) => route.fulfill({ body: "" }));
    await page.route(/https:\/\/[^/]*paddle\.com\//, (route) => route.abort());
    await page.route(PADDLE_JS, (route) => route.fulfill({ contentType: "text/javascript", body: STUB }));
  });

  const status = (page: Page) => page.locator("[data-payment-status]");
  const support = (page: Page) => page.locator("main").getByRole("link", { name: "support@jazzjam.app" });

  test("signed out, a Paddle link starts Paddle.js in the sandbox with the sandbox token", async ({ page }) => {
    await page.goto(LINK);
    await expect.poll(() => calls(page)).toEqual([
      ["environment", "sandbox"],
      ["initialize", "test_PlaywrightSandboxToken00001"],
    ]);
    await expect(page).toHaveURL(`${AUTH_ORIGIN}${LINK}`);
    expect(paddleRequests).toEqual([PADDLE_JS]);
  });

  test("in production Paddle.js is left on its live default", async ({ page }) => {
    await page.route("**/billing/payment-config", (route) =>
      route.fulfill({ json: { token: "live_PlaywrightLiveToken00000001", environment: "production" } }),
    );
    await page.goto(LINK);
    await expect.poll(() => calls(page)).toEqual([["initialize", "live_PlaywrightLiveToken00000001"]]);
  });

  test("the page follows the checkout: open, closed, finished", async ({ page }) => {
    await page.goto(LINK);
    await expect.poll(() => calls(page)).toHaveLength(2);
    await expect(status(page)).toContainText("Opening");
    await emit(page, "checkout.loaded");
    await expect(status(page)).toContainText("is open");
    await emit(page, "checkout.closed");
    await expect(status(page)).toContainText("closed before it was finished");
    await emit(page, "checkout.loaded");
    await emit(page, "checkout.completed");
    await expect(status(page)).toContainText("all done");
    // Closing the finished checkout does not undo the news.
    await emit(page, "checkout.closed");
    await expect(status(page)).toContainText("all done");
  });

  test("a checkout Paddle cannot open is reported, with the support address", async ({ page }) => {
    await page.goto(LINK);
    await expect.poll(() => calls(page)).toHaveLength(2);
    await emit(page, "checkout.error");
    await expect(status(page)).toContainText("couldn't open");
    await expect(support(page)).toHaveAttribute("href", "mailto:support@jazzjam.app");
  });

  test("closing Paddle's error box leaves the error on the page, until the checkout works", async ({ page }) => {
    await page.goto(LINK);
    await expect.poll(() => calls(page)).toHaveLength(2);
    await emit(page, "checkout.error");
    await emit(page, "checkout.closed");
    await expect(status(page)).toContainText("couldn't open");
    await expect(status(page)).toHaveAttribute("data-kind", "error");
    // A checkout that opens after all is an ordinary one again, closing it included.
    await emit(page, "checkout.loaded");
    await emit(page, "checkout.closed");
    await expect(status(page)).toContainText("closed before it was finished");
    await emit(page, "checkout.error");
    await emit(page, "checkout.completed");
    await expect(status(page)).toContainText("all done");
  });

  test.describe("when the checkout is slow to appear", () => {
    const WAIT = 20_000;

    // The page's clock stands still and moves only when a test moves it.
    test.beforeEach(async ({ page }) => {
      await page.clock.install({ time: 0 });
      await page.clock.pauseAt(1000);
    });

    test("it says so after 20 seconds, with the support address, and recovers when it opens", async ({ page }) => {
      await page.goto(LINK);
      await expect.poll(() => calls(page)).toHaveLength(2);
      await page.clock.runFor(WAIT - 1);
      await expect(status(page)).toContainText("Opening");
      await page.clock.runFor(1);
      await expect(status(page)).toContainText("longer than usual");
      await expect(status(page)).toContainText("support@jazzjam.app");
      await emit(page, "checkout.loaded");
      await expect(status(page)).toHaveText("Paddle's secure checkout is open.");
      await emit(page, "checkout.completed");
      await expect(status(page)).toContainText("all done");
    });

    test("a payment config that never answers is reported too, and a late answer still opens it", async ({ page }) => {
      let answer = () => {};
      const held = new Promise<void>((resolve) => (answer = resolve));
      await page.route("**/billing/payment-config", async (route) => {
        await held;
        await route.continue();
      });
      await page.goto(LINK);
      await expect(status(page)).toContainText("Opening");
      await page.clock.runFor(WAIT);
      await expect(status(page)).toContainText("longer than usual");
      answer();
      await expect.poll(() => calls(page)).toHaveLength(2);
      await emit(page, "checkout.loaded");
      await expect(status(page)).toContainText("is open");
    });

    for (const [event, message] of [
      ["checkout.loaded", "is open"],
      ["checkout.closed", "closed before it was finished"],
      ["checkout.error", "couldn't open"],
      ["checkout.completed", "all done"],
    ]) {
      test(`the wait changes nothing once ${event} has arrived`, async ({ page }) => {
        await page.goto(LINK);
        await expect.poll(() => calls(page)).toHaveLength(2);
        await emit(page, event);
        await page.clock.runFor(WAIT * 2);
        await expect(status(page)).toContainText(message);
      });
    }

    test("nor on a page opened without a transaction", async ({ page }) => {
      await page.goto(PAGE);
      await expect(status(page)).toContainText("link in the email");
      await page.clock.runFor(WAIT * 2);
      await expect(status(page)).toContainText("link in the email");
    });
  });

  test("opened without a transaction, it explains itself and never loads Paddle.js", async ({ page }) => {
    for (const path of [PAGE, `${PAGE}?_ptxn=`]) {
      await page.goto(path);
      await expect(status(page)).toContainText("link in the email");
      await expect(support(page)).toBeVisible();
    }
    expect(paddleRequests).toEqual([]);
  });

  test("without a token it says the checkout is unavailable and never loads Paddle.js", async ({ page }) => {
    await page.route("**/billing/payment-config", (route) =>
      route.fulfill({ status: 503, json: { error: "misconfigured" } }),
    );
    await page.goto(LINK);
    await expect(status(page)).toContainText("couldn't open");
    await expect(support(page)).toBeVisible();
    expect(paddleRequests).toEqual([]);
  });

  for (const [name, answer] of [
    ["is blocked", null],
    ["throws", "window.Paddle = { Environment: { set() {} }, Initialize() { throw new Error('no'); } };"],
    ["loads without Paddle", ""],
  ] as const) {
    test(`when Paddle.js ${name}, it says the checkout is unavailable`, async ({ page }) => {
      await page.route(PADDLE_JS, (route) =>
        answer === null ? route.abort() : route.fulfill({ contentType: "text/javascript", body: answer }),
      );
      await page.goto(LINK);
      await expect(status(page)).toContainText("couldn't open");
      await expect(support(page)).toBeVisible();
    });
  }

  test.describe("without JavaScript", () => {
    test.use({ javaScriptEnabled: false });
    test("it says JavaScript is needed and how to reach support", async ({ page }) => {
      await page.goto(LINK);
      const message = page.locator("main noscript p");
      await expect(message).toBeVisible();
      await expect(message).toContainText("needs JavaScript");
      await expect(support(page)).toBeVisible();
    });
  });

  test("it is announced, kept out of search engines, and fits a 375px phone", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(PAGE);
    await expect(page.getByRole("heading", { level: 1, name: "Payment details" })).toBeVisible();
    await expect(status(page)).toHaveAttribute("role", "status");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex");
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test("no other page links to it or loads Paddle.js", async ({ page }) => {
    for (const path of ["/", "/courses/block-chords/", "/courses/block-chords/buy/", "/account/", "/account/sign-in/"]) {
      await page.goto(path);
      await expect(page.locator(`a[href*="${PAGE}"]`)).toHaveCount(0);
    }
    expect(paddleRequests).toEqual([]);
  });
});
