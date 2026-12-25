import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setup } from "./helpers.mjs";

const EMAIL = "student@example.com";
// RevenueCat's Paddle keys start pdl_ in sandbox and live alike, so the two are
// told apart by which setting holds them, never by how they look.
const LIVE_KEY = "pdl_LiveKeyForJazzJam";
const SANDBOX_KEY = "pdl_SandboxKeyForJazzJam";

async function context({ signedIn = true, env: overrides = {} } = {}) {
  const made = setup();
  Object.assign(made.env, { REVENUECAT_API_KEY_LIVE: LIVE_KEY, REVENUECAT_API_KEY_SANDBOX: SANDBOX_KEY }, overrides);
  for (const [name, value] of Object.entries(overrides)) if (value === undefined) delete made.env[name];
  if (signedIn) {
    made.supabase.addUser(EMAIL, "correct horse");
    await made.request("/auth/sign-in", { method: "POST", form: { email: EMAIL, password: "correct horse" } });
  }
  const errors = [];
  async function config() {
    const original = console.error;
    console.error = (line) => errors.push(String(line));
    try {
      return await made.request("/billing/config");
    } finally {
      console.error = original;
    }
  }
  return { ...made, config, errors };
}

test("a signed-in student is given the RevenueCat key with their Supabase user id as the app user id", async () => {
  const { config, supabase } = await context();
  const response = await config();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), {
    apiKey: LIVE_KEY,
    appUserId: supabase.users.get(EMAIL).id,
    email: EMAIL,
    environment: "production",
  });
});

test("a signed-out visitor is given nothing to start a purchase with", async () => {
  const { config } = await context({ signedIn: false });
  const response = await config();
  assert.equal(response.status, 401);
  const body = await response.text();
  assert.deepEqual(JSON.parse(body), { error: "signed_out" });
  assert.equal(body.includes("pdl_"), false);
});

test("a student whose session Supabase no longer honours is signed out here too", async () => {
  const { config, jar } = await context({ signedIn: false });
  jar.set("jj_at", "revoked-access");
  jar.set("jj_rt", "revoked-refresh");
  const response = await config();
  assert.equal(response.status, 401);
  assert.equal(jar.has("jj_at"), false);
});

test("a student whose access token has expired is still given their own id, and keeps the new session", async () => {
  const { config, supabase, jar } = await context();
  const before = jar.get("jj_at");
  supabase.expireAccessTokens();
  const response = await config();
  assert.equal(response.status, 200);
  assert.equal((await response.json()).appUserId, supabase.users.get(EMAIL).id);
  assert.notEqual(jar.get("jj_at"), before);
});

// The student is signed in; Supabase just cannot say so right now. Sending them to
// sign in again would be wrong, and would fail too.
test("an outage at Supabase is purchases being unavailable, not the student being signed out", async () => {
  const { config, env, jar } = await context();
  const before = { access: jar.get("jj_at"), refresh: jar.get("jj_rt") };
  env.SUPABASE_URL = "https://down.supabase.test"; // the test fetch throws for any other host
  const response = await config();
  const body = await response.text();
  assert.equal(response.status, 503);
  assert.deepEqual(JSON.parse(body), { error: "unavailable" });
  assert.equal(body.includes("pdl_"), false);
  assert.equal(response.headers.get("cache-control"), "no-store");
  // The session is left for the next visit to try again.
  assert.deepEqual({ access: jar.get("jj_at"), refresh: jar.get("jj_rt") }, before);
});

test("a Supabase error or rate limit is purchases being unavailable too", async () => {
  for (const [status, error_code] of [
    [500, "unexpected_failure"],
    [503, "unexpected_failure"],
    [429, "over_request_rate_limit"],
  ]) {
    const { config, supabase, jar } = await context();
    supabase.fetch = async () =>
      new Response(JSON.stringify({ code: status, error_code }), {
        status,
        headers: { "content-type": "application/json" },
      });
    const response = await config();
    assert.equal(response.status, 503, `Supabase answered ${status}`);
    assert.deepEqual(await response.json(), { error: "unavailable" });
    assert.equal(jar.has("jj_rt"), true);
  }
});

test("an outage with only an access token left is unavailable as well", async () => {
  const { config, env, jar } = await context();
  jar.delete("jj_rt");
  env.SUPABASE_URL = "https://down.supabase.test";
  const response = await config();
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "unavailable" });
  assert.equal(jar.has("jj_at"), true);
});

test("a refresh token Supabase turns down is signed out, even if the access check hit an outage", async () => {
  const { config, supabase, jar } = await context({ signedIn: false });
  jar.set("jj_at", "some-access");
  jar.set("jj_rt", "revoked-refresh");
  const answer = supabase.fetch;
  supabase.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.pathname.endsWith("/user")) return new Response("{}", { status: 500 });
    return answer(input, init);
  };
  const response = await config();
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "signed_out" });
});

test("without Supabase nobody can be signed in, so purchases are unavailable", async () => {
  const { config } = await context({ env: { SUPABASE_URL: undefined } });
  const response = await config();
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "unavailable" });
});

test("purchases are unavailable until the environment's key is set", async () => {
  const { config } = await context({ env: { REVENUECAT_API_KEY_LIVE: undefined } });
  const response = await config();
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "unavailable" });
});

test("production never hands out the sandbox key, even when it is the only key set", async () => {
  for (const BILLING_ENVIRONMENT of [undefined, "", "production", "live", "Sandbox", "sandbox ", "SANDBOX", "staging"]) {
    const { config } = await context({ env: { BILLING_ENVIRONMENT, REVENUECAT_API_KEY_LIVE: undefined } });
    const response = await config();
    const body = await response.text();
    assert.equal(response.status, 503, `BILLING_ENVIRONMENT=${JSON.stringify(BILLING_ENVIRONMENT)}`);
    assert.equal(body.includes(SANDBOX_KEY), false);
  }
});

test("production refuses a live setting that holds a key marked as a sandbox or test key", async () => {
  for (const key of ["rcb_sb_WebBillingSandbox", "strp_sb_StripeSandbox", "test_TestStore"]) {
    const { config, errors } = await context({ env: { REVENUECAT_API_KEY_LIVE: key } });
    const response = await config();
    const body = await response.text();
    assert.equal(response.status, 503, key);
    assert.deepEqual(JSON.parse(body), { error: "misconfigured" });
    assert.equal(body.includes(key), false);
    assert.ok(errors.some((line) => line.includes("REVENUECAT_API_KEY_LIVE")));
    assert.equal(errors.some((line) => line.includes(key)), false);
  }
});

test("production refuses a live setting that holds the same key as the sandbox setting", async () => {
  const { config, errors } = await context({ env: { REVENUECAT_API_KEY_LIVE: SANDBOX_KEY } });
  const response = await config();
  const body = await response.text();
  assert.equal(response.status, 503);
  assert.deepEqual(JSON.parse(body), { error: "misconfigured" });
  assert.equal(body.includes(SANDBOX_KEY), false);
  assert.equal(errors.length, 1);
});

test("the sandbox environment hands out the sandbox key and never the live one", async () => {
  const { config, supabase } = await context({ env: { BILLING_ENVIRONMENT: "sandbox" } });
  const response = await config();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    apiKey: SANDBOX_KEY,
    appUserId: supabase.users.get(EMAIL).id,
    email: EMAIL,
    environment: "sandbox",
  });

  const liveOnly = await context({ env: { BILLING_ENVIRONMENT: "sandbox", REVENUECAT_API_KEY_SANDBOX: undefined } });
  const refused = await liveOnly.config();
  assert.equal(refused.status, 503);
  assert.equal((await refused.text()).includes(LIVE_KEY), false);

  const same = await context({ env: { BILLING_ENVIRONMENT: "sandbox", REVENUECAT_API_KEY_SANDBOX: LIVE_KEY } });
  const mixedUp = await same.config();
  assert.equal(mixedUp.status, 503);
  assert.deepEqual(await mixedUp.json(), { error: "misconfigured" });
});

// Paddle's own API keys start pdl_ too, and RevenueCat has secret keys of its own.
// Either one pasted where the public key belongs would be handed to every browser.
// Clearly fake values, shaped like the real thing.
const SECRET_KEYS = [
  ["pdl_sdbx_apikey_FAKE0000notarealkey0000FAKE", "looks like a Paddle API key"],
  ["pdl_live_apikey_FAKE0000notarealkey0000FAKE", "looks like a Paddle API key"],
  ["sk_FAKE0000notarealkey0000FAKE", "looks like a RevenueCat secret key"],
];

// No run of six characters from the key, so neither the key nor a slice of it.
function leaksPartOf(line, key) {
  for (let i = 0; i + 6 <= key.length; i++) if (line.includes(key.slice(i, i + 6))) return true;
  return false;
}

for (const [BILLING_ENVIRONMENT, setting] of [
  ["sandbox", "REVENUECAT_API_KEY_SANDBOX"],
  ["production", "REVENUECAT_API_KEY_LIVE"],
]) {
  test(`${BILLING_ENVIRONMENT} refuses a secret key in ${setting} and never serves it`, async () => {
    for (const [key, reason] of SECRET_KEYS) {
      const { config, errors } = await context({ env: { BILLING_ENVIRONMENT, [setting]: key } });
      const response = await config();
      const body = await response.text();
      assert.equal(response.status, 503, key);
      assert.deepEqual(JSON.parse(body), { error: "misconfigured" });
      assert.equal(leaksPartOf(body, key), false);
      assert.equal(errors.length, 1, key);
      assert.ok(errors[0].includes(setting), errors[0]);
      assert.ok(errors[0].includes(reason), errors[0]);
      assert.equal(leaksPartOf(errors[0], key), false, errors[0]);
    }
  });

  test(`${BILLING_ENVIRONMENT} still serves a RevenueCat public Paddle key from ${setting}`, async () => {
    const key = "pdl_FAKEpublicKeyNotReal0123456789ab";
    const { config, errors } = await context({ env: { BILLING_ENVIRONMENT, [setting]: key } });
    const response = await config();
    assert.equal(response.status, 200);
    assert.equal((await response.json()).apiKey, key);
    assert.deepEqual(errors, []);
  });
}

test("a misconfigured key is not reported to someone who is signed out", async () => {
  const { config, errors } = await context({ signedIn: false, env: { REVENUECAT_API_KEY_LIVE: SANDBOX_KEY } });
  assert.equal((await config()).status, 401);
  assert.deepEqual(errors, []);
});

test("/billing/config answers only GET, and unknown /billing/ paths are not found", async () => {
  const { request } = await context();
  assert.equal((await request("/billing/config", { method: "POST", form: {} })).status, 404);
  assert.equal((await request("/billing/other")).status, 404);
});

test("the deployed Worker declares itself production", () => {
  const source = readFileSync(new URL("../../wrangler.jsonc", import.meta.url), "utf8");
  const config = JSON.parse(source.replace(/^\s*\/\/.*$/gm, ""));
  assert.equal(config.vars.BILLING_ENVIRONMENT, "production");
  // No key is committed: the keys are set on the Worker itself (docs/billing-setup.md).
  assert.deepEqual(Object.keys(config.vars), ["BILLING_ENVIRONMENT"]);
  assert.equal(/pdl_|rcb_|strp_/.test(source), false);
});
