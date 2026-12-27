import { test } from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers.mjs";

// Shaped like Paddle's client-side tokens (test_ in sandbox, live_ in live, then 27 letters
// and digits), made up.
const LIVE_TOKEN = "live_FAKEliveTokenNotReal0000001";
const SANDBOX_TOKEN = "test_FAKEtestTokenNotReal0000002";

function context(overrides = {}) {
  const made = setup();
  Object.assign(made.env, { PADDLE_CLIENT_TOKEN_LIVE: LIVE_TOKEN, PADDLE_CLIENT_TOKEN_SANDBOX: SANDBOX_TOKEN }, overrides);
  for (const [name, value] of Object.entries(overrides)) if (value === undefined) delete made.env[name];
  const errors = [];
  async function config() {
    const original = console.error;
    console.error = (line) => errors.push(String(line));
    try {
      return await made.request("/billing/payment-config");
    } finally {
      console.error = original;
    }
  }
  return { ...made, config, errors };
}

// People arrive from a Paddle email, in whatever browser opens it.
test("a signed-out visitor is given Paddle's live client-side token and nothing else", async () => {
  const response = await context().config();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { token: LIVE_TOKEN, environment: "production" });
});

test("the token does not depend on Supabase being set up or reachable", async () => {
  assert.equal((await context({ SUPABASE_URL: undefined }).config()).status, 200);
  assert.equal((await context({ SUPABASE_URL: "https://down.supabase.test" }).config()).status, 200);
});

test("the sandbox environment is given the sandbox token", async () => {
  const response = await context({ BILLING_ENVIRONMENT: "sandbox" }).config();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { token: SANDBOX_TOKEN, environment: "sandbox" });
});

for (const [BILLING_ENVIRONMENT, setting, other] of [
  ["production", "PADDLE_CLIENT_TOKEN_LIVE", SANDBOX_TOKEN],
  ["sandbox", "PADDLE_CLIENT_TOKEN_SANDBOX", LIVE_TOKEN],
]) {
  test(`${BILLING_ENVIRONMENT} never falls back to the other environment's token`, async () => {
    const response = await context({ BILLING_ENVIRONMENT, [setting]: undefined }).config();
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: "unavailable" });
  });

  test(`${BILLING_ENVIRONMENT} refuses anything but its own kind of token in ${setting}, and never repeats it`, async () => {
    for (const value of [
      other,
      "pdl_sdbx_apikey_FAKE0000notarealkey0000FAKE",
      "pdl_live_apikey_FAKE0000notarealkey0000FAKE",
      "live_apikey_FAKE0000notarealkey0000FAKE",
      "test_apikey_FAKE0000notarealkey0000FAKE",
      "sk_FAKE0000notarealkey0000FAKE",
      "pdl_FAKEpublicKeyNotReal0123456789ab",
    ]) {
      const { config, errors } = context({ BILLING_ENVIRONMENT, [setting]: value });
      const response = await config();
      assert.equal(response.status, 503, value);
      assert.deepEqual(await response.json(), { error: "misconfigured" });
      assert.equal(errors.length, 1, value);
      assert.ok(errors[0].includes(setting), errors[0]);
      assert.equal(errors[0].includes(value.slice(-12)), false, errors[0]);
    }
  });
}

// A token cut short in a paste would only fail later, in front of a visitor.
for (const [BILLING_ENVIRONMENT, setting, token] of [
  ["production", "PADDLE_CLIENT_TOKEN_LIVE", LIVE_TOKEN],
  ["sandbox", "PADDLE_CLIENT_TOKEN_SANDBOX", SANDBOX_TOKEN],
]) {
  test(`${BILLING_ENVIRONMENT} refuses a token in ${setting} that is not exactly as long as Paddle's, and never repeats it`, async () => {
    for (const value of [token.slice(0, 9), token.slice(0, -1), `${token}0`, `${token}\n`, `${token.slice(0, -1)}-`]) {
      const { config, errors } = context({ BILLING_ENVIRONMENT, [setting]: value });
      const response = await config();
      assert.equal(response.status, 503, value);
      assert.deepEqual(await response.json(), { error: "misconfigured" });
      assert.equal(errors.length, 1, value);
      assert.ok(errors[0].includes(setting), errors[0]);
      assert.equal(errors[0].includes(value.trim()), false, errors[0]);
    }
  });
}

test("anything but exactly sandbox in BILLING_ENVIRONMENT is given the live token", async () => {
  for (const BILLING_ENVIRONMENT of [undefined, "", "Sandbox", "sandbox ", "staging"]) {
    const response = await context({ BILLING_ENVIRONMENT }).config();
    assert.equal((await response.json()).token, LIVE_TOKEN);
  }
});

test("the token is only answered to a GET", async () => {
  const { request } = context();
  assert.equal((await request("/billing/payment-config", { method: "POST", form: {} })).status, 404);
});

test("the token opens nothing up on /billing/config, which still needs a sign-in", async () => {
  const { request } = context({ REVENUECAT_API_KEY_LIVE: "pdl_LiveKeyForJazzJam" });
  const response = await request("/billing/config");
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "signed_out" });
});
