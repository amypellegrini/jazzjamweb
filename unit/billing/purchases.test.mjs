import { test } from "node:test";
import assert from "node:assert/strict";
import { createBilling, PurchaseUnavailableError, SDK_URL } from "../../src/assets/js/billing/purchases.mjs";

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
function fakeSdk({ anonymous = false, sandbox = false, offerings = OFFERINGS, userId } = {}) {
  const calls = { configure: [], purchase: [] };
  const Purchases = {
    configure(config) {
      calls.configure.push(config);
      return {
        getAppUserId: () => userId ?? config.appUserId,
        isAnonymous: () => anonymous,
        isSandbox: () => sandbox,
        getOfferings: async () => offerings,
        purchase: async (params) => {
          calls.purchase.push(params);
          return { customerInfo: { originalAppUserId: config.appUserId } };
        },
      };
    },
  };
  return { Purchases, calls };
}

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

test("the SDK is configured once, however many times it is asked for", async () => {
  const { billing, requests, sdk, loads } = harness();
  const [first, second] = await Promise.all([billing.purchases(), billing.purchases()]);
  assert.equal(first, second);
  assert.equal(await billing.purchases(), first);
  assert.equal(requests.length, 1);
  assert.equal(loads(), 1);
  assert.equal(sdk.calls.configure.length, 1);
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
  assert.deepEqual(sdk.calls.purchase, [{ rcPackage: monthly, customerEmail: "student@example.com" }]);
  assert.equal(result.customerInfo.originalAppUserId, USER_ID);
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
