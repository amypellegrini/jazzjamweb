// What the purchase tests share: a signed-in student, and a stand-in for the RevenueCat SDK
// that records the checkouts it is asked to open. Nothing reaches RevenueCat or Paddle, and
// no payment is ever made.
import type { BrowserContext, Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

export const AUTH_ORIGIN = `http://localhost:${process.env.PLAYWRIGHT_AUTH_PORT ?? 8788}`;
export const FAKE = `${AUTH_ORIGIN}/__fake-supabase`;
export const SDK = "/assets/vendor/revenuecat/purchases.es.js";

export type Plan = { id: string; name: string; price: string };
export const plans: Plan[] = JSON.parse(
  readFileSync(join(__dirname, "..", "..", "src", "_data", "shared.json"), "utf8"),
).web.plans;
export const planNamed = (id: string) => plans.find((plan) => plan.id === id)!;

// What each plan sells, as set up in RevenueCat (docs/billing-setup.md).
export const SELLS: Record<string, { offering: string; package: string; grants: string }> = {
  lifetime: { offering: "block_chords", package: "$rc_lifetime", grants: "block_chords" },
  monthly: { offering: "all-access", package: "$rc_monthly", grants: "all_access" },
};

let counter = 0;
export async function signIn(context: BrowserContext) {
  const email = `buyer-${Date.now()}-${++counter}@example.com`;
  const response = await context.request.post(`${FAKE}/__control/sessions`, { data: { email } });
  const session = await response.json();
  await context.addCookies([
    { name: "jj_at", value: session.access_token, url: AUTH_ORIGIN, httpOnly: true, secure: true, sameSite: "Lax" },
    { name: "jj_rt", value: session.refresh_token, url: AUTH_ORIGIN, httpOnly: true, secure: true, sameSite: "Lax" },
  ]);
  return { email, userId: session.user.id as string };
}

export type Checkout = { offering: string; package: string; appUserId: string; customerEmail: string };
export type Stand = {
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
export async function standInForRevenueCat(page: Page, stand: Stand = {}) {
  await page.addInitScript(
    ({ stand, sells }) => {
      const w = window as unknown as Record<string, unknown>;
      w.__stand = stand;
      w.__sells = sells;
      w.__checkouts = [];
      // What was bought in this tab outlives the page it was bought on, as it does in RevenueCat.
      const bought = JSON.parse(sessionStorage.getItem("__bought") ?? "[]");
      w.__held = [...(stand.held ?? []), ...bought];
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
              purchase: async ({ rcPackage, customerEmail, skipSuccessPage }) => {
                window.__checkouts.push({
                  offering: rcPackage.offering,
                  package: rcPackage.identifier,
                  appUserId: config.appUserId,
                  customerEmail,
                });
                // As the SDK does, so that Back closes an open checkout. It is left there after a payment.
                history.pushState({ checkoutOpen: true }, "");
                if (window.__stand.checkout === "cancel") throw Object.assign(new Error("cancelled"), { errorCode: 1 });
                if (window.__stand.checkout === "open") return new Promise(() => {});
                const givesUp = () =>
                  Object.assign(new Error("Max attempts reached trying to get successful purchase status"), { errorCode: 0 });
                if (window.__stand.checkout === "unconfirmed") throw givesUp();
                window.__held.push(rcPackage.grants);
                sessionStorage.setItem("__bought", JSON.stringify([rcPackage.grants]));
                if (window.__stand.checkout === "landed") throw givesUp();
                // The SDK's own success page, which waits for the student to press Continue.
                if (!skipSuccessPage) return new Promise(() => {});
                return { customerInfo: info() };
              },
            };
          },
        };`,
    }),
  );
}

export const checkouts = (page: Page) =>
  page.evaluate(() => (window as unknown as { __checkouts: Checkout[] }).__checkouts);

export async function keepOffTheNetwork(page: Page) {
  await page.route("https://plausible.io/**", (route) => route.fulfill({ body: "" }));
  // Nothing may reach RevenueCat or Paddle from a test run.
  await page.route(/https:\/\/[^/]*(revenuecat|paddle)\.com\//, (route) => route.abort());
}
