// What a student has paid for, on their account (amypellegrini/jazzjamweb#89,
// docs/billing-setup.md). RevenueCat is the record of purchases; public.entitlements in
// Supabase holds a copy of what it says about each account, so a page can be checked without
// asking RevenueCat.
//
// The copy is only ever made one way: ask RevenueCat what the customer holds now, and store
// exactly that. It happens on every webhook event about them and on every sign-in. An event says
// whom to ask about, never what they own, so one delivered twice, late or out of order can only
// lead to the same, current answer.
import { billingEnvironment, revenueCatKey } from "./billing.mjs";
import { logBillingEvent } from "./revenuecat-webhook.mjs";
import { createSupabaseAdmin, createSupabaseData } from "./supabase.mjs";

const REVENUECAT = "https://api.revenuecat.com/v1/subscribers/";

// RevenueCat hangs up on a webhook after 60 seconds, and a student should not wait on a sign-in.
const WEBHOOK_TIMEOUT = 20_000;
const SIGN_IN_TIMEOUT = 3_000;

// A student's app user id is their Supabase user id. Everyone else in the RevenueCat project,
// the mobile app's customers above all, has another kind of id and no account here.
const SUPABASE_USER_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const time = (value) => (value ? Date.parse(value) : null);

// What a RevenueCat customer holds in one environment, as rows of public.entitlements.
// The entitlement itself does not say whether it was bought in the sandbox; its purchase does.
function heldEntitlements(subscriber, environment, now) {
  const held = [];
  for (const [id, entitlement] of Object.entries(subscriber.entitlements)) {
    const product = entitlement.product_identifier;
    const expires = time(entitlement.expires_date);
    // While a failed renewal payment is retried, access runs to the end of the grace period.
    const ends = expires === null ? null : Math.max(expires, time(entitlement.grace_period_expires_date) ?? expires);
    if (ends !== null && !(ends > now)) continue;

    const purchase = subscriber.subscriptions?.[product] ?? subscriber.non_subscriptions?.[product]?.at(-1);
    if (typeof purchase?.is_sandbox !== "boolean") {
      console.error(JSON.stringify({ message: "entitlement_without_purchase", entitlement: id, product }));
      continue;
    }
    if (purchase.is_sandbox !== (environment === "sandbox")) continue;
    // A refund counts until the product is paid for again.
    if (purchase.refunded_at && !(time(purchase.refunded_at) < time(purchase.purchase_date))) continue;
    held.push({ entitlement_id: id, product_id: product, expires_at: ends === null ? null : new Date(ends).toISOString() });
  }
  return held;
}

async function askRevenueCat(userId, { key, fetch }) {
  const response = await fetch(REVENUECAT + encodeURIComponent(userId), {
    headers: { authorization: `Bearer ${key}`, accept: "application/json" },
  });
  if (!response.ok) throw new Error(`RevenueCat answered ${response.status}`);
  const { request_date_ms: now, subscriber } = await response.json();
  // Anything else must not be mistaken for a customer who holds nothing.
  if (!Number.isFinite(now) || !subscriber?.entitlements) throw new Error("RevenueCat's answer was not a customer");
  return { now, subscriber };
}

// Makes the account's stored entitlements for one environment what RevenueCat says they are.
// Throws when it could not, leaving what is stored as it was.
async function syncEntitlements(userId, env, { fetch, environment, timeout }) {
  const { key, error } = revenueCatKey(env);
  if (error) throw new Error(`the RevenueCat key is ${error}`);
  if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) throw new Error("SUPABASE_URL or SUPABASE_SECRET_KEY is not set");
  const signal = AbortSignal.timeout(timeout);
  const timed = (input, init) => fetch(input, { ...init, signal });

  const { now, subscriber } = await askRevenueCat(userId, { key, fetch: timed });
  const held = heldEntitlements(subscriber, environment, now);
  const admin = createSupabaseAdmin({ url: env.SUPABASE_URL, secretKey: env.SUPABASE_SECRET_KEY, fetch: timed });
  const result = await admin.syncEntitlements({ userId, environment, asOf: new Date(now).toISOString(), held });
  if (!result.ok) throw new Error(`Supabase answered ${result.status} to the entitlement sync`);
  return { outcome: result.data, held: held.map((row) => row.entitlement_id) };
}

// Every student an event is about. Usually app_user_id is the one; a transfer names both sides
// instead, and a customer first seen in the app can carry the student's id as an alias.
function studentsIn({ type, appUserId, originalAppUserId, aliases, raw }) {
  if (type === "TEST") return [];
  const ids = [appUserId, originalAppUserId, ...aliases, raw.transferred_from, raw.transferred_to].flat();
  return [...new Set(ids.filter((id) => typeof id === "string" && SUPABASE_USER_ID.test(id)))];
}

// What happens to a verified RevenueCat event. Throws when an account could not be synced, so
// that RevenueCat sends the event again. Sandbox events arrive here too: they update only the
// sandbox rows, which the live site never reads.
export async function syncBillingEvent(event, env, { fetch }) {
  await logBillingEvent(event);
  const environment = event.environment === "SANDBOX" ? "sandbox" : "production";
  const syncs = studentsIn(event).map(async (appUserId) => {
    const result = await syncEntitlements(appUserId, env, { fetch, environment, timeout: WEBHOOK_TIMEOUT });
    console.log(JSON.stringify({ message: "entitlements_synced", appUserId, environment, ...result }));
  });
  const failed = (await Promise.allSettled(syncs)).find(({ status }) => status === "rejected");
  if (failed) throw failed.reason;
}

// Catches up with RevenueCat as a student signs in, in case a webhook never arrived. Signing in
// never fails or waits long for it: what was stored before still stands.
export async function syncOnSignIn(user, env, { fetch }) {
  if (!user?.id || revenueCatKey(env).error === "unavailable") return;
  try {
    await syncEntitlements(user.id, env, { fetch, environment: billingEnvironment(env), timeout: SIGN_IN_TIMEOUT });
  } catch (error) {
    console.error(JSON.stringify({ message: "entitlements_sign_in_sync_failed", error: String(error) }));
  }
}

// Does the signed-in account hold this entitlement ("block_chords", "all_access")? access is the
// access token currentUser() (worker/auth.mjs) found behind the request, or null when nobody is
// signed in. The answer is about that entitlement alone: a page the course and the subscription
// both open must ask about each.
//
// unavailable is true when Supabase could not be asked, so nobody knows; held is then false.
export async function holdsEntitlement({ env, fetch, access }, entitlementId) {
  if (!access) return { held: false, unavailable: false };
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) return { held: false, unavailable: true };
  const data = createSupabaseData({ url: env.SUPABASE_URL, anonKey: env.SUPABASE_ANON_KEY, fetch });
  const result = await data.findEntitlement(access, { entitlementId, environment: billingEnvironment(env) });
  if (!result.ok || !Array.isArray(result.data)) return { held: false, unavailable: true };
  const held = result.data.some((row) => row.expires_at === null || Date.parse(row.expires_at) > Date.now());
  return { held, unavailable: false };
}
