// QA driver for amypellegrini/jazzjamweb#89: runs the posted plan's scenarios over HTTP against
// harness/server.mjs (Worker on 8081, stand-ins on 8082) and writes results.json + results.md.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import path from "node:path";

const OUT = process.argv[2];
const WORKER = "http://127.0.0.1:8081";
const SERVICES = "http://127.0.0.1:8082";
const SECRET = "qa-webhook-secret-local-only";
const ANON_KEY = "fake-anon-key";

const COURSE_LIVE = "pri_01mapjdfbhmw8htjkpx5pptttq";
const COURSE_SANDBOX = "pri_01mapge5vd8pvm93nz55mc3pbf";
const SUB_LIVE = "pri_01mapjmmrdc7cfbqxadj07pb45";
const SUB_SANDBOX = "pri_01mapfst0t5kbhgs83gshc9dhr";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const iso = (ms) => new Date(ms).toISOString();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => Date.now();

// ------------------------------------------------------------------ controls
async function ctl(pathname, body) {
  const response = await fetch(SERVICES + pathname, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return response.json();
}
const mode = (settings) => ctl("/__control/mode", settings);
const normal = () => mode({ rcMode: "ok", restMode: "ok", rcClockOffset: 0 });
const resetCalls = () => ctl("/__control/reset-calls", {});
const rcCalls = async () => (await ctl("/__control/calls")).rc;
const logs = () => ctl("/__control/logs");
async function rowsOf(userId, environment) {
  const { entitlements } = await ctl("/__control/db");
  return entitlements
    .filter((row) => row.user_id === userId && (!environment || row.environment === environment))
    .map(({ environment: env, entitlement_id, product_id, expires_at }) => ({ env, entitlement_id, product_id, expires_at }));
}
const names = async (userId, environment) => (await rowsOf(userId, environment)).map((r) => r.entitlement_id).sort();

// ------------------------------------------------------------------ RevenueCat customer shapes
// Built from RevenueCat's Customer Info model (docs/api-v1/customer-info-model), not from the repo's fake.
function sub(product, { ends, sandbox = false, purchased = now() - DAY, unsub = null, billing = null, grace = null, refunded = null }) {
  return {
    product,
    body: {
      auto_resume_date: null,
      billing_issues_detected_at: billing === null ? null : iso(billing),
      expires_date: iso(ends),
      grace_period_expires_date: grace === null ? null : iso(grace),
      is_sandbox: sandbox,
      original_purchase_date: iso(purchased),
      ownership_type: "PURCHASED",
      period_type: "normal",
      purchase_date: iso(purchased),
      refunded_at: refunded === null ? null : iso(refunded),
      store: "paddle",
      store_transaction_id: `txn_${product.slice(-6)}`,
      unsubscribe_detected_at: unsub === null ? null : iso(unsub),
    },
  };
}
function course(product, { sandbox = false, purchased = now() - DAY } = {}) {
  return { product, body: { id: `otp_${product.slice(-6)}`, is_sandbox: sandbox, purchase_date: iso(purchased), store: "paddle", store_transaction_id: `txn_${product.slice(-6)}` } };
}
// RevenueCat names one purchase per entitlement: the one whose access ends last. `named` overrides.
function subscriber({ subs = [], courses = [], named = {}, listEnded = true } = {}) {
  const out = { entitlements: {}, subscriptions: {}, non_subscriptions: {}, first_seen: iso(now() - 30 * DAY), original_app_user_id: "set-by-caller" };
  for (const s of subs) out.subscriptions[s.product] = s.body;
  for (const c of courses) out.non_subscriptions[c.product] = [c.body];
  if (subs.length) {
    const end = (s) => Math.max(Date.parse(s.body.expires_date), s.body.grace_period_expires_date ? Date.parse(s.body.grace_period_expires_date) : 0);
    const last = named.all_access ? subs.find((s) => s.product === named.all_access) : [...subs].sort((a, b) => end(b) - end(a))[0];
    if (listEnded || end(last) > now()) {
      out.entitlements.all_access = {
        expires_date: last.body.expires_date,
        grace_period_expires_date: last.body.grace_period_expires_date,
        product_identifier: last.product,
        purchase_date: last.body.purchase_date,
      };
    }
  }
  if (courses.length) {
    const last = named.block_chords ? courses.find((c) => c.product === named.block_chords) : courses.at(-1);
    out.entitlements.block_chords = { expires_date: null, grace_period_expires_date: null, product_identifier: last.product, purchase_date: last.body.purchase_date };
  }
  return out;
}
const setCustomer = (id, s) => ctl("/__control/customer", { id, subscriber: s });

// ------------------------------------------------------------------ a browser
class Browser {
  jar = new Map();
  cookie() {
    return [...this.jar].map(([k, v]) => `${k}=${v}`).join("; ");
  }
  store(response) {
    for (const line of response.headers.getSetCookie()) {
      const [pair, ...attrs] = line.split(";").map((p) => p.trim());
      const name = pair.slice(0, pair.indexOf("="));
      const value = pair.slice(pair.indexOf("=") + 1);
      const maxAge = attrs.find((a) => a.toLowerCase().startsWith("max-age="));
      if (maxAge && Number(maxAge.split("=")[1]) <= 0) this.jar.delete(name);
      else this.jar.set(name, value);
    }
  }
  async request(pathname, { method = "GET", form, headers = {} } = {}) {
    const init = { method, headers: { cookie: this.cookie(), ...headers }, redirect: "manual" };
    if (form) {
      init.body = new URLSearchParams(form);
      init.headers["content-type"] = "application/x-www-form-urlencoded";
      init.headers.origin = WORKER;
    }
    const response = await fetch(pathname.startsWith("http") ? pathname : WORKER + pathname, init);
    this.store(response);
    return response;
  }
  async signIn(email, password = "correct horse", headers = {}) {
    const started = now();
    const response = await this.request("/auth/sign-in", { method: "POST", form: { email, password }, headers });
    return { status: response.status, location: response.headers.get("location"), ms: now() - started, signedIn: this.jar.has("jj_at") };
  }
  async holds(entitlement, headers = {}) {
    const response = await this.request(`/__qa/holds?entitlement=${entitlement}`, { headers });
    return response.json();
  }
  token() {
    return decodeURIComponent(this.jar.get("jj_at") ?? "");
  }
}

let userCount = 0;
async function student(label) {
  const email = `qa-${label}-${++userCount}@example.com`;
  const { id } = await ctl("/__control/user", { email, password: "correct horse" });
  return { id, email };
}
async function signedIn(label, headers = {}) {
  const who = await student(label);
  const browser = new Browser();
  const result = await browser.signIn(who.email, undefined, headers);
  assert.equal(result.signedIn, true, "harness: the student could not sign in");
  return { ...who, browser };
}

let eventCount = 0;
function event(type, appUserId, extra = {}) {
  return {
    api_version: "1.0",
    event: {
      id: `evt-qa-${++eventCount}`,
      type,
      app_user_id: appUserId,
      original_app_user_id: appUserId,
      aliases: [appUserId],
      environment: "PRODUCTION",
      event_timestamp_ms: now(),
      store: "PADDLE",
      ...extra,
    },
  };
}
async function webhook(body, { authorization = SECRET, headers = {}, raw } = {}) {
  const started = now();
  const init = { method: "POST", headers: { "content-type": "application/json", ...headers }, body: raw ?? JSON.stringify(body) };
  if (authorization !== null) init.headers.authorization = authorization;
  const response = await fetch(`${WORKER}/webhooks/revenuecat`, init);
  return { status: response.status, body: await response.json().catch(() => null), ms: now() - started };
}
const SANDBOX_WORKER = { "x-qa-billing-environment": "sandbox" };
const close = (a, b, tolerance = 1500) => Math.abs(Date.parse(a) - b) <= tolerance;

// ------------------------------------------------------------------ recording
const results = [];
async function scenario(id, ac, category, title, expected, run) {
  await normal();
  await resetCalls();
  const observed = [];
  const note = (text) => observed.push(text);
  let verdict = "pass";
  let failure = null;
  try {
    await run(note);
  } catch (error) {
    verdict = "fail";
    failure = String(error?.message ?? error).split("\n").slice(0, 12).join("\n");
  }
  await normal();
  results.push({ id, ac, category, title, expected, verdict, observed, failure });
  process.stdout.write(`${verdict.toUpperCase().padEnd(5)} ${id} ${title}${failure ? `\n      ${failure.replace(/\n/g, "\n      ")}` : ""}\n`);
}
const show = (value) => JSON.stringify(value);

// ================================================================== AC1
await scenario("1.1", "AC1", "H", "Course purchase event puts block_chords on the account", "200; production block_chords row, live product, no end date; held", async (note) => {
  const s = await signedIn("course");
  assert.deepEqual(await rowsOf(s.id), []);
  await setCustomer(s.id, subscriber({ courses: [course(COURSE_LIVE)] }));
  const r = await webhook(event("NON_RENEWING_PURCHASE", s.id, { product_id: COURSE_LIVE, entitlement_ids: ["block_chords"] }));
  const rows = await rowsOf(s.id);
  const held = await s.browser.holds("block_chords");
  note(`webhook ${r.status} ${show(r.body)}; rows ${show(rows)}; check ${show(held)}`);
  assert.equal(r.status, 200);
  assert.deepEqual(rows, [{ env: "production", entitlement_id: "block_chords", product_id: COURSE_LIVE, expires_at: null }]);
  assert.equal(held.held, true);
  assert.equal(held.unavailable, false);
});

await scenario("1.2+1.3", "AC1", "H", "Subscription purchase stores all_access with its end date; RENEWAL moves it", "all_access row with the period end; after renewal the new end", async (note) => {
  const s = await signedIn("sub");
  const end1 = now() + 30 * DAY;
  await setCustomer(s.id, subscriber({ subs: [sub(SUB_LIVE, { ends: end1 })] }));
  const r1 = await webhook(event("INITIAL_PURCHASE", s.id, { product_id: SUB_LIVE, entitlement_ids: ["all_access"] }));
  const rows1 = await rowsOf(s.id);
  note(`INITIAL_PURCHASE ${r1.status}; rows ${show(rows1)}; period end ${iso(end1)}`);
  assert.equal(r1.status, 200);
  assert.equal(rows1.length, 1);
  assert.equal(rows1[0].entitlement_id, "all_access");
  assert.equal(rows1[0].product_id, SUB_LIVE);
  assert.equal(Date.parse(rows1[0].expires_at), end1);
  const end2 = now() + 60 * DAY;
  await setCustomer(s.id, subscriber({ subs: [sub(SUB_LIVE, { ends: end2, purchased: now() })] }));
  const r2 = await webhook(event("RENEWAL", s.id, { product_id: SUB_LIVE }));
  const rows2 = await rowsOf(s.id);
  note(`RENEWAL ${r2.status}; rows ${show(rows2)}; new period end ${iso(end2)}`);
  assert.equal(r2.status, 200);
  assert.equal(rows2.length, 1);
  assert.equal(Date.parse(rows2[0].expires_at), end2);
  assert.equal((await s.browser.holds("all_access")).held, true);
});

await scenario("1.4", "AC1", "E", "The same event delivered twice", "both 200; rows identical", async (note) => {
  const s = await signedIn("dup");
  await setCustomer(s.id, subscriber({ courses: [course(COURSE_LIVE)], subs: [sub(SUB_LIVE, { ends: now() + 30 * DAY })] }));
  const e = event("INITIAL_PURCHASE", s.id, { product_id: SUB_LIVE });
  const a = await webhook(e);
  const first = await rowsOf(s.id);
  const b = await webhook(e);
  const second = await rowsOf(s.id);
  note(`first ${a.status}, second ${b.status}; rows after first ${show(first)}; after second ${show(second)}`);
  assert.equal(a.status, 200);
  assert.equal(b.status, 200);
  assert.equal(first.length, 2);
  assert.deepEqual(second, first);
});

await scenario("1.5", "AC1", "N", "Webhook without the right shared secret", "401, 401, 503; RevenueCat not asked; no row", async (note) => {
  const s = await signedIn("auth");
  await setCustomer(s.id, subscriber({ courses: [course(COURSE_LIVE)] }));
  await resetCalls(); // the sign-in above asked RevenueCat once
  const e = event("NON_RENEWING_PURCHASE", s.id, { product_id: COURSE_LIVE });
  const wrong = await webhook(e, { authorization: "not-the-secret" });
  const bearer = await webhook(e, { authorization: `Bearer ${SECRET}x` });
  const missing = await webhook(e, { authorization: null });
  const empty = await webhook(e, { authorization: "" });
  const unset = await webhook(e, { headers: { "x-qa-unset": "REVENUECAT_WEBHOOK_SECRET" } });
  const unsetEmpty = await webhook(e, { authorization: "", headers: { "x-qa-unset": "REVENUECAT_WEBHOOK_SECRET" } });
  const calls = (await rcCalls()).filter((c) => c.id === s.id);
  const rows = await rowsOf(s.id);
  note(`wrong secret ${wrong.status} ${show(wrong.body)}; near-miss secret ${bearer.status}; no header ${missing.status}; empty header ${empty.status}; secret unset on the Worker ${unset.status} ${show(unset.body)}; unset + empty header ${unsetEmpty.status}; RevenueCat calls ${calls.length}; rows ${show(rows)}`);
  assert.equal(wrong.status, 401);
  assert.equal(bearer.status, 401);
  assert.equal(missing.status, 401);
  assert.equal(empty.status, 401);
  assert.equal(unset.status, 503);
  assert.equal(unsetEmpty.status, 503);
  assert.equal(calls.length, 0);
  assert.deepEqual(rows, []);
});

await scenario("1.6", "AC1", "N", "An event's own claims grant nothing", "200; no row", async (note) => {
  const s = await signedIn("claim");
  const r = await webhook(event("INITIAL_PURCHASE", s.id, { product_id: SUB_LIVE, entitlement_ids: ["all_access", "block_chords"], expiration_at_ms: now() + 30 * DAY }));
  const rows = await rowsOf(s.id);
  note(`webhook ${r.status}; rows ${show(rows)}; check all_access ${show(await s.browser.holds("all_access"))}`);
  assert.equal(r.status, 200);
  assert.deepEqual(rows, []);
  assert.equal((await s.browser.holds("all_access")).held, false);
});

await scenario("1.7", "AC1", "E", "Events about nobody on jazzjam.app", "200; RevenueCat not asked; no row", async (note) => {
  const before = (await ctl("/__control/db")).entitlements.length;
  const anon = await webhook(event("INITIAL_PURCHASE", "$RCAnonymousID:8f2c1d0e9b7a4c6d8e1f2a3b4c5d6e7f", { product_id: SUB_LIVE }));
  const app = await webhook(event("INITIAL_PURCHASE", "mobile-app-user-123", { product_id: "pro_unlock" }));
  const test = await webhook({ api_version: "1.0", event: { id: "evt-test", type: "TEST", app_user_id: "6a1e2f3c-1111-4222-8333-444455556666", environment: "SANDBOX" } });
  const calls = await rcCalls();
  const after = (await ctl("/__control/db")).entitlements.length;
  note(`anonymous ${anon.status}; other app's id ${app.status}; TEST ${test.status}; RevenueCat calls ${calls.length}; rows before/after ${before}/${after}`);
  assert.deepEqual([anon.status, app.status, test.status], [200, 200, 200]);
  assert.equal(calls.length, 0);
  assert.equal(after, before);
});

await scenario("1.8", "AC1", "E", "Event about a UUID with no account", "200; nothing stored", async (note) => {
  const ghost = "0f0f0f0f-aaaa-4bbb-8ccc-121212121212";
  await setCustomer(ghost, subscriber({ courses: [course(COURSE_LIVE)] }));
  const r = await webhook(event("NON_RENEWING_PURCHASE", ghost, { product_id: COURSE_LIVE }));
  const db = await ctl("/__control/db");
  const line = (await logs()).find((l) => l.line.includes("entitlements_synced") && l.line.includes(ghost));
  note(`webhook ${r.status}; rows for it ${db.entitlements.filter((x) => x.user_id === ghost).length}; sync rows for it ${db.syncs.filter((x) => x.user_id === ghost).length}; Worker log ${line?.line}`);
  assert.equal(r.status, 200);
  assert.equal(db.entitlements.filter((x) => x.user_id === ghost).length, 0);
  assert.equal(db.syncs.filter((x) => x.user_id === ghost).length, 0);
  assert.match(line?.line ?? "", /unknown_user/);
});

await scenario("1.9", "AC1", "N", "Malformed webhook requests", "405; 400; 400", async (note) => {
  const get = await fetch(`${WORKER}/webhooks/revenuecat`, { headers: { authorization: SECRET } });
  const notJson = await webhook(null, { raw: "not json" });
  const noType = await webhook({ event: { app_user_id: "x" } });
  const array = await webhook([1, 2]);
  note(`GET ${get.status} (allow: ${get.headers.get("allow")}); not JSON ${notJson.status}; no event type ${noType.status}; array body ${array.status}`);
  assert.equal(get.status, 405);
  assert.deepEqual([notJson.status, noType.status, array.status], [400, 400, 400]);
});

await scenario("1.10", "AC1", "N", "RevenueCat or Supabase cannot be asked during an event", "500 each; rows unchanged; 200 and the row once recovered", async (note) => {
  const s = await signedIn("outage");
  await setCustomer(s.id, subscriber({ courses: [course(COURSE_LIVE)] }));
  await webhook(event("NON_RENEWING_PURCHASE", s.id));
  const before = await rowsOf(s.id);
  assert.equal(before.length, 1);
  // The subscription arrives while things are down.
  await setCustomer(s.id, subscriber({ courses: [course(COURSE_LIVE)], subs: [sub(SUB_LIVE, { ends: now() + 30 * DAY })] }));
  const e = event("INITIAL_PURCHASE", s.id, { product_id: SUB_LIVE });
  await mode({ rcMode: "500" });
  const down = await webhook(e);
  await mode({ rcMode: "garbage" });
  const garbage = await webhook(e);
  await mode({ rcMode: "empty200" });
  const empty = await webhook(e);
  await mode({ rcMode: "ok", restMode: "500" });
  const supabaseDown = await webhook(e);
  await normal();
  const noSecret = await webhook(e, { headers: { "x-qa-unset": "SUPABASE_SECRET_KEY" } });
  const noKey = await webhook(e, { headers: { "x-qa-unset": "REVENUECAT_API_KEY_LIVE" } });
  const during = await rowsOf(s.id);
  await mode({ rcMode: "hang" });
  const hang = await webhook(e);
  await normal();
  const afterHang = await rowsOf(s.id);
  const retry = await webhook(e);
  const after = await names(s.id);
  note(`RevenueCat 503 -> ${down.status} ${show(down.body)}; not JSON -> ${garbage.status}; 200 with an empty object -> ${empty.status}; Supabase Data API 503 -> ${supabaseDown.status}; SUPABASE_SECRET_KEY unset -> ${noSecret.status}; live RevenueCat key unset -> ${noKey.status}; RevenueCat never answering -> ${hang.status} after ${hang.ms} ms; rows throughout ${show(during)}; retry after recovery ${retry.status}, holds ${show(after)}`);
  for (const r of [down, garbage, empty, supabaseDown, noSecret, noKey, hang]) assert.equal(r.status, 500);
  assert.deepEqual(during, before);
  assert.deepEqual(afterHang, before);
  assert.ok(hang.ms >= 19_000 && hang.ms < 26_000, `hang took ${hang.ms} ms`);
  assert.equal(retry.status, 200);
  assert.deepEqual(after, ["all_access", "block_chords"]);
});

await scenario("1.11", "AC1", "E", "A sandbox purchase stays in sandbox", "only a sandbox row; prod Worker says not held", async (note) => {
  const s = await signedIn("sandbox");
  await setCustomer(s.id, subscriber({ courses: [course(COURSE_SANDBOX, { sandbox: true })], subs: [sub(SUB_SANDBOX, { ends: now() + 30 * DAY, sandbox: true })] }));
  const sandboxEvent = await webhook(event("NON_RENEWING_PURCHASE", s.id, { environment: "SANDBOX", product_id: COURSE_SANDBOX }));
  const rows1 = await rowsOf(s.id);
  // A production event about the same customer must not turn the sandbox purchases into live access.
  const prodEvent = await webhook(event("RENEWAL", s.id, { environment: "PRODUCTION" }));
  const rows2 = await rowsOf(s.id);
  const prodCourse = await s.browser.holds("block_chords");
  const prodSub = await s.browser.holds("all_access");
  const sandboxCourse = await s.browser.holds("block_chords", SANDBOX_WORKER);
  note(`SANDBOX event ${sandboxEvent.status}; rows ${show(rows1)}; PRODUCTION event ${prodEvent.status}; rows ${show(rows2)}; prod Worker: block_chords ${show(prodCourse)}, all_access ${show(prodSub)}; sandbox Worker: block_chords ${show(sandboxCourse)}`);
  assert.equal(sandboxEvent.status, 200);
  assert.deepEqual(rows1.map((r) => `${r.env}/${r.entitlement_id}/${r.product_id}`).sort(), [`sandbox/all_access/${SUB_SANDBOX}`, `sandbox/block_chords/${COURSE_SANDBOX}`]);
  assert.deepEqual(rows2, rows1);
  assert.equal(prodCourse.held, false);
  assert.equal(prodSub.held, false);
  assert.equal(sandboxCourse.held, true);
});

await scenario("1.12", "AC1", "E", "A sandbox purchase that ends later does not hide the live one", "production row from the live product and date; sandbox row from the sandbox one", async (note) => {
  const s = await signedIn("mixed");
  const liveEnd = now() + 10 * DAY;
  const sandboxEnd = now() + 300 * DAY;
  await setCustomer(
    s.id,
    subscriber({
      subs: [sub(SUB_LIVE, { ends: liveEnd }), sub(SUB_SANDBOX, { ends: sandboxEnd, sandbox: true })],
      courses: [course(COURSE_LIVE), course(COURSE_SANDBOX, { sandbox: true })],
      named: { block_chords: COURSE_SANDBOX },
    }),
  );
  const prod = await webhook(event("RENEWAL", s.id));
  const sandbox = await webhook(event("INITIAL_PURCHASE", s.id, { environment: "SANDBOX" }));
  const rows = await rowsOf(s.id);
  note(`RevenueCat names the sandbox products on both entitlements. PRODUCTION event ${prod.status}, SANDBOX event ${sandbox.status}; rows ${show(rows)}`);
  const byKey = Object.fromEntries(rows.map((r) => [`${r.env}/${r.entitlement_id}`, r]));
  assert.equal(byKey["production/all_access"]?.product_id, SUB_LIVE);
  assert.equal(Date.parse(byKey["production/all_access"].expires_at), liveEnd);
  assert.equal(byKey["production/block_chords"]?.product_id, COURSE_LIVE);
  assert.equal(byKey["sandbox/all_access"]?.product_id, SUB_SANDBOX);
  assert.equal(Date.parse(byKey["sandbox/all_access"].expires_at), sandboxEnd);
  assert.equal(byKey["sandbox/block_chords"]?.product_id, COURSE_SANDBOX);
  assert.equal(rows.length, 4);
});

await scenario("1.13", "AC1", "E", "Events that name the student only as an alias or a transfer target", "the student's rows are synced", async (note) => {
  const a = await signedIn("alias");
  const b = await signedIn("transfer");
  await setCustomer(a.id, subscriber({ courses: [course(COURSE_LIVE)] }));
  await setCustomer(b.id, subscriber({ subs: [sub(SUB_LIVE, { ends: now() + 30 * DAY })] }));
  const anon = "$RCAnonymousID:11112222333344445555666677778888";
  const alias = await webhook(event("NON_RENEWING_PURCHASE", anon, { original_app_user_id: anon, aliases: [anon, a.id] }));
  const transfer = await webhook({ api_version: "1.0", event: { id: "evt-transfer", type: "TRANSFER", environment: "PRODUCTION", transferred_from: [anon], transferred_to: [b.id], store: "PADDLE" } });
  note(`alias event ${alias.status}: holds ${show(await names(a.id))}; TRANSFER ${transfer.status}: holds ${show(await names(b.id))}`);
  assert.equal(alias.status, 200);
  assert.equal(transfer.status, 200);
  assert.deepEqual(await names(a.id), ["block_chords"]);
  assert.deepEqual(await names(b.id), ["all_access"]);
});

// ================================================================== AC2
await scenario("2.1", "AC2", "H", "Course and subscription are two rows", "two rows; each check true", async (note) => {
  const s = await signedIn("both");
  const end = now() + 30 * DAY;
  await setCustomer(s.id, subscriber({ courses: [course(COURSE_LIVE)] }));
  await webhook(event("NON_RENEWING_PURCHASE", s.id, { product_id: COURSE_LIVE }));
  await setCustomer(s.id, subscriber({ courses: [course(COURSE_LIVE)], subs: [sub(SUB_LIVE, { ends: end })] }));
  await webhook(event("INITIAL_PURCHASE", s.id, { product_id: SUB_LIVE }));
  const rows = await rowsOf(s.id);
  const c = await s.browser.holds("block_chords");
  const a = await s.browser.holds("all_access");
  note(`rows ${show(rows)}; block_chords ${show(c)}; all_access ${show(a)}`);
  assert.deepEqual(rows, [
    { env: "production", entitlement_id: "all_access", product_id: SUB_LIVE, expires_at: iso(end) },
    { env: "production", entitlement_id: "block_chords", product_id: COURSE_LIVE, expires_at: null },
  ]);
  assert.equal(c.held, true);
  assert.equal(a.held, true);
});

await scenario("2.2", "AC2", "E", "One does not imply the other", "each check true only for what was bought", async (note) => {
  const onlySub = await signedIn("onlysub");
  const onlyCourse = await signedIn("onlycourse");
  await setCustomer(onlySub.id, subscriber({ subs: [sub(SUB_LIVE, { ends: now() + 30 * DAY })] }));
  await setCustomer(onlyCourse.id, subscriber({ courses: [course(COURSE_LIVE)] }));
  await webhook(event("INITIAL_PURCHASE", onlySub.id));
  await webhook(event("NON_RENEWING_PURCHASE", onlyCourse.id));
  const answers = {
    subscriber: { all_access: (await onlySub.browser.holds("all_access")).held, block_chords: (await onlySub.browser.holds("block_chords")).held },
    courseBuyer: { all_access: (await onlyCourse.browser.holds("all_access")).held, block_chords: (await onlyCourse.browser.holds("block_chords")).held },
  };
  note(show(answers));
  assert.deepEqual(answers, { subscriber: { all_access: true, block_chords: false }, courseBuyer: { all_access: false, block_chords: true } });
});

await scenario("2.3", "AC2", "E", "Refunding one leaves the other", "only the refunded one's row goes", async (note) => {
  const s = await signedIn("refundone");
  const end = now() + 30 * DAY;
  await setCustomer(s.id, subscriber({ courses: [course(COURSE_LIVE)], subs: [sub(SUB_LIVE, { ends: end })] }));
  await webhook(event("INITIAL_PURCHASE", s.id));
  assert.deepEqual(await names(s.id), ["all_access", "block_chords"]);
  // The subscription is refunded: RevenueCat cuts the period short and stamps refunded_at.
  await setCustomer(s.id, subscriber({ courses: [course(COURSE_LIVE)], subs: [sub(SUB_LIVE, { ends: now() - 1000, refunded: now() - 1000, unsub: now() - 1000 })] }));
  const r1 = await webhook(event("CANCELLATION", s.id, { cancel_reason: "CUSTOMER_SUPPORT", product_id: SUB_LIVE }));
  const afterSub = await names(s.id);
  const t = await signedIn("refundcourse");
  await setCustomer(t.id, subscriber({ courses: [course(COURSE_LIVE)], subs: [sub(SUB_LIVE, { ends: end })] }));
  await webhook(event("INITIAL_PURCHASE", t.id));
  await setCustomer(t.id, subscriber({ subs: [sub(SUB_LIVE, { ends: end })] }));
  const r2 = await webhook(event("CANCELLATION", t.id, { cancel_reason: "CUSTOMER_SUPPORT", product_id: COURSE_LIVE }));
  const afterCourse = await names(t.id);
  note(`subscription refunded (${r1.status}): holds ${show(afterSub)}; course refunded (${r2.status}): holds ${show(afterCourse)}`);
  assert.deepEqual(afterSub, ["block_chords"]);
  assert.deepEqual(afterCourse, ["all_access"]);
  assert.equal((await s.browser.holds("block_chords")).held, true);
  assert.equal((await s.browser.holds("all_access")).held, false);
  assert.equal((await t.browser.holds("all_access")).held, true);
  assert.equal((await t.browser.holds("block_chords")).held, false);
});

// ================================================================== AC3
await scenario("3.1", "AC3", "H", "Course refund removes block_chords", "row gone; not held", async (note) => {
  const s = await signedIn("courserefund");
  await setCustomer(s.id, subscriber({ courses: [course(COURSE_LIVE)] }));
  await webhook(event("NON_RENEWING_PURCHASE", s.id));
  const before = await s.browser.holds("block_chords");
  await setCustomer(s.id, subscriber({}));
  const r = await webhook(event("CANCELLATION", s.id, { cancel_reason: "CUSTOMER_SUPPORT", product_id: COURSE_LIVE }));
  const rows = await rowsOf(s.id);
  const after = await s.browser.holds("block_chords");
  note(`before ${show(before)}; CANCELLATION ${r.status}; rows ${show(rows)}; after ${show(after)}. Rests on RevenueCat dropping a refunded one-time purchase, which only a real refund can confirm.`);
  assert.equal(before.held, true);
  assert.equal(r.status, 200);
  assert.deepEqual(rows, []);
  assert.equal(after.held, false);
  assert.equal(after.unavailable, false);
});

await scenario("3.2", "AC3", "H", "Subscription refund removes all_access", "row gone; not held", async (note) => {
  const s = await signedIn("subrefund");
  await setCustomer(s.id, subscriber({ subs: [sub(SUB_LIVE, { ends: now() + 30 * DAY })] }));
  await webhook(event("INITIAL_PURCHASE", s.id));
  assert.equal((await s.browser.holds("all_access")).held, true);
  await setCustomer(s.id, subscriber({ subs: [sub(SUB_LIVE, { ends: now() - 500, refunded: now() - 500, unsub: now() - 500 })] }));
  const r = await webhook(event("CANCELLATION", s.id, { cancel_reason: "CUSTOMER_SUPPORT" }));
  const rows = await rowsOf(s.id);
  const after = await s.browser.holds("all_access");
  note(`CANCELLATION ${r.status}; rows ${show(rows)}; check ${show(after)}`);
  assert.deepEqual(rows, []);
  assert.equal(after.held, false);
});

await scenario("3.3", "AC3", "E", "refunded_at set while the end date is still ahead", "not held", async (note) => {
  const s = await signedIn("refundahead");
  await setCustomer(s.id, subscriber({ subs: [sub(SUB_LIVE, { ends: now() + 20 * DAY })] }));
  await webhook(event("INITIAL_PURCHASE", s.id));
  await setCustomer(s.id, subscriber({ subs: [sub(SUB_LIVE, { ends: now() + 20 * DAY, refunded: now() - 1000 })] }));
  const r = await webhook(event("CANCELLATION", s.id, { cancel_reason: "CUSTOMER_SUPPORT" }));
  const rows = await rowsOf(s.id);
  note(`CANCELLATION ${r.status}; rows ${show(rows)}; check ${show(await s.browser.holds("all_access"))}`);
  assert.deepEqual(rows, []);
});

await scenario("3.4", "AC3", "H", "EXPIRATION of a cancelled subscription", "row gone; not held", async (note) => {
  const s = await signedIn("expire");
  await setCustomer(s.id, subscriber({ subs: [sub(SUB_LIVE, { ends: now() + 30 * DAY })] }));
  await webhook(event("INITIAL_PURCHASE", s.id));
  await setCustomer(s.id, subscriber({ subs: [sub(SUB_LIVE, { ends: now() - 2000, unsub: now() - 5 * DAY, purchased: now() - 30 * DAY })] }));
  const r = await webhook(event("EXPIRATION", s.id, { expiration_reason: "UNSUBSCRIBE" }));
  const rows = await rowsOf(s.id);
  const after = await s.browser.holds("all_access");
  // RevenueCat may also stop listing the entitlement at all.
  const t = await signedIn("expire-unlisted");
  await setCustomer(t.id, subscriber({ subs: [sub(SUB_LIVE, { ends: now() + 30 * DAY })] }));
  await webhook(event("INITIAL_PURCHASE", t.id));
  await setCustomer(t.id, subscriber({ subs: [sub(SUB_LIVE, { ends: now() - 2000, unsub: now() - 5 * DAY })], listEnded: false }));
  await webhook(event("EXPIRATION", t.id));
  const rowsT = await rowsOf(t.id);
  note(`EXPIRATION ${r.status}; rows ${show(rows)}; check ${show(after)}; with the entitlement no longer listed: rows ${show(rowsT)}`);
  assert.deepEqual(rows, []);
  assert.equal(after.held, false);
  assert.deepEqual(rowsT, []);
});

await scenario("3.5", "AC3", "E", "Period ends with no event; RevenueCat shows it cancelled", "not held; row removed by the check", async (note) => {
  const s = await signedIn("lapse");
  const end = now() + 2500;
  await setCustomer(s.id, subscriber({ subs: [sub(SUB_LIVE, { ends: end, unsub: now() - DAY })] }));
  await webhook(event("CANCELLATION", s.id, { cancel_reason: "UNSUBSCRIBE" }));
  const inside = await s.browser.holds("all_access");
  await sleep(3000);
  await resetCalls();
  const after = await s.browser.holds("all_access");
  const calls = (await rcCalls()).length;
  const rows = await rowsOf(s.id);
  note(`cancelled but still inside the period: ${show(inside)}; after the end date with no event: ${show(after)}, RevenueCat asked ${calls}x, rows ${show(rows)}`);
  assert.equal(inside.held, true);
  assert.equal(after.held, false);
  assert.equal(after.unavailable, false);
  assert.equal(calls, 1);
  assert.deepEqual(rows, []);
});

await scenario("3.6", "AC3", "E", "Billing issue, without and with a grace period", "(a) not held; (b) held until the grace period ends", async (note) => {
  const a = await signedIn("billing");
  await setCustomer(a.id, subscriber({ subs: [sub(SUB_LIVE, { ends: now() + 30 * DAY })] }));
  await webhook(event("INITIAL_PURCHASE", a.id));
  await setCustomer(a.id, subscriber({ subs: [sub(SUB_LIVE, { ends: now() - MIN, billing: now() - MIN })] }));
  const ra = await webhook(event("BILLING_ISSUE", a.id));
  const rowsA = await rowsOf(a.id);
  const b = await signedIn("grace");
  const graceEnd = now() + 2 * DAY;
  await setCustomer(b.id, subscriber({ subs: [sub(SUB_LIVE, { ends: now() - MIN, billing: now() - MIN, grace: graceEnd })] }));
  const rb = await webhook(event("BILLING_ISSUE", b.id));
  const rowsB = await rowsOf(b.id);
  note(`(a) BILLING_ISSUE ${ra.status}, rows ${show(rowsA)}, check ${show(await a.browser.holds("all_access"))}; (b) BILLING_ISSUE ${rb.status}, rows ${show(rowsB)}, grace ends ${iso(graceEnd)}, check ${show(await b.browser.holds("all_access"))}`);
  assert.deepEqual(rowsA, []);
  assert.equal(rowsB.length, 1);
  assert.equal(Date.parse(rowsB[0].expires_at), graceEnd);
  assert.equal((await b.browser.holds("all_access")).held, true);
});

await scenario("3.7", "AC3", "E", "An older answer stored late", "dropped; still not held", async (note) => {
  const s = await signedIn("order");
  const held = subscriber({ subs: [sub(SUB_LIVE, { ends: now() + 30 * DAY })] });
  await setCustomer(s.id, held);
  await webhook(event("INITIAL_PURCHASE", s.id));
  // The refund's answer is given 30 s later than the one that follows it into the database.
  await setCustomer(s.id, subscriber({ subs: [sub(SUB_LIVE, { ends: now() - 500, refunded: now() - 500 })] }));
  await mode({ rcClockOffset: 30_000 });
  const refund = await webhook(event("CANCELLATION", s.id));
  const afterRefund = await rowsOf(s.id);
  await mode({ rcClockOffset: 0 });
  await setCustomer(s.id, held);
  await resetCalls();
  const late = await webhook(event("RENEWAL", s.id));
  const line = (await logs()).find((l) => l.line.includes("entitlements_synced"));
  const rows = await rowsOf(s.id);
  const check = await s.browser.holds("all_access");
  note(`refund stored (${refund.status}): rows ${show(afterRefund)}; older "still held" answer arrives (${late.status}): Worker log ${line?.line}; rows ${show(rows)}; check ${show(check)}`);
  assert.deepEqual(afterRefund, []);
  assert.equal(late.status, 200);
  assert.match(line?.line ?? "", /"outcome":"stale"/);
  assert.deepEqual(rows, []);
  assert.equal(check.held, false);
});

await scenario("3.8", "AC3", "E", "A sandbox subscription does not keep an ended live one", "no production row; sandbox row stays", async (note) => {
  const s = await signedIn("livegone");
  const sandboxSub = sub(SUB_SANDBOX, { ends: now() + 200 * DAY, sandbox: true });
  await setCustomer(s.id, subscriber({ subs: [sub(SUB_LIVE, { ends: now() + 10 * DAY }), sandboxSub] }));
  await webhook(event("INITIAL_PURCHASE", s.id));
  await webhook(event("INITIAL_PURCHASE", s.id, { environment: "SANDBOX" }));
  const before = await rowsOf(s.id);
  await setCustomer(s.id, subscriber({ subs: [sub(SUB_LIVE, { ends: now() - 1000, refunded: now() - 1000 }), sandboxSub] }));
  const r = await webhook(event("CANCELLATION", s.id));
  const rows = await rowsOf(s.id);
  const prod = await s.browser.holds("all_access");
  note(`before ${show(before.map((x) => `${x.env}/${x.entitlement_id}`))}; live one refunded, PRODUCTION CANCELLATION ${r.status}; rows ${show(rows.map((x) => `${x.env}/${x.entitlement_id}/${x.product_id}`))}; prod Worker check ${show(prod)}`);
  assert.equal(before.length, 2);
  assert.deepEqual(rows.map((x) => `${x.env}/${x.entitlement_id}/${x.product_id}`), [`sandbox/all_access/${SUB_SANDBOX}`]);
  assert.equal(prod.held, false);
});

await scenario("3.9", "AC3", "E", "Refunded, then bought again", "held again", async (note) => {
  const s = await signedIn("rebuy");
  await setCustomer(s.id, subscriber({ subs: [sub(SUB_LIVE, { ends: now() - HOUR, refunded: now() - HOUR, purchased: now() - 2 * DAY })] }));
  await webhook(event("CANCELLATION", s.id));
  const gone = await rowsOf(s.id);
  const end = now() + 30 * DAY;
  await setCustomer(s.id, subscriber({ subs: [sub(SUB_LIVE, { ends: end, refunded: now() - HOUR, purchased: now() - MIN })] }));
  const r = await webhook(event("INITIAL_PURCHASE", s.id));
  const rows = await rowsOf(s.id);
  note(`after the refund: rows ${show(gone)}; bought again (${r.status}, refunded_at older than purchase_date): rows ${show(rows)}; check ${show(await s.browser.holds("all_access"))}`);
  assert.deepEqual(gone, []);
  assert.equal(rows.length, 1);
  assert.equal(Date.parse(rows[0].expires_at), end);
});

await scenario("3.10", "AC3", "N", "A sandbox refund does not remove live access", "production rows untouched", async (note) => {
  const s = await signedIn("sandboxrefund");
  const live = [sub(SUB_LIVE, { ends: now() + 30 * DAY })];
  await setCustomer(s.id, subscriber({ subs: [...live, sub(SUB_SANDBOX, { ends: now() + 60 * DAY, sandbox: true })], courses: [course(COURSE_LIVE), course(COURSE_SANDBOX, { sandbox: true })] }));
  await webhook(event("INITIAL_PURCHASE", s.id));
  await webhook(event("INITIAL_PURCHASE", s.id, { environment: "SANDBOX" }));
  const before = await rowsOf(s.id, "production");
  await setCustomer(s.id, subscriber({ subs: [...live, sub(SUB_SANDBOX, { ends: now() - 1000, refunded: now() - 1000, sandbox: true })], courses: [course(COURSE_LIVE)] }));
  const r = await webhook(event("CANCELLATION", s.id, { environment: "SANDBOX" }));
  const prodAfter = await rowsOf(s.id, "production");
  const sandboxAfter = await rowsOf(s.id, "sandbox");
  note(`SANDBOX CANCELLATION ${r.status}; production rows before ${show(before.map((x) => x.entitlement_id))}, after ${show(prodAfter.map((x) => x.entitlement_id))}; sandbox rows after ${show(sandboxAfter)}`);
  assert.equal(before.length, 2);
  assert.deepEqual(prodAfter, before);
  assert.deepEqual(sandboxAfter, []);
});

// ================================================================== AC4
await scenario("4.1", "AC4", "H", "Missed webhook, email-and-password sign-in", "signed in; rows present; held", async (note) => {
  const who = await student("missed");
  const end = now() + 30 * DAY;
  await setCustomer(who.id, subscriber({ courses: [course(COURSE_LIVE)], subs: [sub(SUB_LIVE, { ends: end })] }));
  const before = await rowsOf(who.id);
  const browser = new Browser();
  const r = await browser.signIn(who.email);
  const rows = await rowsOf(who.id);
  const calls = await rcCalls();
  note(`no event sent; rows before sign-in ${show(before)}; sign-in ${r.status} -> ${r.location} in ${r.ms} ms; RevenueCat asked ${calls.length}x with the ${calls[0]?.key} key; rows ${show(rows)}; checks ${show(await browser.holds("block_chords"))} ${show(await browser.holds("all_access"))}`);
  assert.deepEqual(before, []);
  assert.ok([302, 303].includes(r.status), `status ${r.status}`);
  assert.equal(r.signedIn, true);
  assert.deepEqual(rows.map((x) => `${x.env}/${x.entitlement_id}`), ["production/all_access", "production/block_chords"]);
  assert.equal(calls[0].key, "live");
  assert.equal((await browser.holds("block_chords")).held, true);
  assert.equal((await browser.holds("all_access")).held, true);
});

await scenario("4.2", "AC4", "H", "Missed webhook, Google sign-in", "rows present after the callback", async (note) => {
  const browser = new Browser();
  const start = await browser.request("/auth/google");
  const authorize = await fetch(start.headers.get("location"), { redirect: "manual" });
  const back = authorize.headers.get("location");
  const { id } = await ctl("/__control/google-user");
  await setCustomer(id, subscriber({ courses: [course(COURSE_LIVE)] }));
  const before = await rowsOf(id);
  const callback = await browser.request(back);
  const rows = await rowsOf(id);
  note(`/auth/google ${start.status}; provider ${authorize.status}; rows before the callback ${show(before)}; /auth/callback ${callback.status} -> ${callback.headers.get("location")}; signed in ${browser.jar.has("jj_at")}; rows ${show(rows)}; check ${show(await browser.holds("block_chords"))}`);
  assert.deepEqual(before, []);
  assert.ok([302, 303].includes(callback.status), `status ${callback.status}`);
  assert.equal(browser.jar.has("jj_at"), true);
  assert.deepEqual(rows.map((x) => x.entitlement_id), ["block_chords"]);
});

await scenario("4.3", "AC4", "H", "Missed webhook, sign-in from an emailed link", "rows present", async (note) => {
  const who = await student("link");
  await setCustomer(who.id, subscriber({ subs: [sub(SUB_LIVE, { ends: now() + 30 * DAY })] }));
  const browser = new Browser();
  const ask = await browser.request("/auth/forgot-password", { method: "POST", form: { email: who.email } });
  const mail = await ctl(`/__control/outbox?email=${encodeURIComponent(who.email)}`);
  const page = await browser.request(`/auth/confirm?token_hash=${mail.token_hash}&type=${mail.type}`);
  const afterOpen = await rowsOf(who.id);
  const confirm = await browser.request("/auth/confirm", { method: "POST", form: { token_hash: mail.token_hash, type: mail.type } });
  const rows = await rowsOf(who.id);
  note(`forgot-password ${ask.status}; opening the link ${page.status} (rows still ${show(afterOpen)}); pressing its button ${confirm.status} -> ${confirm.headers.get("location")}; signed in ${browser.jar.has("jj_at")}; rows ${show(rows.map((x) => x.entitlement_id))}`);
  assert.deepEqual(afterOpen, []);
  assert.ok([302, 303].includes(confirm.status), `status ${confirm.status}`);
  assert.equal(browser.jar.has("jj_at"), true);
  assert.deepEqual(rows.map((x) => x.entitlement_id), ["all_access"]);
});

await scenario("4.4", "AC4", "E", "A refund whose event was missed is caught at sign-in", "the stale row goes", async (note) => {
  const s = await signedIn("missedrefund");
  await setCustomer(s.id, subscriber({ courses: [course(COURSE_LIVE)], subs: [sub(SUB_LIVE, { ends: now() + 30 * DAY })] }));
  await webhook(event("INITIAL_PURCHASE", s.id));
  const before = await names(s.id);
  await setCustomer(s.id, subscriber({ subs: [sub(SUB_LIVE, { ends: now() + 30 * DAY })] }));
  await s.browser.request("/auth/sign-out", { method: "POST", form: {} });
  const again = new Browser();
  const r = await again.signIn(s.email);
  note(`before ${show(before)}; course refunded with no event; signed out and in (${r.status}); holds ${show(await names(s.id))}`);
  assert.deepEqual(before, ["all_access", "block_chords"]);
  assert.deepEqual(await names(s.id), ["all_access"]);
});

await scenario("4.5", "AC4", "N", "RevenueCat down or hanging at sign-in", "sign-in succeeds, about 3 s at most; rows unchanged", async (note) => {
  const s = await signedIn("rcdown");
  await setCustomer(s.id, subscriber({ courses: [course(COURSE_LIVE)] }));
  await webhook(event("NON_RENEWING_PURCHASE", s.id));
  const before = await rowsOf(s.id);
  await mode({ rcMode: "500" });
  const down = await new Browser().signIn(s.email);
  const afterDown = await rowsOf(s.id);
  await mode({ rcMode: "hang" });
  const hangBrowser = new Browser();
  const hang = await hangBrowser.signIn(s.email);
  const afterHang = await rowsOf(s.id);
  await mode({ rcMode: "garbage" });
  const garbage = await new Browser().signIn(s.email);
  await normal();
  const errors = (await logs()).filter((l) => l.line.includes("entitlements_sign_in_sync_failed")).length;
  const stillHeld = await hangBrowser.holds("block_chords");
  note(`RevenueCat 503: sign-in ${down.status} -> ${down.location}, signed in ${down.signedIn}, ${down.ms} ms; never answering: ${hang.status}, signed in ${hang.signedIn}, ${hang.ms} ms; not JSON: ${garbage.status}, signed in ${garbage.signedIn}; rows unchanged ${show(afterHang)}; errors logged ${errors}; check afterwards ${show(stillHeld)}`);
  for (const r of [down, hang, garbage]) {
    assert.ok([302, 303].includes(r.status), `status ${r.status}`);
    assert.equal(r.signedIn, true);
  }
  assert.ok(hang.ms >= 2800 && hang.ms < 4500, `hang took ${hang.ms} ms`);
  assert.deepEqual(afterDown, before);
  assert.deepEqual(afterHang, before);
  assert.equal(errors, 3);
  assert.equal(stillHeld.held, true);
});

await scenario("4.6", "AC4", "N", "SUPABASE_SECRET_KEY unset at sign-in", "sign-in succeeds; nothing stored; error logged", async (note) => {
  const who = await student("nosecret");
  await setCustomer(who.id, subscriber({ courses: [course(COURSE_LIVE)] }));
  const browser = new Browser();
  const r = await browser.signIn(who.email, undefined, { "x-qa-unset": "SUPABASE_SECRET_KEY" });
  const rows = await rowsOf(who.id);
  const line = (await logs()).find((l) => l.line.includes("entitlements_sign_in_sync_failed"));
  // No RevenueCat key at all: purchases are off, and signing in does not ask.
  await resetCalls();
  const noKey = await new Browser().signIn(who.email, undefined, { "x-qa-unset": "REVENUECAT_API_KEY_LIVE" });
  const callsNoKey = (await rcCalls()).length;
  note(`secret key unset: sign-in ${r.status}, signed in ${r.signedIn}; rows ${show(rows)}; log ${line?.line}; RevenueCat key unset: sign-in ${noKey.status}, signed in ${noKey.signedIn}, RevenueCat asked ${callsNoKey}x`);
  assert.equal(r.signedIn, true);
  assert.deepEqual(rows, []);
  assert.ok(line);
  assert.equal(noKey.signedIn, true);
  assert.equal(callsNoKey, 0);
});

await scenario("4.7", "AC4", "E", "Sign-in on a sandbox Worker", "sandbox key; only sandbox rows", async (note) => {
  const who = await student("sandboxsignin");
  await setCustomer(who.id, subscriber({ courses: [course(COURSE_SANDBOX, { sandbox: true }), course(COURSE_LIVE)], named: { block_chords: COURSE_LIVE }, subs: [sub(SUB_SANDBOX, { ends: now() + 30 * DAY, sandbox: true })] }));
  const browser = new Browser();
  const r = await browser.signIn(who.email, undefined, SANDBOX_WORKER);
  const calls = await rcCalls();
  const rows = await rowsOf(who.id);
  note(`sign-in ${r.status}; RevenueCat asked with the ${calls.map((c) => c.key).join(",")} key; rows ${show(rows.map((x) => `${x.env}/${x.entitlement_id}/${x.product_id}`))}; sandbox Worker check ${show(await browser.holds("all_access", SANDBOX_WORKER))}; prod Worker check ${show(await browser.holds("all_access"))}`);
  assert.deepEqual(calls.map((c) => c.key), ["sandbox"]);
  assert.deepEqual(rows.map((x) => `${x.env}/${x.entitlement_id}/${x.product_id}`), [`sandbox/all_access/${SUB_SANDBOX}`, `sandbox/block_chords/${COURSE_SANDBOX}`]);
  assert.equal((await browser.holds("all_access", SANDBOX_WORKER)).held, true);
  assert.equal((await browser.holds("all_access")).held, false);
});

await scenario("4.8", "AC4", "E", "Renewing a session or a wrong password is not a sign-in", "RevenueCat not asked", async (note) => {
  const s = await signedIn("renew");
  await resetCalls();
  s.browser.jar.delete("jj_at");
  const session = await s.browser.request("/auth/session");
  const body = await session.json();
  const renewed = s.browser.jar.has("jj_at");
  const callsRenew = (await rcCalls()).length;
  const wrong = await new Browser().signIn(s.email, "wrong password");
  const callsWrong = (await rcCalls()).length;
  note(`session renewed from the refresh token: ${show(body)}, new access cookie ${renewed}, RevenueCat asked ${callsRenew}x; wrong password: ${wrong.status} -> ${wrong.location}, signed in ${wrong.signedIn}, RevenueCat asked ${callsWrong}x`);
  assert.equal(body.signedIn, true);
  assert.equal(renewed, true);
  assert.equal(callsRenew, 0);
  assert.equal(wrong.signedIn, false);
  assert.equal(callsWrong, 0);
});

// ================================================================== AC5
let holder; // reused by 5.1-5.4, 5.11
await scenario("5.1-5.4", "AC5", "H/N", "The check answers for the signed-in account, and nobody else", "holder true; other student false; signed out false; unknown entitlement false", async (note) => {
  holder = await signedIn("holder");
  const other = await signedIn("other");
  await setCustomer(holder.id, subscriber({ courses: [course(COURSE_LIVE)], subs: [sub(SUB_LIVE, { ends: now() + 30 * DAY })] }));
  await webhook(event("INITIAL_PURCHASE", holder.id));
  await resetCalls();
  const answers = {
    holderCourse: await holder.browser.holds("block_chords"),
    holderSub: await holder.browser.holds("all_access"),
    otherCourse: await other.browser.holds("block_chords"),
    otherSub: await other.browser.holds("all_access"),
    signedOut: await new Browser().holds("block_chords"),
    unknown: await holder.browser.holds("nope"),
    empty: await holder.browser.holds(""),
    injection: await holder.browser.holds(encodeURIComponent("block_chords,all_access")),
  };
  const calls = (await rcCalls()).length;
  note(`${show(answers)}; RevenueCat asked ${calls}x`);
  assert.equal(answers.holderCourse.held, true);
  assert.equal(answers.holderSub.held, true);
  for (const key of ["otherCourse", "otherSub", "signedOut", "unknown", "empty", "injection"]) {
    assert.equal(answers[key].held, false, key);
    assert.equal(answers[key].unavailable, false, key);
  }
  assert.equal(answers.signedOut.signedIn, false);
  assert.equal(calls, 0);
});

await scenario("5.5+5.6", "AC5", "H", "Inside the period the check only reads; just past it, a renewal is found", "true without asking RevenueCat; true after asking, date moved", async (note) => {
  const s = await signedIn("renewal");
  const end = now() + 2500;
  await setCustomer(s.id, subscriber({ subs: [sub(SUB_LIVE, { ends: end })] }));
  await webhook(event("INITIAL_PURCHASE", s.id));
  await resetCalls();
  const inside = await s.browser.holds("all_access");
  const callsInside = (await rcCalls()).length;
  await sleep(3000);
  // The charge went through; the RENEWAL event has not arrived.
  const newEnd = now() + 30 * DAY;
  await setCustomer(s.id, subscriber({ subs: [sub(SUB_LIVE, { ends: newEnd, purchased: end })] }));
  const after = await s.browser.holds("all_access");
  const callsAfter = (await rcCalls()).length;
  const rows = await rowsOf(s.id);
  const again = await s.browser.holds("all_access");
  const callsAgain = (await rcCalls()).length;
  note(`inside the period ${show(inside)}, RevenueCat asked ${callsInside}x; just past the end with the renewal at RevenueCat ${show(after)}, asked ${callsAfter}x, row now ends ${rows[0]?.expires_at} (new period end ${iso(newEnd)}); next check ${show(again)}, asked ${callsAgain - callsAfter}x more`);
  assert.equal(inside.held, true);
  assert.equal(callsInside, 0);
  assert.equal(after.held, true);
  assert.equal(after.unavailable, false);
  assert.equal(callsAfter, 1);
  assert.equal(Date.parse(rows[0].expires_at), newEnd);
  assert.equal(again.held, true);
  assert.equal(callsAgain, callsAfter);
});

await scenario("5.7", "AC5", "E", "RevenueCat has not heard of the renewal yet", "held within the hour; not held after it, row removed", async (note) => {
  const s = await signedIn("unheard");
  const end = now() + 2500;
  const unheard = subscriber({ subs: [sub(SUB_LIVE, { ends: end })] });
  await setCustomer(s.id, unheard);
  await webhook(event("INITIAL_PURCHASE", s.id));
  await sleep(3000);
  await resetCalls();
  const within = await s.browser.holds("all_access");
  const rowsWithin = await rowsOf(s.id);
  const callsWithin = (await rcCalls()).length;
  // Within that hour RevenueCat learns the charge failed and says so with an event.
  await setCustomer(s.id, subscriber({ subs: [sub(SUB_LIVE, { ends: end, billing: now() })] }));
  const failed = await webhook(event("BILLING_ISSUE", s.id));
  const afterFailure = await s.browser.holds("all_access");
  const rowsAfterFailure = await rowsOf(s.id);

  // More than an hour past the end, still no word of a renewal and no cancellation.
  const t = await signedIn("unheard-late");
  const tEnd = now() + 2500;
  await setCustomer(t.id, subscriber({ subs: [sub(SUB_LIVE, { ends: tEnd })] }));
  await webhook(event("INITIAL_PURCHASE", t.id));
  await sleep(3000);
  await setCustomer(t.id, subscriber({ subs: [sub(SUB_LIVE, { ends: now() - 61 * MIN, purchased: now() - 31 * DAY })] }));
  const late = await t.browser.holds("all_access");
  const rowsLate = await rowsOf(t.id);
  // And just inside the hour.
  const u = await signedIn("unheard-59");
  const uEnd = now() + 2500;
  await setCustomer(u.id, subscriber({ subs: [sub(SUB_LIVE, { ends: uEnd })] }));
  await webhook(event("INITIAL_PURCHASE", u.id));
  await sleep(3000);
  const uPast = now() - 59 * MIN;
  await setCustomer(u.id, subscriber({ subs: [sub(SUB_LIVE, { ends: uPast, purchased: now() - 31 * DAY })] }));
  const at59 = await u.browser.holds("all_access");
  const rows59 = await rowsOf(u.id);
  note(`a few seconds past the end, RevenueCat still showing the old date: ${show(within)}, asked ${callsWithin}x, row ends ${rowsWithin[0]?.expires_at} (period end ${iso(end)}); BILLING_ISSUE event inside the hour (${failed.status}): ${show(afterFailure)}, rows ${show(rowsAfterFailure)}; RevenueCat's end date 61 min ago: ${show(late)}, rows ${show(rowsLate)}; 59 min ago: ${show(at59)}, row ends ${rows59[0]?.expires_at}`);
  assert.equal(within.held, true);
  assert.equal(callsWithin, 1);
  assert.equal(Date.parse(rowsWithin[0].expires_at), end + HOUR);
  assert.equal(afterFailure.held, false);
  assert.deepEqual(rowsAfterFailure, []);
  assert.equal(late.held, false);
  assert.equal(late.unavailable, false);
  assert.deepEqual(rowsLate, []);
  assert.equal(at59.held, true);
  assert.equal(Date.parse(rows59[0].expires_at), uPast + HOUR);
});

await scenario("5.8", "AC5", "N", "Past the end date and RevenueCat cannot be asked", "held false, unavailable true, about 3 s at most; row unchanged", async (note) => {
  const s = await signedIn("checkdown");
  const end = now() + 2500;
  await setCustomer(s.id, subscriber({ subs: [sub(SUB_LIVE, { ends: end })] }));
  await webhook(event("INITIAL_PURCHASE", s.id));
  const before = await rowsOf(s.id);
  await sleep(3000);
  await mode({ rcMode: "500" });
  const down = await s.browser.holds("all_access");
  await mode({ rcMode: "hang" });
  const hang = await s.browser.holds("all_access");
  await mode({ rcMode: "garbage" });
  const garbage = await s.browser.holds("all_access");
  await mode({ rcMode: "ok" });
  const noSecret = await s.browser.holds("all_access", { "x-qa-unset": "SUPABASE_SECRET_KEY" });
  const rows = await rowsOf(s.id);
  // Back up, with the renewal there: the next check recovers on its own.
  await setCustomer(s.id, subscriber({ subs: [sub(SUB_LIVE, { ends: now() + 30 * DAY, purchased: end })] }));
  const recovered = await s.browser.holds("all_access");
  note(`RevenueCat 503 ${show(down)}; never answering ${show(hang)}; not JSON ${show(garbage)}; secret key unset ${show(noSecret)}; row unchanged ${show(rows)}; RevenueCat back with the renewal ${show(recovered)}`);
  for (const answer of [down, hang, garbage, noSecret]) {
    assert.equal(answer.held, false);
    assert.equal(answer.unavailable, true);
  }
  assert.ok(hang.ms >= 2800 && hang.ms < 4500, `hang took ${hang.ms} ms`);
  assert.deepEqual(rows, before);
  assert.equal(recovered.held, true);
  assert.equal(recovered.unavailable, false);
});

await scenario("5.9", "AC5", "N", "Supabase's Data API cannot be asked", "held false, unavailable true", async (note) => {
  const s = await signedIn("dbdown");
  await setCustomer(s.id, subscriber({ courses: [course(COURSE_LIVE)] }));
  await webhook(event("NON_RENEWING_PURCHASE", s.id));
  const up = await s.browser.holds("block_chords");
  await mode({ restMode: "500" });
  const down = await s.browser.holds("block_chords");
  await mode({ restMode: "notarray" });
  const notArray = await s.browser.holds("block_chords");
  await normal();
  const back = await s.browser.holds("block_chords");
  note(`up ${show(up)}; Data API 503 ${show(down)}; answering an object, not a list ${show(notArray)}; back up ${show(back)}`);
  assert.equal(up.held, true);
  for (const answer of [down, notArray]) {
    assert.equal(answer.held, false);
    assert.equal(answer.unavailable, true);
  }
  assert.equal(back.held, true);
});

await scenario("5.10", "AC5", "E", "Each environment's Worker reads only its own rows", "not held across environments", async (note) => {
  const s = await signedIn("envsplit");
  await setCustomer(s.id, subscriber({ courses: [course(COURSE_SANDBOX, { sandbox: true })], subs: [sub(SUB_LIVE, { ends: now() + 30 * DAY })] }));
  await webhook(event("INITIAL_PURCHASE", s.id));
  await webhook(event("NON_RENEWING_PURCHASE", s.id, { environment: "SANDBOX" }));
  const rows = (await rowsOf(s.id)).map((x) => `${x.env}/${x.entitlement_id}`);
  const answers = {
    prod: { block_chords: (await s.browser.holds("block_chords")).held, all_access: (await s.browser.holds("all_access")).held },
    sandbox: { block_chords: (await s.browser.holds("block_chords", SANDBOX_WORKER)).held, all_access: (await s.browser.holds("all_access", SANDBOX_WORKER)).held },
  };
  note(`rows ${show(rows)}; ${show(answers)}`);
  assert.deepEqual(rows, ["production/all_access", "sandbox/block_chords"]);
  assert.deepEqual(answers, { prod: { block_chords: false, all_access: true }, sandbox: { block_chords: true, all_access: false } });
});

await scenario("5.11", "AC5", "N", "A student's own token straight at the Data API", "own rows only; every write, the RPC and the sync table refused; a visitor refused", async (note) => {
  const mallory = await signedIn("mallory");
  const api = async (pathname, { method = "GET", token, body, apikey = ANON_KEY } = {}) => {
    const headers = { apikey, "content-type": "application/json" };
    if (token) headers.authorization = `Bearer ${token}`;
    const response = await fetch(SERVICES + pathname, { method, headers, body: body ? JSON.stringify(body) : undefined });
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  const token = mallory.browser.token();
  const own = await api("/rest/v1/entitlements?select=*", { token: holder.browser.token() });
  const all = await api("/rest/v1/entitlements?select=*", { token });
  const theirs = await api(`/rest/v1/entitlements?select=*&user_id=eq.${holder.id}`, { token });
  const insert = await api("/rest/v1/entitlements", { method: "POST", token, body: { user_id: mallory.id, environment: "production", entitlement_id: "all_access" } });
  const update = await api("/rest/v1/entitlements", { method: "PATCH", token, body: {} });
  const del = await api("/rest/v1/entitlements", { method: "DELETE", token });
  const rpcBody = { p_user_id: mallory.id, p_environment: "production", p_as_of: iso(now()), p_entitlements: [{ entitlement_id: "all_access", product_id: "x", expires_at: null }] };
  const rpc = await api("/rest/v1/rpc/sync_entitlements", { method: "POST", token, body: rpcBody });
  const rpcAnon = await api("/rest/v1/rpc/sync_entitlements", { method: "POST", body: rpcBody });
  const syncs = await api("/rest/v1/entitlement_syncs", { token });
  const visitor = await api("/rest/v1/entitlements?select=*");
  const holderRows = await names(holder.id);
  const malloryRows = await rowsOf(mallory.id);
  const check = await mallory.browser.holds("all_access");
  note(`holder reads own: ${own.status}, ${own.body.length} rows, all theirs ${own.body.every((r) => r.user_id === holder.id)}; another student reads all: ${all.status} ${show(all.body)}; filters on the holder's id: ${theirs.status} ${show(theirs.body)}; insert ${insert.status} ${insert.body?.message}; update ${update.status} ${update.body?.message}; delete ${del.status} ${del.body?.message}; sync_entitlements as a student ${rpc.status} ${rpc.body?.message}; as a visitor ${rpcAnon.status} ${rpcAnon.body?.message}; entitlement_syncs ${syncs.status} ${syncs.body?.message}; visitor read ${visitor.status} ${visitor.body?.message}; holder still holds ${show(holderRows)}; the other student's rows ${show(malloryRows)}, check ${show(check)}`);
  assert.equal(own.status, 200);
  assert.equal(own.body.length, 2);
  assert.ok(own.body.every((r) => r.user_id === holder.id));
  assert.deepEqual(all.body, []);
  assert.deepEqual(theirs.body, []);
  for (const refused of [insert, update, del, rpc, rpcAnon, syncs, visitor]) {
    assert.equal(refused.status, 403);
    assert.match(refused.body.message, /permission denied/);
  }
  assert.deepEqual(holderRows, ["all_access", "block_chords"]);
  assert.deepEqual(malloryRows, []);
  assert.equal(check.held, false);
});

await scenario("5.12", "AC5", "E", "Deleting the account deletes its entitlements", "rows gone", async (note) => {
  const s = await signedIn("deleted");
  await setCustomer(s.id, subscriber({ courses: [course(COURSE_LIVE)] }));
  await webhook(event("NON_RENEWING_PURCHASE", s.id));
  const before = await rowsOf(s.id);
  await ctl("/__control/delete-user", { id: s.id });
  const db = await ctl("/__control/db");
  note(`rows before ${before.length}; after deleting the account: entitlements ${db.entitlements.filter((x) => x.user_id === s.id).length}, sync rows ${db.syncs.filter((x) => x.user_id === s.id).length}`);
  assert.equal(before.length, 1);
  assert.equal(db.entitlements.filter((x) => x.user_id === s.id).length, 0);
  assert.equal(db.syncs.filter((x) => x.user_id === s.id).length, 0);
});

// ================================================================== exploratory, outside the posted plan
await scenario("X1", "AC4", "obs", "First purchase while signed in, event lost, no sign-in since", "observation only (PR's stated limit): not held until the next sign-in", async (note) => {
  const s = await signedIn("lostfirst");
  await setCustomer(s.id, subscriber({ courses: [course(COURSE_LIVE)] }));
  const check = await s.browser.holds("block_chords");
  const calls = (await rcCalls()).length;
  await s.browser.request("/auth/sign-out", { method: "POST", form: {} });
  const again = new Browser();
  await again.signIn(s.email);
  const afterSignIn = await again.holds("block_chords");
  note(`still on the session they bought in: ${show(check)}, RevenueCat asked ${calls}x; after signing out and in: ${show(afterSignIn)}`);
  assert.equal(afterSignIn.held, true);
});

// ================================================================== the fix on bc93349: ids in capitals
// To RevenueCat an id in capitals is another customer; to Postgres it is the same account.
const ANON = "$RCAnonymousID:0123456789abcdef0123456789abcdef";
const bare = (fields) => ({ api_version: "1.0", event: { id: `evt-qa-${++eventCount}`, environment: "PRODUCTION", event_timestamp_ms: now(), store: "PADDLE", ...fields } });
// An event that names `id` in exactly one id field; every other id field is anonymous or absent.
const NAMED_IN = {
  app_user_id: (id) => bare({ type: "EXPIRATION", app_user_id: id, original_app_user_id: ANON, aliases: [ANON] }),
  original_app_user_id: (id) => bare({ type: "EXPIRATION", app_user_id: ANON, original_app_user_id: id, aliases: [ANON] }),
  aliases: (id) => bare({ type: "CANCELLATION", app_user_id: ANON, original_app_user_id: ANON, aliases: [ANON, id] }),
  transferred_from: (id) => bare({ type: "TRANSFER", transferred_from: [id], transferred_to: [ANON] }),
  transferred_to: (id) => bare({ type: "TRANSFER", transferred_from: [ANON], transferred_to: [id] }),
};
// Everything stored about one account: its rows and the time of the last answer stored for it.
async function storedFor(userId) {
  const db = await ctl("/__control/db");
  return { entitlements: db.entitlements.filter((r) => r.user_id === userId), syncs: db.syncs.filter((r) => r.user_id === userId) };
}
async function holderOfBoth(label) {
  const s = await signedIn(label);
  await setCustomer(s.id, subscriber({ courses: [course(COURSE_LIVE)], subs: [sub(SUB_LIVE, { ends: now() + 30 * DAY })] }));
  const r = await webhook(event("INITIAL_PURCHASE", s.id));
  assert.equal(r.status, 200, "harness: the purchase event was not accepted");
  assert.deepEqual(await names(s.id), ["all_access", "block_chords"], "harness: the student does not hold both");
  return s;
}
const bothHeld = async (s) => ({ block_chords: await s.browser.holds("block_chords"), all_access: await s.browser.holds("all_access") });

await scenario("1.14", "AC1/AC3/AC5", "N", "A verified event naming a holder's id in UPPER case, in each id field", "200 each; rows and last-sync time unchanged; RevenueCat not asked; both checks still held", async (note) => {
  const variants = [
    ...Object.entries(NAMED_IN).map(([where, make]) => [where, make]),
    ["every id field at once", (id) => bare({ type: "EXPIRATION", app_user_id: id, original_app_user_id: id, aliases: [id], transferred_from: [id], transferred_to: [id] })],
    ["app_user_id, SANDBOX event", (id) => { const e = NAMED_IN.app_user_id(id); e.event.environment = "SANDBOX"; return e; }],
    ["app_user_id, default event shape (id in app_user_id, original_app_user_id and aliases)", (id) => event("EXPIRATION", id)],
  ];
  for (const [where, make] of variants) {
    const s = await holderOfBoth("upper");
    const upper = s.id.toUpperCase();
    assert.notEqual(upper, s.id, "harness: the id has no letters");
    // The upper-case customer exists at RevenueCat and holds nothing: asking about it and storing the answer would empty the rows.
    await setCustomer(upper, subscriber({}));
    const before = await storedFor(s.id);
    await resetCalls();
    const r = await webhook(make(upper));
    const after = await storedFor(s.id);
    const calls = await rcCalls();
    const checks = await bothHeld(s);
    const callsAfterChecks = (await rcCalls()).length;
    note(`${where}: ${r.status} ${show(r.body)}; rows ${show(after.entitlements.map((x) => `${x.environment}/${x.entitlement_id}`))} ${show(after) === show(before) ? "unchanged (rows and last-sync time identical)" : "CHANGED"}; RevenueCat asked ${calls.length}x${calls.length ? ` about ${show(calls.map((c) => (c.id === upper ? "the upper-case customer" : c.id)))}` : ""}; checks block_chords ${show(checks.block_chords)}, all_access ${show(checks.all_access)}`);
    assert.equal(r.status, 200, where);
    assert.deepEqual(after, before, where);
    assert.equal(before.entitlements.length, 2, where);
    assert.equal(calls.length, 0, where);
    for (const answer of Object.values(checks)) {
      assert.equal(answer.held, true, where);
      assert.equal(answer.unavailable, false, where);
    }
    assert.equal(callsAfterChecks, 0, where);
  }
});

await scenario("1.15", "AC1", "N", "An upper-case customer's own purchases do not land on the student", "200; no row for the student; RevenueCat not asked; not held", async (note) => {
  const s = await signedIn("uppergrant");
  const upper = s.id.toUpperCase();
  await setCustomer(upper, subscriber({ courses: [course(COURSE_LIVE)], subs: [sub(SUB_LIVE, { ends: now() + 30 * DAY })] }));
  await resetCalls();
  const outcomes = [];
  for (const [where, make] of Object.entries(NAMED_IN)) {
    const e = make(upper);
    if (e.event.type !== "TRANSFER") e.event.type = "INITIAL_PURCHASE";
    const r = await webhook(e);
    outcomes.push(`${where} ${r.status}`);
    assert.equal(r.status, 200, where);
  }
  const rows = await rowsOf(s.id);
  const calls = (await rcCalls()).length;
  const checks = await bothHeld(s);
  note(`purchase events about the upper-case customer (who holds both at RevenueCat): ${outcomes.join(", ")}; the student's rows ${show(rows)}; RevenueCat asked ${calls}x; checks ${show(checks)}`);
  assert.deepEqual(rows, []);
  assert.equal(calls, 0);
  assert.equal(checks.block_chords.held, false);
  assert.equal(checks.all_access.held, false);
});

await scenario("1.16", "AC1/AC3", "H", "The exact lower-case id still syncs: purchase stored, refund and expiry removed", "rows stored for the lower-case id in every id field; an event naming both cases asks only about the lower-case one; refund and expiry remove the rows", async (note) => {
  // The lower-case id is acted on wherever it is named.
  const stored = [];
  for (const [where, make] of Object.entries(NAMED_IN)) {
    const s = await signedIn("lower");
    await setCustomer(s.id, subscriber({ courses: [course(COURSE_LIVE)], subs: [sub(SUB_LIVE, { ends: now() + 30 * DAY })] }));
    await resetCalls();
    const e = make(s.id);
    if (e.event.type !== "TRANSFER") e.event.type = "INITIAL_PURCHASE";
    const r = await webhook(e);
    const held = await names(s.id);
    const calls = (await rcCalls()).map((c) => c.id);
    stored.push(`${where} ${r.status} holds ${show(held)}`);
    assert.equal(r.status, 200, where);
    assert.deepEqual(held, ["all_access", "block_chords"], where);
    assert.deepEqual(calls, [s.id], where);
  }
  note(`lower-case id named in ${stored.join("; ")}`);

  const s = await holderOfBoth("lowerrefund");
  const upper = s.id.toUpperCase();
  await setCustomer(upper, subscriber({}));
  // Ignored in capitals...
  await resetCalls();
  const ignored = await webhook(event("EXPIRATION", upper));
  const afterIgnored = await names(s.id);
  assert.equal((await rcCalls()).length, 0);
  // ...an event naming both asks only about the student...
  const endKept = now() + 30 * DAY;
  await setCustomer(s.id, subscriber({ subs: [sub(SUB_LIVE, { ends: endKept })] })); // the course was refunded
  const both = await webhook(bare({ type: "CANCELLATION", cancel_reason: "CUSTOMER_SUPPORT", app_user_id: upper, original_app_user_id: upper, aliases: [upper, s.id] }));
  const callsBoth = (await rcCalls()).map((c) => c.id);
  const afterRefund = await rowsOf(s.id);
  const courseCheck = await s.browser.holds("block_chords");
  const subCheck = await s.browser.holds("all_access");
  // ...and the lower-case expiry removes the subscription.
  await setCustomer(s.id, subscriber({ subs: [sub(SUB_LIVE, { ends: now() - 2000, unsub: now() - 5 * DAY, purchased: now() - 30 * DAY })] }));
  const expiry = await webhook(event("EXPIRATION", s.id, { expiration_reason: "UNSUBSCRIBE" }));
  const afterExpiry = await rowsOf(s.id);
  const subAfter = await s.browser.holds("all_access");
  note(`holder of both: upper-case EXPIRATION ${ignored.status}, still holds ${show(afterIgnored)}; course refunded, CANCELLATION naming the upper-case id and the lower-case one ${both.status}, RevenueCat asked about ${show(callsBoth.map((id) => (id === s.id ? "the lower-case id" : id === upper ? "the upper-case customer" : id)))}, rows ${show(afterRefund.map((x) => x.entitlement_id))}, block_chords ${show(courseCheck)}, all_access ${show(subCheck)}; lower-case EXPIRATION ${expiry.status}, rows ${show(afterExpiry)}, all_access ${show(subAfter)}`);
  assert.equal(ignored.status, 200);
  assert.deepEqual(afterIgnored, ["all_access", "block_chords"]);
  assert.equal(both.status, 200);
  assert.deepEqual(callsBoth, [s.id]);
  assert.deepEqual(afterRefund.map((x) => x.entitlement_id), ["all_access"]);
  assert.equal(Date.parse(afterRefund[0].expires_at), endKept);
  assert.equal(courseCheck.held, false);
  assert.equal(subCheck.held, true);
  assert.equal(expiry.status, 200);
  assert.deepEqual(afterExpiry, []);
  assert.equal(subAfter.held, false);
  assert.equal(subAfter.unavailable, false);
});

await scenario("1.17", "AC1/AC3/AC5", "N", "A verified event naming a holder's id in mixed case", "200 each; rows and last-sync time unchanged; RevenueCat not asked; both checks still held", async (note) => {
  const oneLetter = (id) => id.replace(/[a-f]/, (c) => c.toUpperCase());
  const alternate = (id) => { let n = 0; return id.replace(/[a-f]/g, (c) => (n++ % 2 ? c : c.toUpperCase())); };
  const lastGroup = (id) => id.slice(0, 24) + id.slice(24).toUpperCase();
  const variants = [
    ["one letter in capitals, app_user_id", oneLetter, "app_user_id"],
    ["every other letter in capitals, app_user_id", alternate, "app_user_id"],
    ["last group in capitals, original_app_user_id", lastGroup, "original_app_user_id"],
    ["one letter in capitals, aliases", oneLetter, "aliases"],
    ["every other letter in capitals, transferred_from", alternate, "transferred_from"],
    ["one letter in capitals, transferred_to", oneLetter, "transferred_to"],
  ];
  for (const [label, mix, where] of variants) {
    let s;
    for (let tries = 0; tries < 5; tries++) {
      s = await holderOfBoth("mixedcase");
      if (mix(s.id) !== s.id) break; // lastGroup needs a letter in the last group
    }
    const mixed = mix(s.id);
    assert.notEqual(mixed, s.id, "harness: no letter to capitalise");
    assert.equal(mixed.toLowerCase(), s.id);
    await setCustomer(mixed, subscriber({}));
    const before = await storedFor(s.id);
    await resetCalls();
    const r = await webhook(NAMED_IN[where](mixed));
    const after = await storedFor(s.id);
    const calls = await rcCalls();
    const checks = await bothHeld(s);
    note(`${label}: ${r.status}; rows ${show(after) === show(before) ? "unchanged" : "CHANGED"} ${show(after.entitlements.map((x) => x.entitlement_id))}; RevenueCat asked ${calls.length}x; checks block_chords held ${checks.block_chords.held}, all_access held ${checks.all_access.held}`);
    assert.equal(r.status, 200, label);
    assert.deepEqual(after, before, label);
    assert.equal(calls.length, 0, label);
    assert.equal(checks.block_chords.held, true, label);
    assert.equal(checks.all_access.held, true, label);
    assert.equal((await rcCalls()).length, 0, label);
  }
});

// ================================================================== around the earlier plan
await scenario("3.11", "AC3", "N", "A refund or expiry event without the right secret removes nothing", "401 each; rows unchanged; RevenueCat not asked; still held; the same event with the secret then removes them", async (note) => {
  const s = await holderOfBoth("forgedrefund");
  await setCustomer(s.id, subscriber({})); // RevenueCat would say: holds nothing
  const before = await storedFor(s.id);
  await resetCalls();
  const e = event("CANCELLATION", s.id, { cancel_reason: "CUSTOMER_SUPPORT" });
  const wrong = await webhook(e, { authorization: "not-the-secret" });
  const missing = await webhook(event("EXPIRATION", s.id), { authorization: null });
  const nearMiss = await webhook(e, { authorization: SECRET.slice(0, -1) });
  const unset = await webhook(e, { headers: { "x-qa-unset": "REVENUECAT_WEBHOOK_SECRET" } });
  const after = await storedFor(s.id);
  const calls = (await rcCalls()).length;
  const checks = await bothHeld(s);
  const real = await webhook(e);
  const rowsReal = await rowsOf(s.id);
  note(`wrong secret ${wrong.status}; no header ${missing.status}; secret one character short ${nearMiss.status}; secret unset on the Worker ${unset.status}; rows ${show(after) === show(before) ? "unchanged" : "CHANGED"} ${show(after.entitlements.map((x) => x.entitlement_id))}; RevenueCat asked ${calls}x; checks ${show(checks)}; the same event with the secret ${real.status}, rows ${show(rowsReal)}`);
  assert.deepEqual([wrong.status, missing.status, nearMiss.status, unset.status], [401, 401, 401, 503]);
  assert.deepEqual(after, before);
  assert.equal(calls, 0);
  assert.equal(checks.block_chords.held, true);
  assert.equal(checks.all_access.held, true);
  assert.equal(real.status, 200);
  assert.deepEqual(rowsReal, []);
});

await scenario("3.12", "AC3", "E", "The purchase event delivered again after the refund", "200; rows stay removed; not held", async (note) => {
  const s = await signedIn("redeliver");
  await setCustomer(s.id, subscriber({ courses: [course(COURSE_LIVE)], subs: [sub(SUB_LIVE, { ends: now() + 30 * DAY })] }));
  const purchase = event("INITIAL_PURCHASE", s.id, { product_id: SUB_LIVE, entitlement_ids: ["all_access", "block_chords"], expiration_at_ms: now() + 30 * DAY });
  const first = await webhook(purchase);
  const held = await names(s.id);
  await setCustomer(s.id, subscriber({ subs: [sub(SUB_LIVE, { ends: now() - 500, refunded: now() - 500, unsub: now() - 500 })] }));
  const refund = await webhook(event("CANCELLATION", s.id, { cancel_reason: "CUSTOMER_SUPPORT" }));
  const afterRefund = await rowsOf(s.id);
  // RevenueCat retries the old purchase event, twice, and a RENEWAL from before the refund turns up late.
  const again = await webhook(purchase);
  const again2 = await webhook(purchase);
  const lateRenewal = await webhook(event("RENEWAL", s.id, { event_timestamp_ms: now() - DAY, product_id: SUB_LIVE }));
  const rows = await rowsOf(s.id);
  const checks = await bothHeld(s);
  note(`purchase ${first.status}, holds ${show(held)}; refund of both ${refund.status}, rows ${show(afterRefund)}; purchase event again ${again.status}, ${again2.status}; an older RENEWAL late ${lateRenewal.status}; rows ${show(rows)}; checks ${show(checks)}`);
  assert.deepEqual(held, ["all_access", "block_chords"]);
  assert.deepEqual(afterRefund, []);
  assert.deepEqual([again.status, again2.status, lateRenewal.status], [200, 200, 200]);
  assert.deepEqual(rows, []);
  assert.equal(checks.block_chords.held, false);
  assert.equal(checks.all_access.held, false);
});

// ------------------------------------------------------------------ last: kills every access token
await scenario("5.3b", "AC5", "N", "An access token that no longer works", "held false, unavailable false", async (note) => {
  const s = await signedIn("expired");
  await setCustomer(s.id, subscriber({ courses: [course(COURSE_LIVE)] }));
  await webhook(event("NON_RENEWING_PURCHASE", s.id));
  const valid = await s.browser.holds("block_chords");
  await ctl("/__control/expire-access-tokens", {});
  s.browser.jar.delete("jj_rt");
  const expired = await s.browser.holds("block_chords");
  const forged = new Browser();
  forged.jar.set("jj_at", "made-up-token");
  const madeUp = await forged.holds("block_chords");
  note(`valid session ${show(valid)}; the same cookie once the token is dead ${show(expired)}; a made-up token ${show(madeUp)}`);
  assert.equal(valid.held, true);
  for (const answer of [expired, madeUp]) {
    assert.equal(answer.held, false);
    assert.equal(answer.unavailable, false);
    assert.equal(answer.signedIn, false);
  }
});

// ------------------------------------------------------------------ write-up
const counted = results.filter((r) => !r.id.startsWith("X"));
const summary = {
  testedSha: process.argv[3],
  ranAt: new Date().toISOString(),
  totals: { pass: counted.filter((r) => r.verdict === "pass").length, fail: counted.filter((r) => r.verdict === "fail").length },
  results,
};
writeFileSync(path.join(OUT, "results.json"), JSON.stringify(summary, null, 2));
const md = [
  `# QA run: jazzjamweb#89, PR #204`,
  ``,
  `Tested SHA: ${summary.testedSha}`,
  `Run at: ${summary.ranAt}`,
  `Driven over HTTP against the PR's Worker on 127.0.0.1:8081 and local stand-ins on 127.0.0.1:8082.`,
  ``,
  ...results.flatMap((r) => [
    `## ${r.id} (${r.ac}, ${r.category}): ${r.title}: ${r.verdict.toUpperCase()}`,
    ``,
    `Expected: ${r.expected}`,
    ``,
    ...r.observed.map((o) => `Observed: ${o}`),
    ...(r.failure ? [``, "```", r.failure, "```"] : []),
    ``,
  ]),
].join("\n");
writeFileSync(path.join(OUT, "results.md"), md);
process.stdout.write(`\n${summary.totals.pass} pass / ${summary.totals.fail} fail (planned scenarios; X* are observations)\n`);
