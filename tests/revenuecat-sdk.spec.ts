import { test, expect, type BrowserContext, type Page } from "@playwright/test";
import { AUTH_ORIGIN, SELLS, keepOffTheNetwork, plans, signIn } from "./support/revenuecat-stand-in";

// The buy page with the RevenueCat SDK the site ships, not the stand-in: RevenueCat's answers
// and Paddle's checkout window are made up, and nothing leaves the machine. purchases.mjs tells
// a paid checkout from a closed one by what the SDK does to the page
// (amypellegrini/jazzjamweb#100), so an SDK update that does it differently must fail here.
const BUY = "/courses/block-chords/buy/";
const CONFIRMATION = `${AUTH_ORIGIN}${BUY}confirmation/`;
const LATER = { timeout: 15_000 };

test.use({ baseURL: AUTH_ORIGIN });

type RevenueCat = {
  // How the payment's outcome is answered when the SDK polls for it.
  operation: "in_progress" | "succeeded";
  // Requests for the customer once the payment has succeeded, and how many of them fail.
  customerAsked: number;
  customerFails: number;
  how: "dropped" | "500";
};

async function openCheckout(page: Page, context: BrowserContext, start: Partial<RevenueCat> = {}) {
  const rc: RevenueCat = { operation: "succeeded", customerAsked: 0, customerFails: 0, how: "dropped", ...start };
  let paid = false;
  const at = "2026-12-30T12:00:00Z";
  await signIn(context);
  await keepOffTheNetwork(page);
  await page.route("https://e.revenue.cat/**", (route) => route.abort());
  await page.route("https://cdn.paddle.com/**", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `
        let tell = () => {};
        window.PaddleBillingV1 = {
          Initialized: false,
          Environment: { set() {} },
          Initialize() { this.Initialized = true; },
          Update({ eventCallback }) { if (eventCallback) tell = eventCallback; },
          Checkout: { open: () => tell({ name: "checkout.loaded", data: {} }), close() {} },
        };
        window.__paddle = (name) => { tell({ name, data: { status: "ready" } }); };`,
    }),
  );
  await page.route("https://api.revenuecat.com/**", (route) => {
    const { pathname } = new URL(route.request().url());
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, json: body, headers: { "access-control-allow-origin": "*" } });
    const sold = Object.values(SELLS);
    if (pathname.endsWith("/offerings")) {
      return json({
        current_offering_id: null,
        offerings: sold.map((plan) => ({
          identifier: plan.offering,
          description: plan.offering,
          metadata: null,
          packages: [{ identifier: plan.package, platform_product_identifier: plan.grants }],
        })),
      });
    }
    if (pathname.endsWith("/products")) {
      return json({
        product_details: sold.map((plan) => ({
          identifier: plan.grants,
          product_type: "non_consumable",
          title: plan.grants,
          description: null,
          default_purchase_option_id: "base_option",
          purchase_options: {
            base_option: { id: "base_option", price_id: "p", base_price: { amount_micros: 1_000_000, currency: "USD" } },
          },
        })),
      });
    }
    if (pathname.endsWith("/branding")) return json({ app_name: "JazzJam", appearance: null });
    if (pathname.endsWith("/checkout/start")) {
      return json({
        operation_session_id: "op",
        paddle_billing_params: { client_side_token: "test_x", is_sandbox: true, transaction_id: "txn", checkout_settings: null },
      });
    }
    if (pathname.endsWith("/checkout/op")) {
      paid = rc.operation === "succeeded";
      return json({
        operation: {
          status: rc.operation,
          store_transaction_identifier: "txn",
          product_identifier: "block_chords",
          purchase_date: at,
        },
      });
    }
    if (/\/v1\/subscribers\/[^/]+$/.test(pathname)) {
      if (paid && rc.customerAsked++ < rc.customerFails) {
        return rc.how === "500" ? json({ message: "down" }, 500) : route.abort("connectionreset");
      }
      const bought = { id: "t", store: "paddle", is_sandbox: true, purchase_date: at, original_purchase_date: at };
      return json({
        request_date: at,
        request_date_ms: Date.parse(at),
        subscriber: {
          original_app_user_id: "u",
          first_seen: at,
          last_seen: at,
          management_url: null,
          original_application_version: null,
          original_purchase_date: null,
          other_purchases: {},
          subscriptions: {},
          non_subscriptions: paid ? { block_chords: [bought] } : {},
          entitlements: paid
            ? { block_chords: { expires_date: null, grace_period_expires_date: null, product_identifier: "block_chords", purchase_date: at } }
            : {},
        },
      });
    }
    return route.abort();
  });
  await page.goto(BUY);
  await page.locator('[data-buy-plan="lifetime"]').click();
  await page.waitForFunction(() => "__paddle" in window && document.querySelector(".rcb-ui-root")?.children.length);
  return rc;
}

const paddle = (page: Page, event: string) =>
  page.evaluate((name) => (window as unknown as { __paddle: (name: string) => void }).__paddle(name), event);
const status = (page: Page) => page.locator("[data-buy-status]");
const buttons = (page: Page) => page.locator("[data-buy-plan]");

test("a payment leads to the confirmation page", async ({ page, context }) => {
  await openCheckout(page, context);
  await paddle(page, "checkout.completed");
  await expect(page).toHaveURL(CONFIRMATION, LATER);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your purchase is confirmed", LATER);
});

for (const how of ["dropped", "500"] as const) {
  test(`so does one whose last request for the customer fails (${how})`, async ({ page, context }) => {
    await openCheckout(page, context, { customerFails: 1, how });
    await paddle(page, "checkout.completed");
    await expect(page).toHaveURL(CONFIRMATION, LATER);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your purchase is confirmed", LATER);
  });
}

test("while the customer cannot be asked for at all, the buyer is told not to buy again", async ({ page, context }) => {
  await openCheckout(page, context, { customerFails: Infinity });
  await paddle(page, "checkout.completed");
  await expect(status(page)).toContainText("please don't buy again", LATER);
  // Back still counts as closing the checkout to the SDK.
  await page.evaluate(() => history.back());
  for (let i = 0; i < plans.length; i++) await expect(buttons(page).nth(i)).toBeDisabled();
  await expect(status(page)).toBeVisible();
});

for (const [how, close] of [
  ["in Paddle's window", (page: Page) => paddle(page, "checkout.closed")],
  ["with Back", (page: Page) => page.evaluate(() => history.back())],
] as const) {
  test(`closing the checkout ${how} without paying puts the plans back, with no message`, async ({ page, context }) => {
    await openCheckout(page, context);
    await close(page);
    for (let i = 0; i < plans.length; i++) await expect(buttons(page).nth(i)).toBeEnabled();
    // Longer than the page waits for a paid checkout to finish.
    await page.waitForTimeout(7000);
    await expect(status(page)).toBeHidden();
    await expect(page).toHaveURL(`${AUTH_ORIGIN}${BUY}`);
  });
}

test("a payment still being polled for is left to the SDK, and is confirmed once it succeeds", async ({ page, context }) => {
  const rc = await openCheckout(page, context, { operation: "in_progress" });
  await paddle(page, "checkout.completed");
  await page.waitForTimeout(7000);
  await expect(status(page)).toBeHidden();
  await expect(page).toHaveURL(`${AUTH_ORIGIN}${BUY}`);
  for (let i = 0; i < plans.length; i++) await expect(buttons(page).nth(i)).toBeDisabled();
  rc.operation = "succeeded";
  await expect(page).toHaveURL(CONFIRMATION, LATER);
});
