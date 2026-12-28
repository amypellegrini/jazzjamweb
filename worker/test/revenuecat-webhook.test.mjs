import { test } from "node:test";
import assert from "node:assert/strict";
import { handleRequest } from "../index.mjs";
import { handleRevenueCatWebhook } from "../revenuecat-webhook.mjs";
import { ORIGIN } from "./helpers.mjs";

const SECRET = "Bearer a-long-random-shared-secret";
const USER_ID = "4f8b1c1e-7c1d-4f0e-9d0a-2f5a0c3b9e11";

// What RevenueCat posts (https://www.revenuecat.com/docs/integrations/webhooks/event-types-and-fields).
function event(type, fields = {}) {
  return {
    api_version: "1.0",
    event: {
      id: `evt-${type}`,
      type,
      app_user_id: USER_ID,
      original_app_user_id: USER_ID,
      aliases: [USER_ID],
      environment: "SANDBOX",
      store: "PADDLE",
      product_id: "connection_test_monthly",
      entitlement_ids: ["connection_test"],
      event_timestamp_ms: 1797422400000,
      ...fields,
    },
  };
}

function setup({ secret = SECRET } = {}) {
  const received = [];
  const logs = [];
  const env = { ASSETS: { fetch: async () => new Response("static page") } };
  if (secret !== null) env.REVENUECAT_WEBHOOK_SECRET = secret;

  async function post(body, { authorization = SECRET, method = "POST", onBillingEvent } = {}) {
    const headers = { "content-type": "application/json" };
    if (authorization !== null) headers.authorization = authorization;
    const request = new Request(`${ORIGIN}/webhooks/revenuecat`, {
      method,
      headers,
      body: method === "POST" ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined,
    });
    const original = { log: console.log, warn: console.warn, error: console.error };
    for (const level of Object.keys(original)) console[level] = (line) => logs.push({ level, line: String(line) });
    try {
      return await handleRequest(request, env, {
        onBillingEvent:
          onBillingEvent ??
          (async (billingEvent) => {
            received.push(billingEvent);
          }),
      });
    } finally {
      Object.assign(console, original);
    }
  }

  return { env, post, received, logs };
}

test("a purchase, a renewal and a refund from RevenueCat are each verified, acknowledged and handed on", async () => {
  const { post, received } = setup();
  const events = [
    event("INITIAL_PURCHASE"),
    event("RENEWAL"),
    event("CANCELLATION", { cancel_reason: "CUSTOMER_SUPPORT" }),
  ];
  for (const body of events) {
    const response = await post(body);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { received: true });
  }
  assert.deepEqual(
    received.map(({ type, appUserId, cancelReason }) => ({ type, appUserId, cancelReason })),
    [
      { type: "INITIAL_PURCHASE", appUserId: USER_ID, cancelReason: null },
      { type: "RENEWAL", appUserId: USER_ID, cancelReason: null },
      { type: "CANCELLATION", appUserId: USER_ID, cancelReason: "CUSTOMER_SUPPORT" },
    ],
  );
});

test("the event handed on carries what the entitlement sync will need", async () => {
  const { post, received } = setup();
  const body = event("INITIAL_PURCHASE");
  await post(body);
  assert.deepEqual(received, [
    {
      id: "evt-INITIAL_PURCHASE",
      type: "INITIAL_PURCHASE",
      appUserId: USER_ID,
      originalAppUserId: USER_ID,
      aliases: [USER_ID],
      environment: "SANDBOX",
      productId: "connection_test_monthly",
      entitlementIds: ["connection_test"],
      cancelReason: null,
      anonymous: false,
      raw: body.event,
    },
  ]);
});

test("a request without the shared secret is rejected and nothing is handed on", async () => {
  const { post, received } = setup();
  for (const authorization of [null, "", "Bearer wrong", SECRET.slice(0, -1), `${SECRET}x`, SECRET.toUpperCase()]) {
    const response = await post(event("INITIAL_PURCHASE"), { authorization });
    assert.equal(response.status, 401, `authorization: ${authorization}`);
  }
  assert.deepEqual(received, []);
});

test("every request is rejected while the Worker has no shared secret to check against", async () => {
  for (const secret of [null, ""]) {
    const { post, received, logs } = setup({ secret });
    for (const authorization of [null, "", SECRET]) {
      const response = await post(event("INITIAL_PURCHASE"), { authorization });
      assert.equal(response.status, 503);
    }
    assert.deepEqual(received, []);
    assert.ok(logs.some(({ level, line }) => level === "error" && line.includes("REVENUECAT_WEBHOOK_SECRET")));
  }
});

test("the secret is never echoed back or logged", async () => {
  const { post, logs } = setup();
  const rejected = await post(event("INITIAL_PURCHASE"), { authorization: "Bearer wrong" });
  const accepted = await post(event("INITIAL_PURCHASE"));
  const said = [await rejected.text(), await accepted.text(), ...logs.map(({ line }) => line)].join("\n");
  assert.equal(said.includes(SECRET), false);
  assert.equal(said.includes("Bearer wrong"), false);
});

test("only POST is accepted", async () => {
  const { post, received } = setup();
  const response = await post(null, { method: "GET" });
  assert.equal(response.status, 405);
  assert.equal(response.headers.get("allow"), "POST");
  assert.deepEqual(received, []);
});

test("a verified request that is not a RevenueCat event is refused", async () => {
  const { post, received } = setup();
  for (const body of ["not json", "null", "[]", {}, { event: null }, { event: {} }, { event: { type: 7 } }]) {
    const response = await post(body);
    assert.equal(response.status, 400, `body: ${JSON.stringify(body)}`);
  }
  assert.deepEqual(received, []);
});

test("an event type this Worker has never heard of is still acknowledged", async () => {
  const { post, received } = setup();
  const response = await post(event("SOMETHING_REVENUECAT_ADDS_LATER"));
  assert.equal(response.status, 200);
  assert.equal(received[0].type, "SOMETHING_REVENUECAT_ADDS_LATER");
});

test("an event with no app user id, like a transfer, is acknowledged", async () => {
  const { post, received } = setup();
  const body = event("TRANSFER", { transferred_from: ["a"], transferred_to: ["b"] });
  delete body.event.app_user_id;
  delete body.event.original_app_user_id;
  delete body.event.aliases;
  const response = await post(body);
  assert.equal(response.status, 200);
  assert.equal(received[0].appUserId, null);
  assert.deepEqual(received[0].aliases, []);
});

test("a purchase under an anonymous RevenueCat id is flagged: it has no student behind it", async () => {
  const { post, received } = setup();
  await post(event("INITIAL_PURCHASE", { app_user_id: "$RCAnonymousID:8a1b2c3d4e5f" }));
  assert.equal(received[0].anonymous, true);
});

test("a failure handling the event is a 500, so RevenueCat sends it again", async () => {
  const { post, logs } = setup();
  const response = await post(event("RENEWAL"), {
    onBillingEvent: async () => {
      throw new Error("could not store it");
    },
  });
  assert.equal(response.status, 500);
  assert.ok(logs.some(({ level, line }) => level === "error" && line.includes("evt-RENEWAL")));
});

test("with nothing wired in to handle it, the event's type and app user id are logged", async () => {
  const { env } = setup();
  const lines = [];
  const original = console.log;
  console.log = (line) => lines.push(String(line));
  try {
    for (const body of [
      event("INITIAL_PURCHASE"),
      event("RENEWAL"),
      event("CANCELLATION", { cancel_reason: "CUSTOMER_SUPPORT" }),
    ]) {
      const request = new Request(`${ORIGIN}/webhooks/revenuecat`, {
        method: "POST",
        headers: { authorization: SECRET, "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      assert.equal((await handleRevenueCatWebhook(request, env)).status, 200);
    }
  } finally {
    console.log = original;
  }
  assert.deepEqual(
    lines.map((line) => JSON.parse(line)),
    [
      {
        message: "revenuecat_webhook",
        type: "INITIAL_PURCHASE",
        appUserId: USER_ID,
        environment: "SANDBOX",
        id: "evt-INITIAL_PURCHASE",
        productId: "connection_test_monthly",
        cancelReason: null,
        anonymous: false,
      },
      {
        message: "revenuecat_webhook",
        type: "RENEWAL",
        appUserId: USER_ID,
        environment: "SANDBOX",
        id: "evt-RENEWAL",
        productId: "connection_test_monthly",
        cancelReason: null,
        anonymous: false,
      },
      {
        message: "revenuecat_webhook",
        type: "CANCELLATION",
        appUserId: USER_ID,
        environment: "SANDBOX",
        id: "evt-CANCELLATION",
        productId: "connection_test_monthly",
        cancelReason: "CUSTOMER_SUPPORT",
        anonymous: false,
      },
    ],
  );
});

test("other paths under /webhooks/ are not found, and never fall through to the static site", async () => {
  const { env } = setup();
  const response = await handleRequest(new Request(`${ORIGIN}/webhooks/other`, { method: "POST" }), env);
  assert.equal(response.status, 404);
});
