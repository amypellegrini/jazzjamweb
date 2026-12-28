// Sign-off demo for amypellegrini/jazzjamweb#89 (PR #204). Throwaway; lives outside the worktree.
//
// Each command does ONE thing and prints exactly what was sent and what came back.
// The Worker on 127.0.0.1:8081 is the PR's own code. RevenueCat and Supabase Auth on
// 127.0.0.1:8082 are local stand-ins; the entitlements table is a real Postgres with the
// PR's migration applied. Nothing leaves this machine.
//
//   node demo.mjs new-student                 a fresh account that has bought nothing
//   node demo.mjs sign-in | sign-out          through the Worker's own /auth routes
//   node demo.mjs paddle buy course           what Paddle/RevenueCat would now say about the student
//   node demo.mjs paddle buy subscription       (stand-in state only: the Worker is told nothing)
//   node demo.mjs paddle refund course|subscription
//   node demo.mjs paddle expire subscription
//   node demo.mjs paddle show                 the stand-in RevenueCat's answer for the student
//   node demo.mjs webhook <TYPE> [--no-secret] [--wrong-secret]
//                                             POST a RevenueCat event to the Worker
//   node demo.mjs rows                        the student's rows in public.entitlements
//   node demo.mjs check <entitlement>         the Worker's holdsEntitlement() for the signed-in student
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WORKER = "http://127.0.0.1:8081";
const SERVICES = "http://127.0.0.1:8082";
const SECRET = "qa-webhook-secret-local-only";
const COURSE = "pri_01mapjdfbhmw8htjkpx5pptttq"; // live Block Chords course product (docs/billing-setup.md)
const SUBSCRIPTION = "pri_01mapjmmrdc7cfbqxadj07pb45"; // live all-access subscription product
const PASSWORD = "correct horse";
const DAY = 24 * 60 * 60 * 1000;
const STATE_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), "demo-state.json");

const state = existsSync(STATE_FILE) ? JSON.parse(readFileSync(STATE_FILE, "utf8")) : { count: 0 };
const save = () => writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
const iso = (ms) => new Date(ms).toISOString();
const say = (label, value) => console.log(`${label}\n${typeof value === "string" ? value : JSON.stringify(value, null, 2)}\n`);

function needStudent() {
  if (!state.student) {
    console.error("No student yet. Run: node demo.mjs new-student");
    process.exit(1);
  }
  return state.student;
}

async function ctl(pathname, body) {
  const response = await fetch(SERVICES + pathname, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return response.json();
}

// What RevenueCat's customer read returns for the student, built from state.purchases.
function subscriber() {
  const p = state.purchases ?? {};
  const out = { entitlements: {}, subscriptions: {}, non_subscriptions: {}, original_app_user_id: state.student.id };
  if (p.course) {
    out.non_subscriptions[COURSE] = [{ id: "otp_demo", is_sandbox: false, purchase_date: p.course.purchased, store: "paddle", store_transaction_id: "txn_course_demo" }];
    out.entitlements.block_chords = { expires_date: null, grace_period_expires_date: null, product_identifier: COURSE, purchase_date: p.course.purchased };
  }
  if (p.subscription) {
    const s = p.subscription;
    out.subscriptions[SUBSCRIPTION] = {
      auto_resume_date: null,
      billing_issues_detected_at: null,
      expires_date: s.ends,
      grace_period_expires_date: null,
      is_sandbox: false,
      original_purchase_date: s.purchased,
      ownership_type: "PURCHASED",
      period_type: "normal",
      purchase_date: s.purchased,
      refunded_at: s.refunded ?? null,
      store: "paddle",
      store_transaction_id: "txn_sub_demo",
      unsubscribe_detected_at: s.unsubscribed ?? null,
    };
    out.entitlements.all_access = { expires_date: s.ends, grace_period_expires_date: null, product_identifier: SUBSCRIPTION, purchase_date: s.purchased };
  }
  return out;
}
async function pushCustomer() {
  await ctl("/__control/customer", { id: state.student.id, subscriber: subscriber() });
}

const cookieHeader = () => Object.entries(state.cookies ?? {}).map(([k, v]) => `${k}=${v}`).join("; ");
function storeCookies(response) {
  state.cookies ??= {};
  for (const line of response.headers.getSetCookie()) {
    const [pair, ...attrs] = line.split(";").map((part) => part.trim());
    const name = pair.slice(0, pair.indexOf("="));
    const maxAge = attrs.find((a) => a.toLowerCase().startsWith("max-age="));
    if (maxAge && Number(maxAge.split("=")[1]) <= 0) delete state.cookies[name];
    else state.cookies[name] = pair.slice(pair.indexOf("=") + 1);
  }
}
async function form(pathname, fields) {
  const response = await fetch(WORKER + pathname, {
    method: "POST",
    redirect: "manual",
    headers: { cookie: cookieHeader(), origin: WORKER, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields),
  });
  storeCookies(response);
  return response;
}

const [command, ...args] = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const words = args.filter((a) => !a.startsWith("--"));

switch (command) {
  case "new-student": {
    const email = `demo-student-${++state.count}-${Date.now() % 100000}@example.com`;
    const { id } = await ctl("/__control/user", { email, password: PASSWORD });
    state.student = { id, email };
    state.purchases = {};
    state.cookies = {};
    save();
    say("New account in the stand-in Supabase Auth (signed out, nothing bought):", state.student);
    break;
  }
  case "sign-in": {
    const student = needStudent();
    const response = await form("/auth/sign-in", { email: student.email, password: PASSWORD });
    save();
    say(`POST ${WORKER}/auth/sign-in  (email ${student.email})`, `-> HTTP ${response.status}, location: ${response.headers.get("location")}\n-> signed in: ${Boolean(state.cookies.jj_at)}`);
    break;
  }
  case "sign-out": {
    needStudent();
    const response = await form("/auth/sign-out", {});
    save();
    say(`POST ${WORKER}/auth/sign-out`, `-> HTTP ${response.status}\n-> signed in: ${Boolean(state.cookies.jj_at)}`);
    break;
  }
  case "paddle": {
    needStudent();
    const [action, what] = words;
    state.purchases ??= {};
    const now = Date.now();
    if (action === "buy" && what === "course") state.purchases.course = { purchased: iso(now) };
    else if (action === "buy" && what === "subscription") state.purchases.subscription = { purchased: iso(now), ends: iso(now + 30 * DAY) };
    else if (action === "refund" && what === "course") delete state.purchases.course; // assumption: RevenueCat drops a refunded one-time purchase
    else if (action === "refund" && what === "subscription" && state.purchases.subscription)
      Object.assign(state.purchases.subscription, { ends: iso(now - 1000), refunded: iso(now - 1000), unsubscribed: iso(now - 1000) });
    else if (action === "expire" && what === "subscription" && state.purchases.subscription)
      Object.assign(state.purchases.subscription, { ends: iso(now - 1000), unsubscribed: iso(now - 5 * DAY), purchased: iso(now - 30 * DAY) });
    else if (action !== "show") {
      console.error("Usage: paddle buy|refund course|subscription, paddle expire subscription, paddle show");
      process.exit(1);
    }
    save();
    await pushCustomer();
    say(`Stand-in RevenueCat now answers this for customer ${state.student.id}\n(the Worker has NOT been told anything):`, subscriber());
    break;
  }
  case "webhook": {
    const student = needStudent();
    const type = words[0] ?? "INITIAL_PURCHASE";
    const body = {
      api_version: "1.0",
      event: {
        id: `evt-demo-${Date.now()}`,
        type,
        app_user_id: student.id,
        original_app_user_id: student.id,
        aliases: [student.id],
        environment: "PRODUCTION",
        event_timestamp_ms: Date.now(),
        store: "PADDLE",
      },
    };
    const headers = { "content-type": "application/json" };
    if (flags.has("--wrong-secret")) headers.authorization = "not-the-secret";
    else if (!flags.has("--no-secret")) headers.authorization = SECRET;
    const response = await fetch(`${WORKER}/webhooks/revenuecat`, { method: "POST", headers, body: JSON.stringify(body) });
    say(
      `POST ${WORKER}/webhooks/revenuecat   Authorization: ${flags.has("--no-secret") ? "(none)" : flags.has("--wrong-secret") ? "(wrong)" : "(the webhook secret)"}`,
      body,
    );
    say(`-> HTTP ${response.status}`, (await response.text()) || "(empty body)");
    break;
  }
  case "rows": {
    const student = needStudent();
    const { entitlements } = await ctl("/__control/db");
    const mine = entitlements.filter((row) => row.user_id === student.id);
    say(`public.entitlements where user_id = ${student.id}   (${mine.length} row${mine.length === 1 ? "" : "s"})`, mine.length ? mine : "(no rows)");
    break;
  }
  case "check": {
    needStudent();
    const entitlement = words[0];
    if (!entitlement) {
      console.error("Usage: check block_chords | check all_access");
      process.exit(1);
    }
    const response = await fetch(`${WORKER}/__qa/holds?entitlement=${entitlement}`, { headers: { cookie: cookieHeader() } });
    say(`holdsEntitlement(…, "${entitlement}") for the browser's current session:`, await response.json());
    break;
  }
  default:
    console.error(readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").filter((l) => l.startsWith("//   node")).map((l) => l.slice(5)).join("\n"));
    process.exit(1);
}
