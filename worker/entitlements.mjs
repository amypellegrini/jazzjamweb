// What a student has paid for, on their account (amypellegrini/jazzjamweb#89,
// docs/billing-setup.md). RevenueCat is the record of purchases; public.entitlements in
// Supabase holds a copy of what it says about each account, so a page can be checked without
// asking RevenueCat.
//
// The copy is only ever made one way: ask RevenueCat what the customer holds now, and store
// exactly that. It happens on every webhook event about them, on every sign-in, and when a check
// finds that the period paid for has ended. An event says whom to ask about, never what they own,
// so one delivered twice, late or out of order can only lead to the same, current answer.
import { billingEnvironment, revenueCatKey } from "./billing.mjs";
import { logBillingEvent } from "./revenuecat-webhook.mjs";
import { createSupabaseAdmin, createSupabaseData } from "./supabase.mjs";

const REVENUECAT = "https://api.revenuecat.com/v1/subscribers/";

// RevenueCat hangs up on a webhook after 60 seconds, and a student should not wait.
const WEBHOOK_TIMEOUT = 20_000;
const STUDENT_TIMEOUT = 3_000;

// A renewal is charged when the period ends, so for a moment RevenueCat still shows a paying
// subscriber the old end date. Access runs on this long past it, unless RevenueCat already says no
// renewal is coming.
const RENEWAL_WAIT = 60 * 60 * 1000;

// A student's app user id is their Supabase user id. Everyone else in the RevenueCat project,
// the mobile app's customers above all, has another kind of id and no account here. Lower case
// only, as Supabase writes it: to RevenueCat the same id in capitals is a different customer, but
// Postgres would store that customer's answer on the student.
const SUPABASE_USER_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

// The products behind each entitlement, live and sandbox (docs/billing-setup.md). RevenueCat names
// only one purchase per entitlement, whichever ends last, so a sandbox purchase can stand in front
// of the live one that also grants it, or the reverse. This is how the other one is found. A
// product missing here still counts when it is the one RevenueCat names.
const PRODUCTS = {
  block_chords: ["pri_01mapjdfbhmw8htjkpx5pptttq", "pri_01mapge5vd8pvm93nz55mc3pbf"],
  all_access: ["pri_01mapjmmrdc7cfbqxadj07pb45", "pri_01mapfst0t5kbhgs83gshc9dhr"],
};

// Where the mobile app's purchases are paid for. They stay in the app stores, and the account page
// does not show them (#90).
const APP_STORES = new Set(["app_store", "mac_app_store", "play_store", "amazon"]);
const inTheApp = (store) => APP_STORES.has(String(store).toLowerCase());

const time = (value) => (value ? Date.parse(value) : null);

// When what RevenueCat dates this way ends; Infinity when it never does. While a failed renewal
// payment is retried, access runs to the end of the grace period.
function endOf({ expires_date, grace_period_expires_date }) {
  const expires = time(expires_date) ?? Infinity;
  return Math.max(expires, time(grace_period_expires_date) ?? expires);
}

// Every purchase of a product, with when the access it gives ends. A one-time purchase has no end
// of its own: it lasts as long as the entitlement does.
function purchasesOf(product, subscriber, entitlement, now) {
  const purchases = (subscriber.non_subscriptions?.[product] ?? []).map((purchase) => ({
    ...purchase,
    product,
    ends: endOf(entitlement),
  }));
  const subscription = subscriber.subscriptions?.[product];
  if (subscription) {
    const ends = endOf(subscription);
    const renewing = !subscription.unsubscribe_detected_at && !subscription.billing_issues_detected_at;
    purchases.push({ ...subscription, product, ends: ends <= now && renewing ? ends + RENEWAL_WAIT : ends });
  }
  return purchases;
}

// A refund counts until the product is paid for again.
const refunded = ({ refunded_at, purchase_date }) => refunded_at && !(time(refunded_at) < time(purchase_date));

// Every purchase that can grant an entitlement, live and sandbox alike.
function purchasesFor(id, subscriber, now) {
  const entitlement = subscriber.entitlements[id];
  return [...new Set([entitlement?.product_identifier, ...(PRODUCTS[id] ?? [])])]
    .flatMap((product) => purchasesOf(product, subscriber, entitlement ?? {}, now))
    .filter(({ is_sandbox }) => typeof is_sandbox === "boolean");
}

const madeIn = (environment) => (purchase) => purchase.is_sandbox === (environment === "sandbox");

// The purchase that keeps access open longest, of those that still do.
const lastHeld = (purchases, now) =>
  purchases
    .filter((purchase) => purchase.ends > now && !refunded(purchase))
    .sort((a, b) => (a.ends < b.ends ? 1 : -1))[0];

const isoOrNull = (ends) => (ends === Infinity ? null : new Date(ends).toISOString());

// What a RevenueCat customer holds in one environment, as rows of public.entitlements. Only that
// environment's own purchases count, and only for an entitlement RevenueCat lists.
function heldEntitlements(subscriber, environment, now) {
  const held = [];
  for (const [id, entitlement] of Object.entries(subscriber.entitlements)) {
    const named = entitlement.product_identifier;
    const purchases = purchasesFor(id, subscriber, now);
    if (endOf(entitlement) > now && !purchases.some(({ product }) => product === named)) {
      console.error(JSON.stringify({ message: "entitlement_without_purchase", entitlement: id, product: named }));
    }
    const last = lastHeld(purchases.filter(madeIn(environment)), now);
    if (last) held.push({ entitlement_id: id, product_id: last.product, expires_at: isoOrNull(last.ends) });
  }
  return held;
}

// How the account page describes a purchase that is held. The renewal date is the end of the period
// paid for, without the time allowed for the renewal to arrive; a cancelled one's is when access
// stops. After a failed payment there is none to give: access stops when Paddle gives up, and
// RevenueCat's grace period end is not that date for Paddle
// (https://www.revenuecat.com/docs/subscription-guidance/how-grace-periods-work#paddle). RevenueCat
// counts a failed payment as a cancellation, so that is asked about first.
function statusOf({ ends, expires_date, unsubscribe_detected_at, billing_issues_detected_at }) {
  if (ends === Infinity) return { status: "active", ends_at: null };
  if (billing_issues_detected_at) return { status: "payment_failed", ends_at: null };
  if (unsubscribe_detected_at) return { status: "cancelled", ends_at: isoOrNull(ends) };
  return { status: "active", ends_at: isoOrNull(time(expires_date)) };
}

// How it describes one that was refunded. Refunding a subscription does not cancel it, so unless it
// was cancelled as well the student can still be charged. A failed payment counts as a cancellation
// to RevenueCat, but Paddle goes on trying it. The date is only known while the period runs.
function refundedStatusOf({ ends, expires_date, unsubscribe_detected_at, billing_issues_detected_at }, now) {
  const cancelled = unsubscribe_detected_at && !billing_issues_detected_at;
  if (!expires_date || cancelled) return { status: "refunded", ends_at: null };
  const renews = ends > now && !billing_issues_detected_at;
  return { status: "refunded_not_cancelled", ends_at: renews ? isoOrNull(time(expires_date)) : null };
}

// What the account page shows (#90), as rows of public.account_purchases: the plans sold on
// jazzjam.app, one row each: held, refunded, or ended with its last payment failed. refundedIds are
// the entitlements an event says were refunded, since RevenueCat's answer leaves a refunded one-time
// purchase out altogether.
function shownPurchases(subscriber, environment, now, refundedIds) {
  const shown = [];
  for (const id of Object.keys(PRODUCTS)) {
    const purchases = purchasesFor(id, subscriber, now).filter(madeIn(environment)).filter(({ store }) => !inTheApp(store));
    const last = subscriber.entitlements[id] && lastHeld(purchases, now);
    const refund = purchases.find(refunded);
    if (last) shown.push({ entitlement_id: id, ...statusOf(last) });
    else if (refund) shown.push({ entitlement_id: id, ...refundedStatusOf(refund, now) });
    else if (refundedIds.includes(id)) shown.push({ entitlement_id: id, status: "refunded", ends_at: null });
    // The period is over, but RevenueCat's answer does not say whether Paddle has given up yet.
    else if (purchases.some((purchase) => purchase.expires_date && purchase.billing_issues_detected_at)) {
      shown.push({ entitlement_id: id, status: "unpaid", ends_at: null });
    }
  }
  return shown;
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

// Makes the account's stored entitlements and purchases for one environment what RevenueCat says
// they are. Throws when it could not, leaving what is stored as it was.
async function syncEntitlements(userId, env, { fetch, environment, timeout, refundedIds = [] }) {
  const { key, error } = revenueCatKey(env);
  if (error) throw new Error(`the RevenueCat key is ${error}`);
  if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) throw new Error("SUPABASE_URL or SUPABASE_SECRET_KEY is not set");
  const signal = AbortSignal.timeout(timeout);
  const timed = (input, init) => fetch(input, { ...init, signal });

  const { now, subscriber } = await askRevenueCat(userId, { key, fetch: timed });
  const held = heldEntitlements(subscriber, environment, now);
  const admin = createSupabaseAdmin({ url: env.SUPABASE_URL, secretKey: env.SUPABASE_SECRET_KEY, fetch: timed });
  const purchases = shownPurchases(subscriber, environment, now, refundedIds);
  const result = await admin.syncPurchases({ userId, environment, asOf: new Date(now).toISOString(), held, purchases });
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

// The entitlements a refund event is about. Real refunds of both plans arrive as this event
// (docs/billing-setup.md). It is only believed about something RevenueCat says is not held.
function refundedIn({ type, cancelReason, productId, entitlementIds, raw }) {
  if (type !== "CANCELLATION" || cancelReason !== "CUSTOMER_SUPPORT" || inTheApp(raw.store)) return [];
  return Object.keys(PRODUCTS).filter((id) => entitlementIds.includes(id) || PRODUCTS[id].includes(productId));
}

// What happens to a verified RevenueCat event. Throws when an account could not be synced, so
// that RevenueCat sends the event again. Sandbox events arrive here too: they update only the
// sandbox rows, which the live site never reads.
export async function syncBillingEvent(event, env, { fetch }) {
  await logBillingEvent(event);
  const environment = event.environment === "SANDBOX" ? "sandbox" : "production";
  const refundedIds = refundedIn(event);
  const syncs = studentsIn(event).map(async (appUserId) => {
    const result = await syncEntitlements(appUserId, env, { fetch, environment, timeout: WEBHOOK_TIMEOUT, refundedIds });
    console.log(JSON.stringify({ message: "entitlements_synced", appUserId, environment, ...result }));
    // Nothing but this event says a one-time purchase was refunded, so have it sent again.
    if (result.outcome === "stale" && refundedIds.length) throw new Error("a newer answer was stored before the refund");
  });
  const failed = (await Promise.allSettled(syncs)).find(({ status }) => status === "rejected");
  if (failed) throw failed.reason;
}

// Catches up with RevenueCat as a student signs in, in case a webhook never arrived. Signing in
// never fails or waits long for it: what was stored before still stands.
export async function syncOnSignIn(user, env, { fetch }) {
  if (!user?.id || revenueCatKey(env).error === "unavailable") return;
  try {
    await syncEntitlements(user.id, env, { fetch, environment: billingEnvironment(env), timeout: STUDENT_TIMEOUT });
  } catch (error) {
    console.error(JSON.stringify({ message: "entitlements_sign_in_sync_failed", error: String(error) }));
  }
}

// Does the signed-in account hold this entitlement ("block_chords", "all_access")? access is the
// access token currentUser() (worker/auth.mjs) found behind the request, or null when nobody is
// signed in. The answer is about that entitlement alone: a page the course and the subscription
// both open must ask about each.
//
// Almost always this only reads the account's row. When the row's end date has passed, the
// subscription has either ended or renewed without the event being here yet, so RevenueCat is asked
// again first. That moves the row or removes it, so the next check is a plain read once more.
//
// unavailable is true when Supabase, or RevenueCat where it had to be, could not be asked, so
// nobody knows; held is then false.
export async function holdsEntitlement({ env, fetch, access }, entitlementId) {
  if (!access) return { held: false, unavailable: false };
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) return { held: false, unavailable: true };
  const environment = billingEnvironment(env);
  const data = createSupabaseData({ url: env.SUPABASE_URL, anonKey: env.SUPABASE_ANON_KEY, fetch });
  const read = async () => {
    const { ok, data: rows } = await data.findEntitlement(access, { entitlementId, environment });
    if (!ok || !Array.isArray(rows)) return { held: false, unavailable: true };
    const held = rows.some((row) => row.expires_at === null || Date.parse(row.expires_at) > Date.now());
    return { held, unavailable: false, endedFor: held ? undefined : rows[0]?.user_id };
  };

  const { endedFor, ...stored } = await read();
  if (!endedFor) return stored;
  try {
    const { outcome, held } = await syncEntitlements(endedFor, env, { fetch, environment, timeout: STUDENT_TIMEOUT });
    if (outcome === "synced") return { held: held.includes(entitlementId), unavailable: false };
  } catch (error) {
    console.error(JSON.stringify({ message: "entitlements_check_sync_failed", error: String(error) }));
    return { held: false, unavailable: true };
  }
  // A newer answer than this one was stored in the meantime.
  const { held, unavailable } = await read();
  return { held, unavailable };
}

// What the signed-in student bought on jazzjam.app, for the account page (#90): { purchases }, each
// with the entitlement it grants, its status and the date that goes with it, or { unavailable: true }
// when nobody knows.
//
// RevenueCat is asked first, so a purchase or a cancellation shows even if its event never came. When
// it cannot be asked, what is stored is shown, unless that could be wrong: nothing stored may be a
// purchase not heard of yet, and a date gone by says a subscription has since renewed or ended.
export async function accountPurchases({ env, fetch, user, access }) {
  const environment = billingEnvironment(env);
  let current = true;
  try {
    await syncEntitlements(user.id, env, { fetch, environment, timeout: STUDENT_TIMEOUT });
  } catch (error) {
    console.error(JSON.stringify({ message: "account_purchases_sync_failed", error: String(error) }));
    current = false;
  }
  const data = createSupabaseData({ url: env.SUPABASE_URL, anonKey: env.SUPABASE_ANON_KEY, fetch });
  const { ok, data: rows } = await data.listAccountPurchases(access, { environment });
  if (!ok || !Array.isArray(rows)) return { unavailable: true };
  const outdated = ({ ends_at }) => ends_at !== null && Date.parse(ends_at) <= Date.now();
  if (!current && (!rows.length || rows.some(outdated))) return { unavailable: true };
  const plans = Object.keys(PRODUCTS);
  return {
    purchases: rows
      .map(({ entitlement_id, status, ends_at }) => ({ entitlement: entitlement_id, status, endsAt: ends_at }))
      .sort((a, b) => plans.indexOf(a.entitlement) - plans.indexOf(b.entitlement)),
  };
}
