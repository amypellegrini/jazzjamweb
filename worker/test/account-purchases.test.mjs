import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { FAKE_SECRET_KEY } from "../../tests/support/fake-supabase.mjs";
import { COURSE, FAKE_REVENUECAT_KEY, SUBSCRIPTION } from "./fake-revenuecat.mjs";
import { setup } from "./helpers.mjs";

// GET /api/purchases: what the account page shows a signed-in student about what they bought on
// jazzjam.app (amypellegrini/jazzjamweb#90).
const SECRET = "Bearer webhook-secret";
const EMAIL = "ann@example.com";
const PASSWORD = "correct horse";
const DAY = 24 * 60 * 60 * 1000;
const HOUR = DAY / 24;
const LIFETIME = { entitlement: "block_chords", status: "active", endsAt: null };
const monthly = (status, endsAt = null) => ({ entitlement: "all_access", status, endsAt });
const now = () => new Date().toISOString();

// The Worker logs what it does; these tests stay quiet.
const original = { log: console.log, warn: console.warn, error: console.error };
beforeEach(() => Object.assign(console, { log() {}, warn() {}, error() {} }));
afterEach(() => Object.assign(console, original));

async function student({ sandbox = false } = {}) {
  const site = setup();
  Object.assign(site.env, {
    SUPABASE_SECRET_KEY: FAKE_SECRET_KEY,
    REVENUECAT_WEBHOOK_SECRET: SECRET,
    BILLING_ENVIRONMENT: sandbox ? "sandbox" : "production",
    [sandbox ? "REVENUECAT_API_KEY_SANDBOX" : "REVENUECAT_API_KEY_LIVE"]: FAKE_REVENUECAT_KEY,
  });
  const ann = site.supabase.addUser(EMAIL, PASSWORD).id;
  await site.request("/auth/sign-in", { method: "POST", form: { email: EMAIL, password: PASSWORD } });
  const refundEvent = (fields = {}) =>
    site.request("/webhooks/revenuecat", {
      method: "POST",
      headers: { authorization: SECRET },
      json: {
        event: {
          id: "evt",
          type: "CANCELLATION",
          cancel_reason: "CUSTOMER_SUPPORT",
          app_user_id: ann,
          environment: "PRODUCTION",
          product_id: COURSE.product,
          store: "PADDLE",
          ...fields,
        },
      },
    });
  const purchases = async () => {
    const response = await site.request("/api/purchases");
    assert.equal(response.status, 200);
    return (await response.json()).purchases;
  };
  const down = () => {
    site.revenuecat.respond = () => new Response("oops", { status: 500 });
  };
  const subscription = (product = SUBSCRIPTION.product) => site.revenuecat.customer(ann).subscriptions[product];
  return { ...site, ann, refundEvent, purchases, down, subscription };
}

test("a Lifetime buyer has the course, with no end date", async () => {
  const { ann, revenuecat, purchases } = await student();
  revenuecat.buy(ann, COURSE);
  assert.deepEqual(await purchases(), [LIFETIME]);
});

test("a subscriber sees the end of the period paid for as the renewal date", async () => {
  const { ann, revenuecat, purchases, subscription } = await student();
  revenuecat.buy(ann, SUBSCRIPTION, { days: 30 });
  assert.deepEqual(await purchases(), [
    { entitlement: "all_access", status: "active", endsAt: subscription().expires_date },
  ]);
});

test("the renewal date is not moved by the hour a renewal is waited for", async () => {
  const { ann, revenuecat, purchases, subscription } = await student();
  revenuecat.buy(ann, SUBSCRIPTION, { days: -1 / 48 });
  assert.deepEqual(await purchases(), [
    { entitlement: "all_access", status: "active", endsAt: subscription().expires_date },
  ]);
});

test("a cancelled subscription says so, with the date access stops", async () => {
  const { ann, revenuecat, purchases, subscription } = await student();
  revenuecat.buy(ann, SUBSCRIPTION, { days: 10 });
  subscription().unsubscribe_detected_at = new Date().toISOString();
  assert.deepEqual(await purchases(), [
    { entitlement: "all_access", status: "cancelled", endsAt: subscription().expires_date },
  ]);
});

// RevenueCat dates the end of Paddle's grace period, but not to say when access ends.
test("a failed renewal payment is not called a renewal, and no date is given for the end", async () => {
  const { ann, revenuecat, purchases, subscription } = await student();
  revenuecat.buy(ann, SUBSCRIPTION, { days: -1 });
  const until = new Date(Date.now() + 3 * DAY).toISOString();
  Object.assign(subscription(), { billing_issues_detected_at: now(), grace_period_expires_date: until });
  assert.deepEqual(await purchases(), [monthly("payment_failed")]);
  // RevenueCat counts a failed payment as a cancellation, so the date of one may be there as well.
  subscription().unsubscribe_detected_at = now();
  assert.deepEqual(await purchases(), [monthly("payment_failed")]);
});

test("a failed payment is still shown when no grace period is left, until the subscription is paid", async () => {
  const { ann, revenuecat, purchases, subscription } = await student();
  revenuecat.buy(ann, SUBSCRIPTION, { days: -3 });
  subscription().billing_issues_detected_at = now();
  assert.deepEqual(await purchases(), [monthly("unpaid")]);
  subscription().grace_period_expires_date = new Date(Date.now() - DAY).toISOString();
  assert.deepEqual(await purchases(), [monthly("unpaid")]);

  revenuecat.buy(ann, SUBSCRIPTION, { days: 30 });
  assert.deepEqual(await purchases(), [monthly("active", subscription().expires_date)]);
});

test("a refunded course shows as refunded, and stays so on later visits", async () => {
  const { ann, revenuecat, purchases, refundEvent } = await student();
  revenuecat.buy(ann, COURSE);
  await purchases();
  revenuecat.refundOneTime(ann, COURSE);

  assert.equal((await refundEvent()).status, 200);

  const refunded = [{ entitlement: "block_chords", status: "refunded", endsAt: null }];
  assert.deepEqual(await purchases(), refunded);
  assert.deepEqual(await purchases(), refunded);
});

test("a refunded subscription that was not cancelled shows when it renews, beside the course", async () => {
  const { ann, revenuecat, purchases, refundEvent, subscription } = await student();
  revenuecat.buy(ann, COURSE);
  revenuecat.buy(ann, SUBSCRIPTION, { days: 20 });
  subscription().refunded_at = now();
  await refundEvent({ product_id: SUBSCRIPTION.product });
  const renews = subscription().expires_date;
  assert.deepEqual(await purchases(), [LIFETIME, monthly("refunded_not_cancelled", renews)]);
});

test("once the refunded subscription is cancelled too, it only shows as refunded", async () => {
  const { ann, revenuecat, purchases, subscription } = await student();
  revenuecat.buy(ann, SUBSCRIPTION, { days: 20 });
  subscription().refunded_at = now();
  await purchases();
  subscription().unsubscribe_detected_at = now();
  assert.deepEqual(await purchases(), [monthly("refunded")]);
});

test("a refunded subscription whose period has ended gives no renewal date, but only a cancelled one is over", async () => {
  const { ann, revenuecat, purchases, subscription } = await student();
  revenuecat.buy(ann, SUBSCRIPTION, { days: -1 / 2 });
  subscription().refunded_at = now();
  assert.deepEqual(await purchases(), [monthly("refunded_not_cancelled")]);
  subscription().unsubscribe_detected_at = now();
  assert.deepEqual(await purchases(), [monthly("refunded")]);
});

test("a refunded subscription whose next payment failed may still renew, on no known date", async () => {
  const { ann, revenuecat, purchases, subscription } = await student();
  revenuecat.buy(ann, SUBSCRIPTION, { days: 3 });
  // RevenueCat counts a failed payment as a cancellation, so the date of one may be there as well.
  Object.assign(subscription(), { refunded_at: now(), billing_issues_detected_at: now(), unsubscribe_detected_at: now() });
  assert.deepEqual(await purchases(), [monthly("refunded_not_cancelled")]);
});

test("a refunded subscription that has renewed since is simply active", async () => {
  const { ann, revenuecat, purchases, subscription } = await student();
  revenuecat.buy(ann, SUBSCRIPTION, { days: 30 });
  subscription().refunded_at = new Date(Date.now() - 10 * DAY).toISOString();
  assert.deepEqual(await purchases(), [monthly("active", subscription().expires_date)]);
});

test("a course bought again after a refund is simply owned, even if the refund event comes again", async () => {
  const { ann, revenuecat, purchases, refundEvent } = await student();
  await refundEvent();
  revenuecat.buy(ann, COURSE);
  assert.deepEqual(await purchases(), [LIFETIME]);
  await refundEvent();
  assert.deepEqual(await purchases(), [LIFETIME]);
});

test("a cancellation that is not a refund does not show as refunded", async () => {
  const { purchases, refundEvent } = await student();
  await refundEvent({ cancel_reason: "UNSUBSCRIBE" });
  assert.deepEqual(await purchases(), []);
});

test("a refund that loses to a newer stored answer is asked for again rather than lost", async () => {
  const { ann, revenuecat, purchases, refundEvent } = await student();
  revenuecat.buy(ann, COURSE);
  await purchases();
  revenuecat.refundOneTime(ann, COURSE);
  revenuecat.now = Date.now() - 60_000;
  assert.equal((await refundEvent()).status, 500);
  revenuecat.now = null;
  assert.equal((await refundEvent()).status, 200);
  assert.equal((await purchases())[0].status, "refunded");
});

test("a student who bought nothing, or whose subscription ended, has nothing", async () => {
  const { ann, revenuecat, purchases } = await student();
  assert.deepEqual(await purchases(), []);
  revenuecat.buy(ann, SUBSCRIPTION, { days: -1 });
  assert.deepEqual(await purchases(), []);
});

test("purchases made in the mobile app are not shown, nor their refunds", async () => {
  const { ann, revenuecat, purchases, refundEvent, subscription } = await student();
  revenuecat.buy(ann, { entitlement: "pro_unlock", product: "pro_unlock" });
  revenuecat.buy(ann, { entitlement: "all_access", product: "app_monthly" }, { days: 60 });
  subscription("app_monthly").store = "play_store";
  await refundEvent({ store: "APP_STORE", entitlement_ids: ["block_chords"], product_id: "app_course" });
  await refundEvent({ store: "PLAY_STORE", entitlement_ids: ["pro_unlock"], product_id: "pro_unlock" });
  assert.deepEqual(await purchases(), []);

  revenuecat.buy(ann, SUBSCRIPTION, { days: 30 });
  assert.deepEqual(await purchases(), [
    { entitlement: "all_access", status: "active", endsAt: subscription().expires_date },
  ]);
});

test("sandbox and live purchases are shown only in their own environment", async () => {
  const live = await student();
  live.revenuecat.buy(live.ann, COURSE, { sandbox: true });
  await live.refundEvent({ environment: "SANDBOX", product_id: SUBSCRIPTION.sandboxProduct });
  assert.deepEqual(await live.purchases(), []);

  const sandbox = await student({ sandbox: true });
  sandbox.revenuecat.buy(sandbox.ann, COURSE, { sandbox: true });
  sandbox.revenuecat.buy(sandbox.ann, SUBSCRIPTION, { days: 30 });
  assert.deepEqual(await sandbox.purchases(), [LIFETIME]);
});

test("while RevenueCat is down, what is stored is shown", async () => {
  const { ann, revenuecat, purchases, down } = await student();
  revenuecat.buy(ann, COURSE);
  await purchases();
  down();
  assert.deepEqual(await purchases(), [LIFETIME]);
});

test("while RevenueCat is down, nothing stored or a date gone by is a failure to load, not an answer", async () => {
  const { ann, request, revenuecat, supabase, purchases, down } = await student();
  down();
  const unavailable = async () => {
    const response = await request("/api/purchases");
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: "unavailable" });
  };
  await unavailable();

  revenuecat.respond = null;
  revenuecat.buy(ann, SUBSCRIPTION, { days: 30 });
  await purchases();
  down();
  supabase.accountPurchases[0].ends_at = new Date(Date.now() - HOUR).toISOString();
  await unavailable();
});

test("when the stored purchases cannot be read, or are not a list, that is a failure to load", async () => {
  const site = await student();
  const { handleRequest } = await import("../index.mjs");
  for (const answer of [() => new Response("oops", { status: 500 }), () => Response.json({}), () => new Response("")]) {
    const fetch = (input, init) =>
      String(input.url ?? input).includes("/account_purchases") ? Promise.resolve(answer()) : site.fetch(input, init);
    const cookie = [...site.jar].map(([name, value]) => `${name}=${value}`).join("; ");
    const request = new Request("https://jazzjam.app/api/purchases", { headers: { cookie } });
    assert.equal((await handleRequest(request, site.env, { fetch })).status, 503);
  }
});

test("a signed-out visitor is told nothing, and a student only about themselves", async () => {
  const { ann, supabase, revenuecat, request, jar, purchases } = await student();
  revenuecat.buy(ann, COURSE);
  await purchases();

  jar.clear();
  assert.equal((await request("/api/purchases")).status, 401);

  supabase.addUser("bob@example.com", PASSWORD);
  await request("/auth/sign-in", { method: "POST", form: { email: "bob@example.com", password: PASSWORD } });
  assert.deepEqual(await purchases(), []);
});
