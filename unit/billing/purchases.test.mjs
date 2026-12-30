import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createBilling,
  PurchaseUnavailableError,
  PurchaseUnconfirmedError,
  SDK_URL,
} from "../../src/assets/js/billing/purchases.mjs";

const USER_ID = "4f8b1c1e-7c1d-4f0e-9d0a-2f5a0c3b9e11";
const CONFIG = { apiKey: "pdl_SandboxKey", appUserId: USER_ID, email: "student@example.com", environment: "sandbox" };

const monthly = { identifier: "$rc_monthly" };
const annual = { identifier: "$rc_annual" };
const OFFERINGS = {
  current: { identifier: "default", availablePackages: [monthly, annual] },
  all: {
    default: { identifier: "default", availablePackages: [monthly, annual] },
    other: { identifier: "other", availablePackages: [annual] },
  },
};

// The slice of @revenuecat/purchases-js the site uses, recording what it is asked.
// entitlements: what RevenueCat says the student holds, as { id: { isSandbox } }, or an
// Error for a RevenueCat that cannot be asked.
function fakeSdk({ anonymous = false, sandbox = false, offerings = OFFERINGS, userId, driftsTo, entitlements = {}, purchaseError } = {}) {
  // purchasedAs: the app user id of the instance each checkout was opened on.
  const calls = { configure: [], purchase: [], purchasedAs: [] };
  const Purchases = {
    configure(config) {
      calls.configure.push(config);
      let current = userId ?? config.appUserId;
      return {
        getAppUserId: () => current,
        isAnonymous: () => anonymous,
        isSandbox: () => sandbox,
        getCustomerInfo: async () => {
          if (entitlements instanceof Error) throw entitlements;
          return { entitlements: { active: entitlements } };
        },
        getOfferings: async () => {
          // Something else on the page changing the SDK's user while a purchase is being set up.
          if (driftsTo) current = driftsTo;
          return offerings;
        },
        purchase: async (params) => {
          calls.purchase.push(params);
          calls.purchasedAs.push(current);
          if (purchaseError) throw purchaseError;
          return { customerInfo: { originalAppUserId: current } };
        },
      };
    },
  };
  return { Purchases, calls };
}

// A page whose signed-in account can change under it, the way it does when someone
// signs out and another person signs in from a second tab. who.current is the
// /billing/config answer: a config, or { status, error } for a refusal.
function page(first, sdk = fakeSdk()) {
  const who = { current: first };
  const visited = [];
  let requests = 0;
  let loads = 0;
  const billing = createBilling({
    fetch: async () => {
      requests++;
      const { status, error } = who.current;
      return error
        ? new Response(JSON.stringify({ error }), { status })
        : new Response(JSON.stringify(who.current));
    },
    loadSdk: async () => {
      loads++;
      return { Purchases: sdk.Purchases };
    },
    location: { pathname: "/courses/block-chords/", search: "", assign: (to) => visited.push(to) },
  });
  return { billing, who, visited, sdk, requests: () => requests, loads: () => loads };
}

const OTHER_ID = "9a2c7d40-1b5e-4c8f-a3d6-7e0f1b2c3d4e";
const OTHER = { ...CONFIG, appUserId: OTHER_ID, email: "other@example.com" };
const SIGNED_OUT = { status: 401, error: "signed_out" };

function harness({ status = 200, body = CONFIG, sdk = fakeSdk(), fetchFails = false } = {}) {
  const requests = [];
  const visited = [];
  let loads = 0;
  const billing = createBilling({
    fetch: async (url, init) => {
      requests.push({ url: String(url), init });
      if (fetchFails) throw new TypeError("network down");
      return new Response(JSON.stringify(body), { status });
    },
    loadSdk: async () => {
      loads++;
      return { Purchases: sdk.Purchases };
    },
    location: { pathname: "/courses/block-chords/", search: "?from=lesson", assign: (to) => visited.push(to) },
  });
  return { billing, requests, visited, sdk, loads: () => loads };
}

async function refusal(promise) {
  const error = await promise.then(
    () => null,
    (caught) => caught,
  );
  assert.ok(error instanceof PurchaseUnavailableError, `expected a refusal, got ${error}`);
  return error.code;
}

test("the SDK is configured with the signed-in student's Supabase user id as its app user id", async () => {
  const { billing, requests, sdk } = harness();
  await billing.purchases();
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, "/billing/config");
  assert.equal(requests[0].init.credentials, "same-origin");
  assert.deepEqual(sdk.calls.configure, [{ apiKey: "pdl_SandboxKey", appUserId: USER_ID }]);
});

test("for the same student the SDK is configured once, however many times it is asked for", async () => {
  const { billing, requests, sdk, loads } = harness();
  const [first, second] = await Promise.all([billing.purchases(), billing.purchases()]);
  assert.equal(first, second);
  assert.equal(await billing.purchases(), first);
  assert.equal(loads(), 1);
  assert.equal(sdk.calls.configure.length, 1);
  // ...but who is signed in is asked every time.
  assert.equal(requests.length, 3);
});

test("the same student buying twice is checked twice and configured once", async () => {
  const { billing, sdk, requests, loads } = page(CONFIG);
  await billing.startPurchase();
  await billing.startPurchase();
  assert.equal(requests(), 2);
  assert.equal(loads(), 1);
  assert.equal(sdk.calls.configure.length, 1);
  assert.deepEqual(sdk.calls.purchasedAs, [USER_ID, USER_ID]);
});

// The page was opened by one student; by the time Buy is pressed another is signed
// in (the first signed out, the second signed in, in another tab).
test("when the account has changed since the page configured the SDK, the checkout is the new student's", async () => {
  const { billing, who, sdk } = page(CONFIG);
  await billing.purchases();
  who.current = OTHER;
  await billing.startPurchase();
  assert.deepEqual(sdk.calls.configure, [
    { apiKey: "pdl_SandboxKey", appUserId: USER_ID },
    { apiKey: "pdl_SandboxKey", appUserId: OTHER_ID },
  ]);
  assert.deepEqual(sdk.calls.purchasedAs, [OTHER_ID]);
  assert.deepEqual(sdk.calls.purchase, [
    { rcPackage: monthly, customerEmail: "other@example.com", skipSuccessPage: true },
  ]);
});

test("when the account changes between two purchases, the second is never the first student's", async () => {
  const { billing, who, sdk } = page(CONFIG);
  await billing.startPurchase();
  who.current = OTHER;
  await billing.startPurchase();
  assert.deepEqual(sdk.calls.purchasedAs, [USER_ID, OTHER_ID]);
  assert.deepEqual(
    sdk.calls.purchase.map(({ customerEmail }) => customerEmail),
    ["student@example.com", "other@example.com"],
  );
});

test("after a sign-out, a page that had the SDK configured sends the visitor to sign in and opens no checkout", async () => {
  const { billing, who, visited, sdk } = page(CONFIG);
  await billing.startPurchase();
  who.current = SIGNED_OUT;
  assert.equal(await refusal(billing.startPurchase()), "signed_out");
  assert.deepEqual(visited, ["/account/sign-in/?next=%2Fcourses%2Fblock-chords%2F"]);
  assert.equal(sdk.calls.purchase.length, 1);
  assert.equal(await refusal(billing.purchases()), "signed_out");

  // Whoever signs in next gets an SDK of their own, never the one left behind.
  who.current = OTHER;
  await billing.startPurchase();
  assert.deepEqual(sdk.calls.purchasedAs, [USER_ID, OTHER_ID]);
});

test("when who is signed in cannot be checked, a page that had the SDK configured opens no checkout", async () => {
  const { billing, who, visited, sdk } = page(CONFIG);
  await billing.purchases();
  who.current = { status: 503, error: "unavailable" };
  assert.equal(await refusal(billing.startPurchase()), "unavailable");
  assert.deepEqual(visited, []);
  assert.deepEqual(sdk.calls.purchase, []);
});

test("purchases() gives the SDK of whoever is signed in when it is called", async () => {
  const { billing, who } = page(CONFIG);
  const first = await billing.purchases();
  who.current = OTHER;
  const second = await billing.purchases();
  assert.equal(first.getAppUserId(), USER_ID);
  assert.equal(second.getAppUserId(), OTHER_ID);
  assert.notEqual(first, second);
});

test("an SDK whose user changed while the purchase was being set up opens no checkout", async () => {
  const sdk = fakeSdk({ driftsTo: OTHER_ID });
  const { billing } = page(CONFIG, sdk);
  assert.equal(await refusal(billing.startPurchase()), "unavailable");
  assert.deepEqual(sdk.calls.purchase, []);
});

test("two purchases started together are both the signed-in student's, on one configured SDK", async () => {
  const { billing, sdk, requests } = page(CONFIG);
  await Promise.all([billing.startPurchase(), billing.startPurchase()]);
  assert.deepEqual(sdk.calls.purchasedAs, [USER_ID, USER_ID]);
  assert.equal(sdk.calls.configure.length, 1);
  assert.equal(requests(), 2);
});

test("signed out, the SDK is never loaded or configured, so there is nothing to buy with", async () => {
  const { billing, sdk, loads } = harness({ status: 401, body: { error: "signed_out" } });
  assert.equal(await refusal(billing.purchases()), "signed_out");
  assert.equal(loads(), 0);
  assert.deepEqual(sdk.calls.configure, []);
});

test("starting a purchase while signed out sends the visitor to sign in, and back here afterwards", async () => {
  const { billing, visited, sdk, loads } = harness({ status: 401, body: { error: "signed_out" } });
  assert.equal(await refusal(billing.startPurchase()), "signed_out");
  assert.deepEqual(visited, ["/account/sign-in/?next=%2Fcourses%2Fblock-chords%2F%3Ffrom%3Dlesson"]);
  assert.equal(loads(), 0);
  assert.deepEqual(sdk.calls.purchase, []);
});

test("a config with no app user id is refused rather than left for RevenueCat to make one up", async () => {
  for (const appUserId of [undefined, null, "", 7]) {
    const { billing, sdk, loads } = harness({ body: { ...CONFIG, appUserId } });
    assert.equal(await refusal(billing.purchases()), "unavailable");
    assert.equal(loads(), 0);
    assert.deepEqual(sdk.calls.configure, []);
  }
});

test("an SDK that ends up anonymous, or as someone else, is refused", async () => {
  for (const sdk of [fakeSdk({ anonymous: true }), fakeSdk({ userId: "someone-else" })]) {
    const { billing } = harness({ sdk });
    assert.equal(await refusal(billing.startPurchase()), "unavailable");
    assert.deepEqual(sdk.calls.purchase, []);
  }
});

test("a sandbox key on a site that says it is production is refused", async () => {
  const sdk = fakeSdk({ sandbox: true });
  const { billing } = harness({ sdk, body: { ...CONFIG, environment: "production" } });
  assert.equal(await refusal(billing.startPurchase()), "misconfigured");
  assert.deepEqual(sdk.calls.purchase, []);
});

test("the Worker's own refusals are passed on by their code", async () => {
  for (const code of ["unavailable", "misconfigured"]) {
    const { billing, visited } = harness({ status: 503, body: { error: code } });
    assert.equal(await refusal(billing.startPurchase()), code);
    assert.deepEqual(visited, []);
  }
});

// What the Worker answers when Supabase cannot be reached: the student may well be
// signed in, so the sign-in page is the wrong place to send them.
test("a 503 from the Worker never sends a student to sign in; it is an error for the page to show", async () => {
  const { billing, visited, sdk, loads } = harness({ status: 503, body: { error: "unavailable" } });
  const error = await billing.startPurchase().then(
    () => null,
    (caught) => caught,
  );
  assert.ok(error instanceof PurchaseUnavailableError);
  assert.equal(error.code, "unavailable");
  assert.equal(error.name, "PurchaseUnavailableError");
  assert.deepEqual(visited, []);
  assert.equal(loads(), 0);
  assert.deepEqual(sdk.calls.purchase, []);
});

test("a 503 with no code the page knows, or a 401 that is not signed_out, does not send anyone to sign in", async () => {
  for (const [status, body] of [
    [503, {}],
    [503, { error: "signed_out_ish" }],
    [401, {}],
    [401, { error: "unauthorized" }],
    [500, "<html>"],
  ]) {
    const { billing, visited } = harness({ status, body });
    assert.equal(await refusal(billing.startPurchase()), "unavailable");
    assert.deepEqual(visited, []);
  }
});

test("no answer from the Worker, or one that is not JSON, means purchases are unavailable", async () => {
  assert.equal(await refusal(harness({ fetchFails: true }).billing.purchases()), "unavailable");
  assert.equal(await refusal(harness({ status: 404, body: "<html>" }).billing.purchases()), "unavailable");
  assert.equal(await refusal(harness({ status: 200, body: "static page" }).billing.purchases()), "unavailable");
});

test("a refusal is not remembered: signing in and asking again works", async () => {
  let signedIn = false;
  const sdk = fakeSdk();
  const billing = createBilling({
    fetch: async () =>
      signedIn
        ? new Response(JSON.stringify(CONFIG))
        : new Response(JSON.stringify({ error: "signed_out" }), { status: 401 }),
    loadSdk: async () => ({ Purchases: sdk.Purchases }),
    location: { pathname: "/", search: "", assign() {} },
  });
  assert.equal(await refusal(billing.purchases()), "signed_out");
  signedIn = true;
  await billing.purchases();
  assert.equal(sdk.calls.configure.length, 1);
});

test("a purchase is of the current offering's first package, in the student's name", async () => {
  const { billing, sdk } = harness();
  const result = await billing.startPurchase();
  assert.deepEqual(sdk.calls.purchase, [
    { rcPackage: monthly, customerEmail: "student@example.com", skipSuccessPage: true },
  ]);
  assert.equal(result.customerInfo.originalAppUserId, USER_ID);
});

// The SDK ends a paid checkout on a page of its own, and settles only once the student presses
// Continue there: a page that has somewhere to take a buyer could not do it by itself.
test("a paid checkout ends without a page of the SDK's own to press through, email or not", async () => {
  for (const email of ["student@example.com", null]) {
    const sdk = fakeSdk();
    await page({ ...CONFIG, email }, sdk).billing.startPurchase();
    assert.equal(sdk.calls.purchase[0].skipSuccessPage, true);
  }
});

test("a purchase can name its offering and package", async () => {
  const { billing, sdk } = harness();
  await billing.startPurchase({ offeringId: "other", packageId: "$rc_annual" });
  assert.equal(sdk.calls.purchase[0].rcPackage, annual);
});

test("asking for something RevenueCat does not offer is refused, not swapped for something else", async () => {
  const attempts = [
    { offeringId: "missing" },
    { packageId: "$rc_lifetime" },
    { offeringId: "other", packageId: "$rc_monthly" },
  ];
  for (const attempt of attempts) {
    const { billing, sdk } = harness();
    assert.equal(await refusal(billing.startPurchase(attempt)), "not_offered");
    assert.deepEqual(sdk.calls.purchase, []);
  }
  const empty = harness({ sdk: fakeSdk({ offerings: { current: null, all: {} } }) });
  assert.equal(await refusal(empty.billing.startPurchase()), "not_offered");
});

test("the SDK is the copy this site serves, not a third party's", () => {
  assert.equal(SDK_URL, "/assets/vendor/revenuecat/purchases.es.js");
});

// The buy page (src/assets/js/billing/buy-page.mjs) sends a signed-out visitor to sign in
// and back to the plan they pressed, which is not the address they were on.
test("a purchase can say where to come back to after signing in", async () => {
  const { billing, visited } = harness({ status: 401, body: { error: "signed_out" } });
  const returnTo = "/courses/block-chords/buy/?plan=lifetime#plans";
  assert.equal(await refusal(billing.startPurchase({ returnTo })), "signed_out");
  assert.deepEqual(visited, [`/account/sign-in/?next=${encodeURIComponent(returnTo)}`]);
});

test("entitlements() lists what the signed-in student holds", async () => {
  const sdk = fakeSdk({ entitlements: { block_chords: { isSandbox: false }, all_access: { isSandbox: false } } });
  const { billing } = harness({ sdk, body: { ...CONFIG, environment: "production" } });
  assert.deepEqual(await billing.entitlements(), ["block_chords", "all_access"]);
  assert.deepEqual(await harness().billing.entitlements(), []);
});

// Sandbox and live purchases grant the same entitlements (docs/billing-setup.md), so on
// the live site one bought with a test card is not something the student owns.
test("on the live site an entitlement from a sandbox purchase does not count; in sandbox it does", async () => {
  const held = { block_chords: { isSandbox: true }, all_access: { isSandbox: false } };
  const live = harness({ sdk: fakeSdk({ entitlements: held }), body: { ...CONFIG, environment: "production" } });
  assert.deepEqual(await live.billing.entitlements(), ["all_access"]);
  const sandbox = harness({ sdk: fakeSdk({ entitlements: held }) });
  assert.deepEqual(await sandbox.billing.entitlements(), ["block_chords", "all_access"]);
});

test("signed out, entitlements() is refused, loads no SDK and sends nobody anywhere", async () => {
  const { billing, visited, loads } = harness({ status: 401, body: { error: "signed_out" } });
  assert.equal(await refusal(billing.entitlements()), "signed_out");
  assert.equal(loads(), 0);
  assert.deepEqual(visited, []);
});

test("a student who already holds one of the named entitlements is not sold it again", async () => {
  for (const id of ["block_chords", "all_access"]) {
    const sdk = fakeSdk({ entitlements: { [id]: { isSandbox: false } } });
    const { billing } = harness({ sdk });
    const attempt = billing.startPurchase({ unlessEntitledTo: ["block_chords", "all_access"] });
    assert.equal(await refusal(attempt), "already_owned");
    assert.deepEqual(sdk.calls.purchase, []);
  }
});

test("holding some other entitlement, or none, does not stop the purchase", async () => {
  for (const entitlements of [{}, { something_else: { isSandbox: false } }]) {
    const sdk = fakeSdk({ entitlements });
    const { billing } = harness({ sdk });
    await billing.startPurchase({ unlessEntitledTo: ["block_chords", "all_access"] });
    assert.equal(sdk.calls.purchase.length, 1);
  }
});

// Not knowing is not a no: selling the course twice is worse than asking to try again.
test("when RevenueCat cannot say what the student holds, no checkout opens", async () => {
  const down = new Error("RevenueCat is down");
  const sdk = fakeSdk({ entitlements: down });
  const { billing } = harness({ sdk });
  await assert.rejects(billing.startPurchase({ unlessEntitledTo: ["block_chords"] }), down);
  assert.deepEqual(sdk.calls.purchase, []);
});

// The student changed between the check and the checkout: what was checked was not theirs.
test("what a student holds is asked of the SDK the checkout then opens on", async () => {
  const sdk = fakeSdk({ driftsTo: OTHER_ID });
  const { billing } = page(CONFIG, sdk);
  assert.equal(await refusal(billing.startPurchase({ unlessEntitledTo: ["block_chords"] })), "unavailable");
  assert.deepEqual(sdk.calls.purchase, []);
});

// The SDK's errorCode for one of these is no guide to whether the card was charged: the same
// codes cover a checkout that never started and a payment whose outcome it could not fetch.
test("once the checkout is open, a failure is one whose payment cannot be ruled out", async () => {
  for (const errorCode of [0, 2, 10, 20]) {
    const cause = Object.assign(new Error("the SDK's own words"), { errorCode });
    const { billing } = harness({ sdk: fakeSdk({ purchaseError: cause }) });
    await assert.rejects(billing.startPurchase(), (error) => {
      assert.ok(error instanceof PurchaseUnconfirmedError);
      assert.equal(error.cause, cause);
      return true;
    });
  }
});

test("a checkout the student closed is passed on as the SDK's own cancellation", async () => {
  const cancelled = Object.assign(new Error("cancelled"), { errorCode: 1 });
  const { billing } = harness({ sdk: fakeSdk({ purchaseError: cancelled }) });
  await assert.rejects(billing.startPurchase(), (error) => error === cancelled);
});

test("a failure before the checkout opens is never mistaken for an unconfirmed payment", async () => {
  const down = Object.assign(new Error("network"), { errorCode: 10 });
  const { billing, sdk } = harness({ sdk: fakeSdk({ entitlements: down }) });
  await assert.rejects(billing.startPurchase({ unlessEntitledTo: ["block_chords"] }), (error) => error === down);
  assert.deepEqual(sdk.calls.purchase, []);
});

// After a payment the SDK takes its checkout off the page and asks for the customer once more;
// if that request fails it never settles (tests/revenuecat-sdk.spec.ts has the real one).
function paidCheckout(t, purchase) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const watch = { gone: null, stopped: 0 };
  const sdk = fakeSdk();
  const configure = sdk.Purchases.configure;
  sdk.Purchases.configure = (config) => ({ ...configure(config), purchase });
  const billing = createBilling({
    fetch: async () => new Response(JSON.stringify(CONFIG)),
    loadSdk: async () => ({ Purchases: sdk.Purchases }),
    location: { pathname: "/", search: "", assign() {} },
    watchCheckout: (gone) => {
      watch.gone = gone;
      return () => watch.stopped++;
    },
  });
  return { billing, watch };
}
// Lets everything already under way run, timers aside.
const soon = () => new Promise((resolve) => setImmediate(resolve));

test("a purchase left unsettled once its checkout has gone is unconfirmed, not waited for for ever", async (t) => {
  const { billing, watch } = paidCheckout(t, () => new Promise(() => {}));
  const outcome = billing.startPurchase().catch((error) => error);
  let ended = false;
  outcome.then(() => (ended = true));
  await soon();
  // An open checkout can stay open for as long as the student likes.
  t.mock.timers.tick(3_600_000);
  await soon();
  assert.equal(ended, false);

  watch.gone();
  t.mock.timers.tick(0);
  t.mock.timers.tick(60_000);
  assert.ok((await outcome) instanceof PurchaseUnconfirmedError);
  assert.equal(watch.stopped, 1);
});

test("a purchase that settles soon after its checkout has gone is completed as usual", async (t) => {
  let settle;
  const { billing, watch } = paidCheckout(t, () => new Promise((resolve) => (settle = resolve)));
  const outcome = billing.startPurchase();
  await soon();
  watch.gone();
  t.mock.timers.tick(0);
  t.mock.timers.tick(1000);
  settle({ customerInfo: "theirs" });
  assert.deepEqual(await outcome, { customerInfo: "theirs" });
  assert.equal(watch.stopped, 1);
});

// The SDK empties the checkout and rejects in one go when the student closes it, and goes on
// reporting Back as a cancellation after the checkout has gone for good.
test("closing the checkout is a cancellation; the same answer after a payment is not", async (t) => {
  const cancelled = Object.assign(new Error("cancelled"), { errorCode: 1 });
  let reject;
  const { billing, watch } = paidCheckout(t, () => new Promise((_, no) => (reject = no)));

  let outcome = billing.startPurchase().catch((error) => error);
  await soon();
  watch.gone();
  reject(cancelled);
  assert.equal(await outcome, cancelled);

  outcome = billing.startPurchase().catch((error) => error);
  await soon();
  watch.gone();
  t.mock.timers.tick(0);
  reject(cancelled);
  const error = await outcome;
  assert.ok(error instanceof PurchaseUnconfirmedError);
  assert.equal(error.cause, cancelled);
});

test("entitlements() can be given a time limit, and one stalled look does not hold up the next", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let stalls = true;
  const billing = createBilling({
    fetch: (url, { signal }) =>
      stalls
        ? new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)))
        : Promise.resolve(new Response(JSON.stringify(CONFIG))),
    loadSdk: async () => ({ Purchases: fakeSdk({ entitlements: { block_chords: {} } }).Purchases }),
    location: { pathname: "/", search: "", assign() {} },
  });
  const first = refusal(billing.entitlements({ within: 5000 }));
  await soon();
  t.mock.timers.tick(5000);
  assert.equal(await first, "unavailable");
  stalls = false;
  assert.deepEqual(await billing.entitlements({ within: 5000 }), ["block_chords"]);
});

test("a time limit holds when RevenueCat is what never answers", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const sdk = fakeSdk();
  const configure = sdk.Purchases.configure;
  sdk.Purchases.configure = (config) => ({ ...configure(config), getCustomerInfo: () => new Promise(() => {}) });
  const outcome = refusal(harness({ sdk }).billing.entitlements({ within: 5000 }));
  await soon();
  t.mock.timers.tick(5000);
  assert.equal(await outcome, "unavailable");
});
