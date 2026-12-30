import { test, expect, type BrowserContext, type Page } from "@playwright/test";

// What the account page shows a signed-in student about their purchases
// (amypellegrini/jazzjamweb#90). The answers of GET /api/purchases are stubbed here, in the shape
// worker/test/account-purchases.test.mjs pins; one test leaves the real Worker to answer.
const AUTH_ORIGIN = `http://localhost:${process.env.PLAYWRIGHT_AUTH_PORT ?? 8788}`;
const FAKE = `${AUTH_ORIGIN}/__fake-supabase`;
const BUY = "/courses/block-chords/buy/";
const LIFETIME = { entitlement: "block_chords", status: "active", endsAt: null };
const monthly = (status: string) => ({
  entitlement: "all_access",
  status,
  endsAt: ["refunded", "payment_failed", "unpaid"].includes(status) ? null : "2027-01-30T12:00:00+00:00",
});

test.use({ baseURL: AUTH_ORIGIN, timezoneId: "Europe/London" });
test.beforeEach(({ page }) => page.route("https://plausible.io/**", (route) => route.fulfill({ body: "" })));

let counter = 0;
async function signIn(context: BrowserContext) {
  const email = `purchases-${Date.now()}-${++counter}@example.com`;
  const response = await context.request.post(`${FAKE}/__control/sessions`, { data: { email } });
  const session = await response.json();
  await context.addCookies([
    { name: "jj_at", value: session.access_token, url: AUTH_ORIGIN, httpOnly: true, secure: true, sameSite: "Lax" },
    { name: "jj_rt", value: session.refresh_token, url: AUTH_ORIGIN, httpOnly: true, secure: true, sameSite: "Lax" },
  ]);
}

async function openWith(page: Page, context: BrowserContext, purchases: object[]) {
  await signIn(context);
  await page.route("**/api/purchases", (route) => route.fulfill({ json: { purchases } }));
  await page.goto("/account/");
}

const section = (page: Page) => page.getByRole("region", { name: "Your purchases" });
const items = (page: Page) => section(page).getByRole("listitem");
const nothing = (page: Page) => section(page).getByText("There's nothing on this account");
const failed = (page: Page) => section(page).getByText("Your purchases couldn't be loaded");

test("a Lifetime buyer sees the Block Chords course, Lifetime, with no end date", async ({ page, context }) => {
  await openWith(page, context, [LIFETIME]);
  await expect(items(page)).toHaveText([/^\s*Piano Block Chords course, Lifetime\s+No end date\s*$/]);
  await expect(nothing(page)).toBeHidden();
  await expect(failed(page)).toBeHidden();
});

for (const [status, text] of [
  ["active", "Renews on 30 January 2027"],
  ["cancelled", "Cancelled, ends on 30 January 2027"],
  ["payment_failed", "The last payment failed. The subscription ends unless it goes through"],
  ["unpaid", "The last payment failed. The subscription has ended, or ends unless it goes through"],
  ["refunded", "Refunded"],
  ["refunded_not_cancelled", "Refunded, but not cancelled. It still renews on 30 January 2027"],
]) {
  test(`a Monthly subscription that is ${status} says "${text}"`, async ({ page, context }) => {
    await openWith(page, context, [monthly(status)]);
    await expect(items(page)).toHaveCount(1);
    await expect(items(page).getByText("Monthly subscription", { exact: true })).toBeVisible();
    await expect(items(page).getByText(text, { exact: true })).toBeVisible();
    await expect(nothing(page)).toBeHidden();
  });
}

test("a refund that was not cancelled, with no renewal date known, says it may still renew", async ({ page, context }) => {
  await openWith(page, context, [LIFETIME, { ...monthly("refunded_not_cancelled"), endsAt: null }]);
  await expect(items(page)).toHaveText([
    /Lifetime\s+No end date\s*$/,
    /Monthly subscription\s+Refunded, but not cancelled\. It may still renew\s*$/,
  ]);
});

test("a refunded course shows as refunded beside the subscription that is still held", async ({ page, context }) => {
  await openWith(page, context, [{ ...LIFETIME, status: "refunded" }, monthly("active")]);
  await expect(items(page)).toHaveText([/Lifetime\s+Refunded/, /Monthly subscription\s+Renews on/]);
});

test("an account with nothing says so, with a link to the buy page", async ({ page, context }) => {
  await openWith(page, context, []);
  await expect(nothing(page)).toBeVisible();
  await expect(items(page)).toHaveCount(0);
  await expect(section(page).getByRole("link")).toHaveAttribute("href", BUY);
  await expect(failed(page)).toBeHidden();
});

test("when the Worker cannot find out, the page says so and does not say there is nothing", async ({ page, context }) => {
  await signIn(context);
  // The harness has no RevenueCat to ask, so this is the Worker's own answer.
  const answer = page.waitForResponse("**/api/purchases");
  await page.goto("/account/");
  expect((await answer).status()).toBe(503);
  await expect(failed(page)).toBeVisible();
  await expect(nothing(page)).toBeHidden();
  await expect(items(page)).toHaveCount(0);
});

for (const [what, answer] of [
  ["no connection", null],
  ["an answer that is not JSON", { body: "<html>" }],
  ["an answer with no purchases in it", { json: {} }],
  ["a purchase this page does not know", { json: { purchases: [{ entitlement: "new", status: "active", endsAt: null }] } }],
  ["a status this page does not know", { json: { purchases: [{ ...LIFETIME, status: "paused" }] } }],
] as const) {
  test(`${what} is a failure to load, not an empty account`, async ({ page, context }) => {
    await signIn(context);
    await page.route("**/api/purchases", (route) => (answer ? route.fulfill(answer) : route.abort()));
    await page.goto("/account/");
    await expect(failed(page)).toBeVisible();
    await expect(nothing(page)).toBeHidden();
    await expect(items(page)).toHaveCount(0);
  });
}

test("until the answer is here the page says it is loading", async ({ page, context }) => {
  await signIn(context);
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/purchases", async (route) => {
    await held;
    await route.fulfill({ json: { purchases: [LIFETIME] } });
  });
  await page.goto("/account/");
  await expect(section(page).getByText("Loading your purchases")).toBeVisible();
  await expect(nothing(page)).toBeHidden();
  release();
  await expect(items(page)).toHaveCount(1);
  await expect(section(page).getByText("Loading your purchases")).toBeHidden();
});

test("a signed-out visitor sees no purchases section", async ({ page }) => {
  await page.goto("/account/");
  await expect(page.locator("main")).toContainText("You're not signed in");
  await expect(section(page)).toBeHidden();
});
