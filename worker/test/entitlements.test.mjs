import { test } from "node:test";
import assert from "node:assert/strict";
import { holdsEntitlement } from "../entitlements.mjs";
import { COOKIES } from "../auth.mjs";
import { FAKE_SECRET_KEY } from "../../tests/support/fake-supabase.mjs";
import { COURSE, FAKE_REVENUECAT_KEY, SUBSCRIPTION } from "./fake-revenuecat.mjs";
import { location, setup } from "./helpers.mjs";

// What a student has paid for, kept on their account (amypellegrini/jazzjamweb#89): RevenueCat's
// events and every sign-in copy RevenueCat's answer to Supabase, and one check reads it.
const SECRET = "Bearer webhook-secret";
const EMAIL = "ann@example.com";
const PASSWORD = "correct horse";
const DAY = 24 * 60 * 60 * 1000;
const HOUR = DAY / 24;

function billing({ sandbox = false } = {}) {
  const site = setup();
  Object.assign(site.env, {
    SUPABASE_SECRET_KEY: FAKE_SECRET_KEY,
    REVENUECAT_WEBHOOK_SECRET: SECRET,
    BILLING_ENVIRONMENT: sandbox ? "sandbox" : "production",
    [sandbox ? "REVENUECAT_API_KEY_SANDBOX" : "REVENUECAT_API_KEY_LIVE"]: FAKE_REVENUECAT_KEY,
  });
  const ann = site.supabase.addUser(EMAIL, PASSWORD).id;

  const event = (type, fields = {}, authorization = SECRET) =>
    site.request("/webhooks/revenuecat", {
      method: "POST",
      headers: { authorization },
      json: { event: { id: `evt-${type}`, type, app_user_id: ann, environment: "PRODUCTION", ...fields } },
    });
  const signIn = () => site.request("/auth/sign-in", { method: "POST", form: { email: EMAIL, password: PASSWORD } });
  const check = (entitlement) =>
    holdsEntitlement({ env: site.env, fetch: site.fetch, access: site.jar.get(COOKIES.access) }, entitlement);
  const holds = async (entitlement) => {
    const { held, unavailable } = await check(entitlement);
    assert.equal(unavailable, false);
    return held;
  };
  // What is stored, whichever way it got there.
  const stored = (user = ann, environment = "production") =>
    site.supabase.entitlements
      .filter((row) => row.user_id === user && row.environment === environment)
      .map((row) => row.entitlement_id)
      .sort();
  return { ...site, ann, event, signIn, check, holds, stored };
}

// The Worker logs what it did; the tests that care read the lines, the rest stay quiet.
async function logged(run) {
  const lines = [];
  const original = { log: console.log, warn: console.warn, error: console.error };
  for (const level of Object.keys(original)) console[level] = (line) => lines.push({ level, line: String(line) });
  try {
    await run();
  } finally {
    Object.assign(console, original);
  }
  return lines;
}
const quietly = (name, run) => test(name, () => logged(run));

quietly("a purchase puts the entitlement on the signed-in student's account", async () => {
  const { ann, revenuecat, event, signIn, holds } = billing();
  await signIn();
  assert.equal(await holds("block_chords"), false);

  revenuecat.buy(ann, COURSE);
  assert.equal((await event("NON_RENEWING_PURCHASE")).status, 200);

  assert.equal(await holds("block_chords"), true);
});

quietly("the lifetime course and the subscription are held separately", async () => {
  const { ann, revenuecat, event, signIn, holds, stored } = billing();
  await signIn();
  revenuecat.buy(ann, COURSE);
  await event("NON_RENEWING_PURCHASE");
  assert.equal(await holds("all_access"), false);

  revenuecat.buy(ann, SUBSCRIPTION, { days: 30 });
  await event("INITIAL_PURCHASE");
  assert.deepEqual(stored(), ["all_access", "block_chords"]);

  revenuecat.refundOneTime(ann, COURSE);
  await event("CANCELLATION", { cancel_reason: "CUSTOMER_SUPPORT" });
  assert.equal(await holds("block_chords"), false);
  assert.equal(await holds("all_access"), true);
});

quietly("a renewal moves the subscription's end date", async () => {
  const { ann, revenuecat, supabase, event } = billing();
  revenuecat.buy(ann, SUBSCRIPTION, { days: 1 });
  await event("INITIAL_PURCHASE");

  revenuecat.buy(ann, SUBSCRIPTION, { days: 31 });
  await event("RENEWAL");

  assert.equal(supabase.entitlements.length, 1);
  assert.ok(Date.parse(supabase.entitlements[0].expires_at) > Date.now() + 30 * DAY);
});

quietly("a subscription that expired is no longer held", async () => {
  const { ann, revenuecat, event, signIn, holds } = billing();
  await signIn();
  revenuecat.buy(ann, SUBSCRIPTION, { days: 30 });
  await event("INITIAL_PURCHASE");
  assert.equal(await holds("all_access"), true);

  revenuecat.buy(ann, SUBSCRIPTION, { days: -1 });
  await event("EXPIRATION");
  assert.equal(await holds("all_access"), false);
});

quietly("a cancelled subscription is held until the period paid for ends", async () => {
  const { ann, revenuecat, event, stored } = billing();
  revenuecat.buy(ann, SUBSCRIPTION, { days: 10 });
  await event("CANCELLATION", { cancel_reason: "UNSUBSCRIBE" });
  assert.deepEqual(stored(), ["all_access"]);
});

quietly("a refunded subscription is not held, though its period has not ended", async () => {
  const { ann, revenuecat, event, stored } = billing();
  revenuecat.buy(ann, SUBSCRIPTION, { days: 30 });
  await event("INITIAL_PURCHASE");
  const subscription = revenuecat.customer(ann).subscriptions[SUBSCRIPTION.product];

  subscription.refunded_at = new Date().toISOString();
  await event("CANCELLATION", { cancel_reason: "CUSTOMER_SUPPORT" });
  assert.deepEqual(stored(), []);

  // Paid for again since: that refund was of an earlier period.
  subscription.purchase_date = new Date(Date.now() + 1000).toISOString();
  await event("RENEWAL");
  assert.deepEqual(stored(), ["all_access"]);
});

quietly("a failed renewal payment keeps the subscription through RevenueCat's grace period", async () => {
  const { ann, revenuecat, supabase, event } = billing();
  revenuecat.buy(ann, SUBSCRIPTION, { days: -1 });
  const until = new Date(Date.now() + 3 * DAY).toISOString();
  revenuecat.customer(ann).entitlements.all_access.grace_period_expires_date = until;
  revenuecat.customer(ann).subscriptions[SUBSCRIPTION.product].grace_period_expires_date = until;

  await event("BILLING_ISSUE");

  assert.equal(supabase.entitlements[0].expires_at, until);
});

quietly("the same event twice, and events out of order, leave what RevenueCat says now", async () => {
  const { ann, revenuecat, event, stored } = billing();
  revenuecat.buy(ann, COURSE);
  await event("NON_RENEWING_PURCHASE");
  await event("NON_RENEWING_PURCHASE");
  assert.deepEqual(stored(), ["block_chords"]);

  revenuecat.refundOneTime(ann, COURSE);
  await event("CANCELLATION", { cancel_reason: "CUSTOMER_SUPPORT" });
  await event("NON_RENEWING_PURCHASE"); // the purchase, delivered again after its refund
  assert.deepEqual(stored(), []);
});

quietly("an older answer from RevenueCat stored late does not undo a newer one", async () => {
  const { ann, revenuecat, event, stored } = billing();
  await event("CANCELLATION", { cancel_reason: "CUSTOMER_SUPPORT" });

  revenuecat.buy(ann, COURSE);
  revenuecat.now = Date.now() - 60_000;
  assert.equal((await event("NON_RENEWING_PURCHASE")).status, 200);

  assert.deepEqual(stored(), []);
});

quietly("what an event claims grants nothing: only RevenueCat's own answer does", async () => {
  const { event, stored } = billing();
  await event("INITIAL_PURCHASE", { entitlement_ids: ["all_access", "block_chords"] });
  assert.deepEqual(stored(), []);
});

quietly("an event without the shared secret changes nothing, and RevenueCat is not asked", async () => {
  const { ann, revenuecat, event, stored } = billing();
  revenuecat.buy(ann, COURSE);
  assert.equal((await event("NON_RENEWING_PURCHASE", {}, "Bearer guess")).status, 401);
  assert.deepEqual(stored(), []);
  assert.equal(revenuecat.calls.length, 0);
});

quietly("a sandbox purchase is recorded apart and unlocks nothing on the live site", async () => {
  const { ann, revenuecat, event, signIn, holds, stored } = billing();
  revenuecat.buy(ann, COURSE, { sandbox: true });

  await event("NON_RENEWING_PURCHASE", { environment: "SANDBOX" });
  await signIn();

  assert.deepEqual(stored(ann, "sandbox"), ["block_chords"]);
  assert.deepEqual(stored(), []);
  assert.equal(await holds("block_chords"), false);
});

quietly("a sandbox subscription that ends later does not hide the live one", async () => {
  const { ann, revenuecat, supabase, event, signIn, holds, stored } = billing();
  revenuecat.buy(ann, SUBSCRIPTION, { days: 10 });
  await event("INITIAL_PURCHASE");
  const paidUntil = supabase.entitlements[0].expires_at;

  revenuecat.buy(ann, SUBSCRIPTION, { days: 30, sandbox: true });
  assert.equal(revenuecat.customer(ann).entitlements.all_access.product_identifier, SUBSCRIPTION.sandboxProduct);
  await event("INITIAL_PURCHASE", { environment: "SANDBOX" });
  await event("RENEWAL");
  await signIn();

  assert.equal(await holds("all_access"), true);
  const [live] = supabase.entitlements.filter(({ environment }) => environment === "production");
  assert.equal(live.expires_at, paidUntil, "with the live purchase's own end date");
  assert.equal(live.product_id, SUBSCRIPTION.product);
  assert.deepEqual(stored(ann, "sandbox"), ["all_access"]);
});

quietly("a live subscription that ends later does not hide the sandbox one", async () => {
  const { ann, revenuecat, signIn, holds } = billing({ sandbox: true });
  revenuecat.buy(ann, SUBSCRIPTION, { days: 10, sandbox: true });
  revenuecat.buy(ann, SUBSCRIPTION, { days: 30 });
  await signIn();
  assert.equal(await holds("all_access"), true);
});

quietly("a sandbox purchase of the course does not hide the one paid for", async () => {
  const { ann, revenuecat, event, stored } = billing();
  revenuecat.buy(ann, COURSE);
  revenuecat.buy(ann, COURSE, { sandbox: true });
  await event("NON_RENEWING_PURCHASE");
  assert.deepEqual(stored(), ["block_chords"]);
});

quietly("a sandbox subscription does not keep a live one that ended or was refunded", async () => {
  const { ann, revenuecat, event, stored } = billing();
  revenuecat.buy(ann, SUBSCRIPTION, { days: 30, sandbox: true });
  revenuecat.buy(ann, SUBSCRIPTION, { days: -1 });
  await event("EXPIRATION");
  assert.deepEqual(stored(), []);

  revenuecat.buy(ann, SUBSCRIPTION, { days: 10 });
  revenuecat.customer(ann).subscriptions[SUBSCRIPTION.product].refunded_at = new Date().toISOString();
  await event("CANCELLATION", { cancel_reason: "CUSTOMER_SUPPORT" });
  assert.deepEqual(stored(), []);
});

quietly("a product not listed in the Worker counts when RevenueCat names it on the entitlement", async () => {
  const { ann, revenuecat, event, stored } = billing();
  revenuecat.buy(ann, { entitlement: "all_access", product: "pri_new" }, { days: 30 });
  await event("INITIAL_PURCHASE");
  assert.deepEqual(stored(), ["all_access"]);
});

quietly("a one-time purchase whose entitlement RevenueCat has taken away is not held", async () => {
  const { ann, revenuecat, event, stored } = billing();
  revenuecat.buy(ann, COURSE);
  delete revenuecat.customer(ann).entitlements.block_chords;
  await event("CANCELLATION", { cancel_reason: "CUSTOMER_SUPPORT" });
  assert.deepEqual(stored(), []);
});

quietly("in the sandbox environment, sandbox purchases are the ones that count", async () => {
  const { ann, revenuecat, signIn, holds, stored } = billing({ sandbox: true });
  revenuecat.buy(ann, COURSE, { sandbox: true });
  revenuecat.buy(ann, SUBSCRIPTION, { days: 30 });

  await signIn();

  assert.equal(await holds("block_chords"), true);
  assert.equal(await holds("all_access"), false);
  assert.deepEqual(stored(), []);
});

test("an entitlement whose purchase RevenueCat does not list is not granted, and is logged", async () => {
  const { ann, revenuecat, event, stored } = billing();
  revenuecat.buy(ann, COURSE);
  revenuecat.customer(ann).non_subscriptions = {};
  const lines = await logged(() => event("NON_RENEWING_PURCHASE"));
  assert.deepEqual(stored(), []);
  assert.ok(lines.some(({ level, line }) => level === "error" && line.includes("block_chords")));
});

quietly("a transfer re-reads both accounts", async () => {
  const { ann, supabase, revenuecat, event, stored } = billing();
  const bob = supabase.addUser("bob@example.com", PASSWORD).id;
  revenuecat.buy(ann, COURSE);
  await event("NON_RENEWING_PURCHASE");

  revenuecat.refundOneTime(ann, COURSE);
  revenuecat.buy(bob, COURSE);
  await event("TRANSFER", { app_user_id: undefined, transferred_from: [ann], transferred_to: [bob] });

  assert.deepEqual(stored(), []);
  assert.deepEqual(stored(bob), ["block_chords"]);
});

quietly("the student is found by any of the customer's ids, asking about each only once", async () => {
  const { ann, revenuecat, event, stored } = billing();
  revenuecat.buy(ann, COURSE);
  await event("NON_RENEWING_PURCHASE", {
    app_user_id: "$RCAnonymousID:8a1b2c3d4e5f",
    original_app_user_id: ann,
    aliases: ["$RCAnonymousID:8a1b2c3d4e5f", ann],
  });
  assert.deepEqual(stored(), ["block_chords"]);
  assert.equal(revenuecat.calls.length, 1);
});

quietly("events about nobody on jazzjam.app are acknowledged without asking RevenueCat", async () => {
  const { env, revenuecat, event } = billing();
  delete env.SUPABASE_SECRET_KEY; // the app's customers must not fail even before setup is finished
  assert.equal((await event("RENEWAL", { app_user_id: "$RCAnonymousID:8a1b2c3d4e5f" })).status, 200);
  assert.equal((await event("TEST")).status, 200);
  assert.equal(revenuecat.calls.length, 0);
});

// To RevenueCat an id in capitals is another customer; to Postgres it is the same account.
for (const [where, fields] of [
  ["app_user_id", (id) => ({ app_user_id: id })],
  ["original_app_user_id", (id) => ({ app_user_id: undefined, original_app_user_id: id })],
  ["aliases", (id) => ({ app_user_id: undefined, aliases: [id] })],
  ["transferred_from", (id) => ({ app_user_id: undefined, transferred_from: [id] })],
  ["transferred_to", (id) => ({ app_user_id: undefined, transferred_to: [id] })],
]) {
  quietly(`a student's id in capitals in ${where} is another customer, and leaves the student's rows alone`, async () => {
    const { ann, revenuecat, supabase, event, stored } = billing();
    revenuecat.buy(ann, COURSE);
    revenuecat.buy(ann, SUBSCRIPTION, { days: 30 });
    await event("INITIAL_PURCHASE", fields(ann));
    assert.deepEqual(stored(), ["all_access", "block_chords"]);
    const before = structuredClone(supabase.entitlements);
    revenuecat.calls.length = 0;

    assert.equal((await event("EXPIRATION", fields(ann.toUpperCase()))).status, 200);

    assert.deepEqual(supabase.entitlements, before);
    assert.equal(revenuecat.calls.length, 0);
  });
}

quietly("an account deleted since is acknowledged, so RevenueCat does not keep trying", async () => {
  const { revenuecat, supabase, event } = billing();
  const gone = "4f8b1c1e-7c1d-4f0e-9d0a-2f5a0c3b9e11";
  revenuecat.buy(gone, COURSE);
  assert.equal((await event("RENEWAL", { app_user_id: gone })).status, 200);
  assert.deepEqual(supabase.entitlements, []);
});

quietly("when it cannot be stored the answer is a 500, so RevenueCat sends the event again", async () => {
  const { ann, env, revenuecat, event, stored } = billing();
  revenuecat.buy(ann, COURSE);

  revenuecat.respond = () => new Response("oops", { status: 500 });
  assert.equal((await event("NON_RENEWING_PURCHASE")).status, 500);
  revenuecat.respond = () => Response.json({ unexpected: true });
  assert.equal((await event("NON_RENEWING_PURCHASE")).status, 500);
  revenuecat.respond = null;
  for (const setting of ["SUPABASE_SECRET_KEY", "REVENUECAT_API_KEY_LIVE"]) {
    const value = env[setting];
    delete env[setting];
    assert.equal((await event("NON_RENEWING_PURCHASE")).status, 500, setting);
    env[setting] = value;
  }
  env.SUPABASE_SECRET_KEY = "sb_secret_wrong";
  assert.equal((await event("NON_RENEWING_PURCHASE")).status, 500);
  assert.deepEqual(stored(), []);

  env.SUPABASE_SECRET_KEY = FAKE_SECRET_KEY;
  assert.equal((await event("NON_RENEWING_PURCHASE")).status, 200);
  assert.deepEqual(stored(), ["block_chords"]);
});

quietly("a buyer whose webhook never arrived holds the entitlement after signing in", async () => {
  const { ann, revenuecat, signIn, holds } = billing();
  revenuecat.buy(ann, COURSE);

  const response = await signIn();

  assert.equal(location(response).pathname, "/account/");
  assert.equal(await holds("block_chords"), true);
});

quietly("signing in also takes away what was refunded without a webhook", async () => {
  const { ann, revenuecat, signIn, event, stored } = billing();
  revenuecat.buy(ann, COURSE);
  await event("NON_RENEWING_PURCHASE");
  revenuecat.refundOneTime(ann, COURSE);

  await signIn();

  assert.deepEqual(stored(), []);
});

quietly("signing in with Google or from an email link re-reads RevenueCat too", async () => {
  const google = billing();
  const student = google.supabase.addUser("google.student@example.com", null).id;
  google.revenuecat.buy(student, COURSE);
  const consent = await google.request("/auth/google");
  const back = await google.supabase.fetch(consent.headers.get("location"));
  await google.request(new URL(back.headers.get("location")).pathname + new URL(back.headers.get("location")).search);
  assert.deepEqual(google.stored(student), ["block_chords"]);

  const recovery = billing();
  recovery.revenuecat.buy(recovery.ann, COURSE);
  await recovery.request("/auth/forgot-password", { method: "POST", form: { email: EMAIL } });
  const { token_hash } = recovery.supabase.latestEmail(EMAIL);
  await recovery.followEmailLink(`/auth/confirm?token_hash=${token_hash}&type=recovery`);
  assert.deepEqual(recovery.stored(), ["block_chords"]);
});

quietly("signing in works while RevenueCat is down, and keeps what is stored", async () => {
  const { ann, revenuecat, signIn, event, holds } = billing();
  revenuecat.buy(ann, COURSE);
  await event("NON_RENEWING_PURCHASE");

  revenuecat.respond = () => {
    throw new TypeError("network down");
  };
  assert.equal(location(await signIn()).pathname, "/account/");
  assert.equal(await holds("block_chords"), true);
});

quietly("signing in does not wait long for a RevenueCat that never answers", async () => {
  const { revenuecat, signIn, session } = billing();
  revenuecat.respond = (request) =>
    new Promise((_resolve, reject) => {
      const giveUp = setTimeout(() => reject(new Error("the Worker never gave up")), 20_000);
      request.signal.addEventListener("abort", () => {
        clearTimeout(giveUp);
        reject(request.signal.reason);
      });
    });
  const started = Date.now();
  await signIn();
  assert.ok(Date.now() - started < 10_000);
  assert.equal((await session()).signedIn, true);
});

quietly("a failed sign-in asks RevenueCat nothing", async () => {
  const { request, revenuecat } = billing();
  await request("/auth/sign-in", { method: "POST", form: { email: EMAIL, password: "wrong" } });
  assert.equal(revenuecat.calls.length, 0);
});

test("a site without purchases set up signs students in as before, with nothing logged", async () => {
  const { env, revenuecat, signIn, session } = billing();
  delete env.REVENUECAT_API_KEY_LIVE;
  delete env.SUPABASE_SECRET_KEY;
  assert.deepEqual(await logged(signIn), []);
  assert.equal((await session()).signedIn, true);
  assert.equal(revenuecat.calls.length, 0);
});

quietly("the check answers for the account that is signed in, and nobody else", async () => {
  const { ann, supabase, revenuecat, event, request, jar, check, holds } = billing();
  revenuecat.buy(ann, COURSE);
  await event("NON_RENEWING_PURCHASE");

  assert.deepEqual(await check("block_chords"), { held: false, unavailable: false }, "signed out");

  supabase.addUser("bob@example.com", PASSWORD);
  await request("/auth/sign-in", { method: "POST", form: { email: "bob@example.com", password: PASSWORD } });
  assert.equal(await holds("block_chords"), false);

  jar.clear();
  await request("/auth/sign-in", { method: "POST", form: { email: EMAIL, password: PASSWORD } });
  assert.equal(await holds("block_chords"), true);
  assert.equal(await holds("no_such_entitlement"), false);
});

quietly("the check refuses an entitlement past its end date even if no event said so", async () => {
  const { ann, supabase, signIn, holds } = billing();
  await signIn();
  supabase.entitlements.push({
    user_id: ann,
    environment: "production",
    entitlement_id: "all_access",
    expires_at: new Date(Date.now() - 1000).toISOString(),
  });
  assert.equal(await holds("all_access"), false);
});

// A signed-in subscriber whose stored period ended a moment ago, with no event about it yet and
// RevenueCat not yet asked again.
async function periodJustEnded({ ago = 20_000 } = {}) {
  const site = billing();
  const { ann, revenuecat, supabase, event, signIn } = site;
  await signIn();
  revenuecat.buy(ann, SUBSCRIPTION, { days: 30 });
  await event("INITIAL_PURCHASE");
  revenuecat.buy(ann, SUBSCRIPTION, { days: -ago / DAY });
  supabase.entitlements[0].expires_at = new Date(Date.now() - ago).toISOString();
  revenuecat.calls.length = 0;
  return { ...site, subscription: revenuecat.customer(ann).subscriptions[SUBSCRIPTION.product] };
}

quietly("a check inside the period paid for does not ask RevenueCat", async () => {
  const { ann, revenuecat, event, signIn, holds } = billing();
  await signIn();
  revenuecat.buy(ann, SUBSCRIPTION, { days: 30 });
  await event("INITIAL_PURCHASE");
  revenuecat.calls.length = 0;

  assert.equal(await holds("all_access"), true);
  assert.equal(await holds("block_chords"), false);
  assert.equal(revenuecat.calls.length, 0);
});

quietly("a subscriber who renewed is held before the renewal event arrives", async () => {
  const { ann, revenuecat, supabase, holds } = await periodJustEnded();
  revenuecat.buy(ann, SUBSCRIPTION, { days: 30 });

  assert.equal(await holds("all_access"), true);

  assert.ok(Date.parse(supabase.entitlements[0].expires_at) > Date.now() + 29 * DAY);
  assert.equal(await holds("all_access"), true);
  assert.equal(revenuecat.calls.length, 1, "asked once, then read from the account again");
});

quietly("a subscriber is held while RevenueCat has yet to hear of the renewal, for an hour at most", async () => {
  const renewing = await periodJustEnded();
  assert.equal(await renewing.holds("all_access"), true);
  assert.equal(await renewing.holds("all_access"), true);
  assert.equal(renewing.revenuecat.calls.length, 1);
  const until = Date.parse(renewing.supabase.entitlements[0].expires_at);
  assert.ok(until > Date.now() && until <= Date.now() + HOUR);

  const neverRenewed = await periodJustEnded({ ago: HOUR + 1000 });
  assert.equal(await neverRenewed.holds("all_access"), false);
  assert.deepEqual(neverRenewed.stored(), []);
});

for (const [why, field] of [
  ["was cancelled", "unsubscribe_detected_at"],
  ["could not be charged for", "billing_issues_detected_at"],
  ["was refunded", "refunded_at"],
]) {
  quietly(`a subscription that ${why} is not held once its period ends`, async () => {
    const { revenuecat, subscription, holds, stored } = await periodJustEnded();
    subscription[field] = new Date().toISOString();

    assert.equal(await holds("all_access"), false);

    assert.deepEqual(stored(), []);
    assert.equal(await holds("all_access"), false);
    assert.equal(revenuecat.calls.length, 1, "an ended subscription is asked about once");
  });
}

quietly("when RevenueCat cannot be asked about a period that ended, the check could not find out", async () => {
  const { revenuecat, check, stored } = await periodJustEnded();
  revenuecat.respond = () => new Response("oops", { status: 500 });
  assert.deepEqual(await check("all_access"), { held: false, unavailable: true });
  assert.deepEqual(stored(), ["all_access"]);
});

quietly("a renewal stored while the check was asking RevenueCat is what it answers", async () => {
  const { ann, revenuecat, subscription, event, holds } = await periodJustEnded();
  subscription.unsubscribe_detected_at = new Date().toISOString();
  revenuecat.respond = async (request) => {
    revenuecat.respond = null;
    revenuecat.now = Date.now() - 1000;
    const older = await revenuecat.fetch(request);
    revenuecat.now = null;
    revenuecat.buy(ann, SUBSCRIPTION, { days: 30 });
    await event("RENEWAL");
    return older;
  };
  assert.equal(await holds("all_access"), true);
});

quietly("the check says when it could not find out, rather than that nothing is held", async () => {
  const { env, supabase, fetch, jar, signIn } = billing();
  await signIn();
  const access = jar.get(COOKIES.access);
  const failing = async () => {
    throw new TypeError("network down");
  };
  const unknown = { held: false, unavailable: true };
  assert.deepEqual(await holdsEntitlement({ env, fetch: failing, access }, "block_chords"), unknown);
  assert.deepEqual(await holdsEntitlement({ env: {}, fetch, access }, "block_chords"), unknown);
  supabase.expireAccessTokens();
  assert.deepEqual(await holdsEntitlement({ env, fetch, access }, "block_chords"), unknown);
});

quietly("the check says it could not find out when Supabase's answer is not a list of rows", async () => {
  const { env, jar, signIn } = billing();
  await signIn();
  const access = jar.get(COOKIES.access);
  for (const body of ["", "null", "{}", "<html>"]) {
    const fetch = async () => new Response(body, { status: 200 });
    assert.deepEqual(await holdsEntitlement({ env, fetch, access }, "block_chords"), { held: false, unavailable: true }, body);
  }
});

test("each event and what came of it are logged", async () => {
  const { ann, revenuecat, event } = billing();
  revenuecat.buy(ann, COURSE);
  const lines = (await logged(() => event("NON_RENEWING_PURCHASE"))).map(({ line }) => JSON.parse(line));
  assert.deepEqual(
    lines.map(({ message, appUserId }) => ({ message, appUserId })),
    [
      { message: "revenuecat_webhook", appUserId: ann },
      { message: "entitlements_synced", appUserId: ann },
    ],
  );
  assert.deepEqual(lines[1], {
    message: "entitlements_synced",
    appUserId: ann,
    environment: "production",
    outcome: "synced",
    held: ["block_chords"],
  });
});

test("no key is ever logged", async () => {
  const { env, revenuecat, event, signIn } = billing();
  revenuecat.respond = () => new Response("no", { status: 401 });
  const lines = await logged(async () => {
    await event("RENEWAL");
    await signIn();
    env.SUPABASE_SECRET_KEY = "sb_secret_wrong";
    revenuecat.respond = null;
    await event("RENEWAL");
  });
  const said = lines.map(({ line }) => line).join("\n");
  assert.ok(lines.some(({ level }) => level === "error"));
  for (const key of [FAKE_REVENUECAT_KEY, FAKE_SECRET_KEY, "sb_secret_wrong", SECRET]) assert.equal(said.includes(key), false);
});
