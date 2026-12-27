// POST /webhooks/revenuecat: where RevenueCat tells jazzjam.app about purchases,
// renewals, refunds and the rest (docs/billing-setup.md). RevenueCat proves it is
// the sender with a shared secret in the Authorization header, set in its dashboard
// and held here as the REVENUECAT_WEBHOOK_SECRET Worker secret. Anything without it
// is turned away before its body is read.
//
// A verified event is handed to onEvent, which in the Worker brings the student's
// entitlements up to date (syncBillingEvent in worker/entitlements.mjs); on its own this
// file only logs it. Three things onEvent must know:
//   - RevenueCat sends an event again when it gets anything but a 200, and may send
//     one twice anyway, so handling an event again must change nothing.
//   - event.environment is "SANDBOX" for test purchases, which reach this same
//     endpoint: a sandbox event must never unlock anything on the live site.
//   - event.anonymous marks a purchase with no student behind it.
const encoder = new TextEncoder();

// Compares two strings without the time taken giving away how much of a guess was
// right: both are hashed first, so the comparison always runs over 32 bytes and
// nothing about the secret's length or contents decides when it stops.
async function sameSecret(given, expected) {
  const [a, b] = await Promise.all(
    [given, expected].map(async (value) => new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)))),
  );
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a[i] ^ b[i];
  return difference === 0;
}

function json(body, status, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...headers },
  });
}

const text = (value) => (typeof value === "string" && value ? value : null);
const texts = (value) => (Array.isArray(value) ? value.filter((item) => typeof item === "string") : []);

// The fields of a RevenueCat event the site acts on, under the site's own names;
// raw keeps the event as it was sent. Fields RevenueCat adds later land in raw.
function billingEvent(raw) {
  const appUserId = text(raw.app_user_id);
  return {
    id: text(raw.id),
    type: raw.type,
    appUserId,
    originalAppUserId: text(raw.original_app_user_id),
    aliases: texts(raw.aliases),
    environment: text(raw.environment),
    productId: text(raw.product_id),
    entitlementIds: texts(raw.entitlement_ids),
    cancelReason: text(raw.cancel_reason),
    // The id RevenueCat makes up when the SDK is configured without one. The site
    // only ever configures it with a signed-in student's id, so one of these means
    // a payment nobody on jazzjam.app owns.
    anonymous: Boolean(appUserId?.startsWith("$RCAnonymousID:")),
    raw,
  };
}

export async function logBillingEvent({ id, type, appUserId, environment, productId, cancelReason, anonymous }) {
  const line = JSON.stringify({
    message: "revenuecat_webhook",
    type,
    appUserId,
    environment,
    id,
    productId,
    cancelReason,
    anonymous,
  });
  if (anonymous) console.warn(line);
  else console.log(line);
}

export async function handleRevenueCatWebhook(request, env, { onEvent = logBillingEvent } = {}) {
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405, { allow: "POST" });

  const secret = env.REVENUECAT_WEBHOOK_SECRET;
  if (!secret) {
    console.error("revenuecat_webhook: REVENUECAT_WEBHOOK_SECRET is not set, so no event can be verified");
    return json({ error: "unavailable" }, 503);
  }
  if (!(await sameSecret(request.headers.get("authorization") ?? "", secret))) {
    return json({ error: "unauthorized" }, 401);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "invalid_event" }, 400);
  }
  const raw = body?.event;
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || !text(raw.type)) {
    return json({ error: "invalid_event" }, 400);
  }

  const event = billingEvent(raw);
  try {
    await onEvent(event, env);
  } catch (error) {
    console.error(
      JSON.stringify({ message: "revenuecat_webhook_failed", type: event.type, id: event.id, error: String(error) }),
    );
    return json({ error: "failed" }, 500);
  }
  return json({ received: true }, 200);
}
