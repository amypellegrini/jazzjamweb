// QA exploration for amypellegrini/jazzjamweb#98, run against the QA worktree's own servers.
// Usage: node qa.mjs <worktree> <outDir>
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [worktree, outDir] = process.argv.slice(2);
const require = createRequire(join(worktree, "package.json"));
const { chromium } = require("@playwright/test");

const SITE = "http://localhost:8081";
const AUTH = "http://localhost:8791";
const FAKE = `${AUTH}/__fake-supabase`;
const BUY = "/courses/block-chords/buy/";
const SDK = "/assets/vendor/revenuecat/purchases.es.js";
mkdirSync(outDir, { recursive: true });

const results = [];
const record = (id, verdict, observed) => {
  results.push({ id, verdict, observed });
  console.log(`${verdict.toUpperCase().padEnd(5)} ${id} — ${observed}`);
};
const shot = (page, name, opts = {}) => page.screenshot({ path: join(outDir, `98-${name}.png`), ...opts });

const browser = await chromium.launch({ args: ["--host-resolver-rules=MAP plausible.io ~NOTFOUND"] });

let n = 0;
async function fresh({ signedIn = false, stand = null, viewport = { width: 1280, height: 900 } } = {}) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const outside = [];
  await page.route(/https:\/\/[^/]*(revenuecat|paddle)\.com\//, (route) => {
    outside.push(route.request().url());
    return route.abort();
  });
  const sdkRequests = [];
  page.on("request", (r) => new URL(r.url()).pathname === SDK && sdkRequests.push(r.url()));
  const consoleErrors = [];
  page.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));
  let user = null;
  if (signedIn) {
    const email = `qa98-${Date.now()}-${++n}@example.com`;
    const session = await (await context.request.post(`${FAKE}/__control/sessions`, { data: { email } })).json();
    await context.addCookies([
      { name: "jj_at", value: session.access_token, url: AUTH, httpOnly: true, secure: true, sameSite: "Lax" },
      { name: "jj_rt", value: session.refresh_token, url: AUTH, httpOnly: true, secure: true, sameSite: "Lax" },
    ]);
    user = { email, id: session.user.id };
  }
  if (stand) await standIn(page, stand);
  return { context, page, user, outside, sdkRequests, consoleErrors };
}

// A stand-in for the RevenueCat SDK, written for this QA run. purchase() draws a labelled
// box and stays open until the script calls window.__finish(how).
async function standIn(page, stand) {
  await page.addInitScript((stand) => {
    window.__stand = stand;
    window.__held = [...(stand.held ?? [])];
    window.__checkouts = [];
    window.__asked = 0;
    window.__gate = stand.infoWaits ? new Promise((r) => (window.__answer = r)) : Promise.resolve();
  }, stand);
  await page.route(`**${SDK}`, (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `
      const GRANTS = { "block_chords/$rc_lifetime": "block_chords", "all-access/$rc_monthly": "all_access" };
      const info = () => ({ entitlements: { active: Object.fromEntries(window.__held.map((id) => [id, { identifier: id, isSandbox: true }])) } });
      const pkg = (offering, identifier) => ({ identifier, offering });
      export const Purchases = { configure(config) { return {
        getAppUserId: () => config.appUserId, isAnonymous: () => false, isSandbox: () => true,
        getCustomerInfo: async () => { window.__asked++; await window.__gate; if (window.__stand.infoFails) throw new Error("RevenueCat is down"); return info(); },
        getOfferings: async () => ({ current: { identifier: "default", availablePackages: [pkg("default", "$rc_annual")] },
          all: { block_chords: { identifier: "block_chords", availablePackages: [pkg("block_chords", "$rc_lifetime")] },
                 "all-access": { identifier: "all-access", availablePackages: [pkg("all-access", "$rc_monthly")] } } }),
        purchase: ({ rcPackage, customerEmail }) => new Promise((resolve, reject) => {
          window.__checkouts.push({ offering: rcPackage.offering, package: rcPackage.identifier, appUserId: config.appUserId, customerEmail });
          const box = document.createElement("div");
          box.setAttribute("data-standin-checkout", "");
          box.style.cssText = "position:fixed;inset:10% 20%;z-index:99999;background:#fff;border:4px dashed #c00;padding:24px;font:16px sans-serif;color:#000";
          box.textContent = "QA STAND-IN CHECKOUT (not RevenueCat or Paddle) — offering " + rcPackage.offering + ", package " + rcPackage.identifier + ", buyer " + customerEmail;
          document.body.append(box);
          window.__finish = (how) => {
            box.remove();
            if (how === "cancel") return reject(Object.assign(new Error("cancelled"), { errorCode: 1 }));
            const givesUp = Object.assign(new Error("Max attempts reached trying to get successful purchase status"), { errorCode: 0 });
            if (how === "unconfirmed") return reject(givesUp);
            window.__held.push(GRANTS[rcPackage.offering + "/" + rcPackage.identifier]);
            if (how === "landed") return reject(givesUp);
            resolve({ customerInfo: info() });
          };
        }),
      }; } };`,
    }),
  );
}

const checkouts = (page) => page.evaluate(() => window.__checkouts ?? []);
const btn = (page, id) => page.locator(`[data-buy-plan="${id}"]`);
const state = (page) =>
  page.evaluate(() => {
    const vis = (el) => !!el && !el.hidden && getComputedStyle(el).display !== "none";
    const owned = document.querySelector("[data-buy-owned]");
    const status = document.querySelector("[data-buy-status]");
    return {
      owned: vis(owned) ? owned.innerText.replace(/\s+/g, " ").trim() : null,
      ownedLink: vis(owned) ? owned.querySelector("a")?.getAttribute("href") : null,
      status: vis(status) ? status.innerText.trim() : null,
      buttons: Object.fromEntries(
        [...document.querySelectorAll("[data-buy-plan]")].map((b) => [
          b.dataset.buyPlan,
          !vis(b) ? "hidden" : b.disabled ? "disabled" : "enabled",
        ]),
      ),
      url: location.pathname + location.search + location.hash,
    };
  });
const waitFor = async (fn, ms = 8000) => {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    try {
      last = await fn();
      if (last) return last;
    } catch (e) {
      last = null;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  return last;
};
const settle = (page) => page.waitForLoadState("networkidle");
const j = (v) => JSON.stringify(v);

async function scenario(id, fn) {
  if (process.env.ONLY && !id.startsWith(process.env.ONLY)) return;
  try {
    await fn();
  } catch (error) {
    record(id, "fail", `script error: ${String(error.message).split("\n")[0]}`);
  }
}

// ---------- AC5
for (const [w, h] of [[1280, 900], [375, 812]]) {
  await scenario(`AC5-1@${w}`, async () => {
    const { page, context, sdkRequests } = await fresh({ viewport: { width: w, height: h } });
    await page.goto(AUTH + BUY);
    await settle(page);
    const text = await page.evaluate(() => document.body.innerText);
    const s = await state(page);
    const labels = await page.locator("[data-buy-plan]").evaluateAll((bs) => bs.map((b) => b.innerText.trim() + "|" + b.textContent.replace(/\s+/g, " ").trim()));
    const note = /Payment is taken by Paddle/.test(text) && /sign in/i.test(text);
    const bad = /coming soon/i.test(text) || /not (yet )?open/i.test(text);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    await shot(page, `AC5-1-buy-page-signed-out-${w}`, { fullPage: true });
    await page.locator("#plans").scrollIntoViewIfNeeded();
    await shot(page, `AC5-1-plans-signed-out-${w}`);
    const ok = !bad && note && s.buttons.lifetime === "enabled" && s.buttons.monthly === "enabled" && labels.every((l) => /Buy now/.test(l)) && !overflow;
    record(`AC5-1@${w}`, ok ? "pass" : "fail", `comingSoon/notOpen=${bad}; note=${note}; buttons=${j(s.buttons)}; labels=${j(labels)}; horizontal overflow=${overflow}; SDK requested=${sdkRequests.length}`);
    await context.close();
  });
}

// ---------- AC2 / AC1 happy, per plan
const SELLS = { lifetime: ["block_chords", "$rc_lifetime", "block_chords"], monthly: ["all-access", "$rc_monthly", "all_access"] };
for (const [i, id] of Object.keys(SELLS).entries()) {
  await scenario(`AC2-${i + 1}`, async () => {
    const { page, context, user, outside } = await fresh({ signedIn: true, stand: {} });
    await page.goto(AUTH + BUY);
    await settle(page);
    await btn(page, id).scrollIntoViewIfNeeded();
    await shot(page, `AC2-${i + 1}-${id}-before`);
    await btn(page, id).click();
    await waitFor(async () => (await checkouts(page)).length === 1);
    const c = await checkouts(page);
    const open = await state(page);
    await shot(page, `AC2-${i + 1}-${id}-checkout-open-standin`);
    const want = { offering: SELLS[id][0], package: SELLS[id][1], appUserId: user.id, customerEmail: user.email };
    record(`AC2-${i + 1}`, j(c) === j([want]) && open.buttons.lifetime === "disabled" && open.buttons.monthly === "disabled" ? "pass" : "fail",
      `checkouts=${j(c)}; expected ${j(want)}; buttons while open=${j(open.buttons)}`);

    // AC2-4: one at a time
    if (id === "lifetime") {
      await page.evaluate(() => document.querySelectorAll("[data-buy-plan]").forEach((b) => { b.click(); b.dispatchEvent(new MouseEvent("click", { bubbles: true })); }));
      await page.waitForTimeout(800);
      const c2 = await checkouts(page);
      record("AC2-4", c2.length === 1 ? "pass" : "fail", `after scripted clicks on both (disabled) buttons with a checkout open: ${c2.length} checkout(s); buttons=${j((await state(page)).buttons)}`);
    }

    // AC1 happy: pay
    await page.evaluate(() => window.__finish("pay"));
    await waitFor(async () => (await state(page)).owned);
    const paid = await state(page);
    await page.locator("[data-buy-owned]").scrollIntoViewIfNeeded();
    await shot(page, `AC1-${i + 1}-${id}-after-payment-standin`);
    await page.addInitScript((g) => { window.__held = [g]; }, SELLS[id][2]);
    await page.reload();
    await waitFor(async () => (await state(page)).owned);
    const back = await state(page);
    await shot(page, `AC1-${i + 1}-${id}-reload-owned-standin`);
    const ok = /^Thank you: your payment is complete/.test(paid.owned ?? "") && paid.ownedLink === "/courses/block-chords/" && Object.values(paid.buttons).every((b) => b === "hidden") &&
      /^You already have this course/.test(back.owned ?? "") && Object.values(back.buttons).every((b) => b === "hidden") && (await checkouts(page)).length === 0;
    record(`AC1-${i + 1}`, ok ? "pass" : "fail", `after pay: owned="${paid.owned}", link=${paid.ownedLink}, buttons=${j(paid.buttons)}; after reload: owned="${back.owned}", buttons=${j(back.buttons)}; requests to RevenueCat/Paddle=${outside.length}`);
    await context.close();
  });
}

// ---------- AC1-3 unconfirmed, then lands
await scenario("AC1-3", async () => {
  const { page, context } = await fresh({ signedIn: true, stand: {} });
  await page.goto(AUTH + BUY);
  await settle(page);
  await btn(page, "lifetime").click();
  await waitFor(async () => (await checkouts(page)).length === 1);
  await page.evaluate(() => window.__finish("unconfirmed"));
  await waitFor(async () => (await state(page)).status);
  const s = await state(page);
  await page.locator("[data-buy-status]").scrollIntoViewIfNeeded();
  await shot(page, "AC1-3-unconfirmed-standin");
  // pressing again must not sell
  await page.evaluate(() => document.querySelectorAll("[data-buy-plan]").forEach((b) => b.click()));
  await page.waitForTimeout(500);
  const stillOne = (await checkouts(page)).length;
  await page.evaluate(() => window.__held.push("block_chords"));
  await waitFor(async () => (await state(page)).owned, 20000);
  const landed = await state(page);
  await shot(page, "AC1-3-unconfirmed-then-landed-standin");
  const ok = /couldn't confirm/.test(s.status ?? "") && /support@jazzjam\.app/.test(s.status) && !/not been charged/.test(s.status) && !/try again/i.test(s.status) &&
    s.buttons.lifetime === "disabled" && s.buttons.monthly === "disabled" && stillOne === 1 && /^Thank you/.test(landed.owned ?? "") && landed.status === null;
  record("AC1-3", ok ? "pass" : "fail", `status="${s.status}"; buttons=${j(s.buttons)}; checkouts after pressing again=${stillOne}; once landed: owned="${landed.owned}", status=${landed.status}, buttons=${j(landed.buttons)}`);
  await context.close();
});

await scenario("AC1-4", async () => {
  const { page, context } = await fresh({ signedIn: true, stand: {} });
  await page.goto(AUTH + BUY);
  await settle(page);
  await btn(page, "monthly").click();
  await waitFor(async () => (await checkouts(page)).length === 1);
  await page.evaluate(() => window.__finish("landed"));
  await waitFor(async () => (await state(page)).owned);
  const s = await state(page);
  record("AC1-4", /^Thank you/.test(s.owned ?? "") && s.status === null && Object.values(s.buttons).every((b) => b === "hidden") ? "pass" : "fail", `owned="${s.owned}", status=${s.status}, buttons=${j(s.buttons)}`);
  await context.close();
});

await scenario("AC1-5", async () => {
  const { page, context, consoleErrors } = await fresh({ signedIn: true, stand: {} });
  await page.goto(AUTH + BUY);
  await settle(page);
  await btn(page, "monthly").click();
  await waitFor(async () => (await checkouts(page)).length === 1);
  await page.evaluate(() => window.__finish("cancel"));
  await waitFor(async () => (await state(page)).buttons.monthly === "enabled");
  const s = await state(page);
  await page.locator("#plans").scrollIntoViewIfNeeded();
  await shot(page, "AC1-5-cancelled-standin");
  // and a second attempt works after cancelling
  await btn(page, "lifetime").click();
  await waitFor(async () => (await checkouts(page)).length === 2);
  const c = await checkouts(page);
  record("AC1-5", s.owned === null && s.status === null && s.buttons.lifetime === "enabled" && s.buttons.monthly === "enabled" && c.length === 2 && c[1].package === "$rc_lifetime" ? "pass" : "fail",
    `after cancel: owned=${s.owned}, status=${s.status}, buttons=${j(s.buttons)}; a later press opens a new checkout (${c.length} in all, second=${c[1]?.package}); console errors=${consoleErrors.length}`);
  await context.close();
});

// ---------- AC2-3 keyboard
await scenario("AC2-3", async () => {
  const { page, context } = await fresh({ signedIn: true, stand: {} });
  await page.goto(AUTH + BUY);
  await settle(page);
  await btn(page, "monthly").focus();
  await page.keyboard.press("Enter");
  await waitFor(async () => (await checkouts(page)).length === 1);
  const c = await checkouts(page);
  record("AC2-3", c.length === 1 && c[0].package === "$rc_monthly" ? "pass" : "fail", `Enter on the focused Monthly button: checkouts=${j(c.map((x) => x.package))}`);
  await context.close();
});

// ---------- AC2-5 failure before checkout: Worker 503 on press
await scenario("AC2-5", async () => {
  const { page, context } = await fresh({ signedIn: true, stand: {} });
  await page.goto(AUTH + BUY);
  await settle(page);
  await page.route("**/billing/config", (route) => route.fulfill({ status: 503, json: { error: "unavailable" } }));
  await btn(page, "lifetime").click();
  await waitFor(async () => (await state(page)).status);
  const s = await state(page);
  await page.locator("[data-buy-status]").scrollIntoViewIfNeeded();
  await shot(page, "AC2-5-failed-before-checkout");
  const first = (await checkouts(page)).length;
  // recovery: Worker back, press again
  await page.unroute("**/billing/config");
  await btn(page, "lifetime").click();
  await waitFor(async () => (await checkouts(page)).length === 1);
  const after = await state(page);
  const ok = /couldn't open the checkout, and you have not been charged/.test(s.status ?? "") && first === 0 && s.buttons.lifetime === "enabled" && s.buttons.monthly === "enabled" && (await checkouts(page)).length === 1 && after.status === null;
  record("AC2-5", ok ? "pass" : "fail", `status="${s.status}"; checkouts=${first}; buttons=${j(s.buttons)}; pressing again once the Worker answers: ${(await checkouts(page)).length} checkout, status cleared=${after.status === null}`);
  await context.close();
});

await scenario("AC2-6", async () => {
  const { page, context } = await fresh({ signedIn: true, stand: { infoFails: true } });
  await page.goto(AUTH + BUY);
  await settle(page);
  await btn(page, "lifetime").click();
  await waitFor(async () => (await state(page)).status);
  const s = await state(page);
  const ok = /you have not been charged/.test(s.status ?? "") && /support@jazzjam\.app/.test(s.status) && (await checkouts(page)).length === 0 && s.buttons.lifetime === "enabled" && s.buttons.monthly === "enabled";
  record("AC2-6", ok ? "pass" : "fail", `status="${s.status}"; checkouts=${(await checkouts(page)).length}; buttons=${j(s.buttons)}`);
  await context.close();
});

// ---------- AC2-7 the real SDK file
await scenario("AC2-7", async () => {
  const { page, context, outside } = await fresh();
  await page.goto(AUTH + BUY);
  const r = await page.evaluate(async (sdk) => {
    const response = await fetch(sdk);
    const mod = await import(sdk);
    return { status: response.status, type: response.headers.get("content-type"), bytes: (await response.text()).length, configure: typeof mod.Purchases?.configure };
  }, SDK);
  record("AC2-7", r.status === 200 && r.configure === "function" ? "pass" : "fail", `real SDK file: ${j(r)}; requests to RevenueCat/Paddle on import=${outside.length}`);
  await context.close();
});

// ---------- AC3
await scenario("AC3-1", async () => {
  const { page, context, sdkRequests } = await fresh();
  await page.goto(AUTH + BUY);
  await settle(page);
  await btn(page, "monthly").click();
  await page.waitForURL(/\/account\/sign-in\//);
  const want = `${AUTH}/account/sign-in/?next=${encodeURIComponent(`${BUY}?plan=monthly#plans`)}`;
  await shot(page, "AC3-1-sign-in-after-pressing-monthly");
  const h1 = await page.getByRole("heading", { level: 1 }).innerText();
  record("AC3-1", page.url() === want && sdkRequests.length === 0 ? "pass" : "fail", `landed on ${page.url()} (h1 "${h1}"); SDK requests=${sdkRequests.length}`);
  await context.close();
});

await scenario("AC3-2", async () => {
  const { page, context } = await fresh({ stand: {} });
  const email = `qa98-form-${Date.now()}@example.com`;
  const password = "qa only: not a real password";
  await context.request.post(`${FAKE}/__control/users`, { data: { email, password } });
  await page.goto(AUTH + BUY);
  await settle(page);
  await btn(page, "lifetime").click();
  await page.waitForURL(/\/account\/sign-in\/\?next=/);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await waitFor(async () => (await checkouts(page)).length === 1);
  const c = await checkouts(page);
  const s = await state(page);
  await shot(page, "AC3-2-back-from-sign-in-checkout-open-standin");
  record("AC3-2", c.length === 1 && c[0].offering === "block_chords" && c[0].package === "$rc_lifetime" && c[0].customerEmail === email && s.url === `${BUY}#plans` ? "pass" : "fail",
    `after signing in: url=${s.url}; checkouts=${j(c.map((x) => [x.offering, x.package, x.customerEmail === email ? "same email" : x.customerEmail]))}; buttons=${j(s.buttons)}`);

  // AC3-3: close it, reload
  await page.evaluate(() => window.__finish("cancel"));
  await waitFor(async () => (await state(page)).buttons.lifetime === "enabled");
  const closed = await state(page);
  await page.reload();
  await settle(page);
  await page.waitForTimeout(800);
  const reloaded = await state(page);
  const after = (await checkouts(page)).length;
  record("AC3-3", closed.status === null && closed.owned === null && closed.buttons.lifetime === "enabled" && closed.buttons.monthly === "enabled" && after === 0 ? "pass" : "fail",
    `after closing: status=${closed.status}, buttons=${j(closed.buttons)}; after reload: url=${reloaded.url}, checkouts opened=${after}`);
  await context.close();
});

await scenario("AC3-4", async () => {
  const { page, context } = await fresh({ stand: {} });
  const email = `qa98-new-${Date.now()}@example.com`;
  await page.goto(AUTH + BUY);
  await settle(page);
  await btn(page, "monthly").click();
  await page.waitForURL(/\/account\/sign-in\/\?next=/);
  await page.getByRole("link", { name: "Create an account" }).click();
  await page.waitForURL(/\/account\/sign-up\//);
  const signUpUrl = page.url();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("qa only: not a real password");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForLoadState("load");
  const message = await (await context.request.get(`${FAKE}/__control/outbox?email=${encodeURIComponent(email)}`)).json();
  await page.goto(`${message.redirect_to}?token_hash=${message.token_hash}&type=email`);
  await page.getByRole("button", { name: "Confirm my email" }).click();
  await waitFor(async () => (await checkouts(page)).length === 1);
  const c = await checkouts(page);
  const s = await state(page).catch(() => ({ url: page.url() }));
  await shot(page, "AC3-4-back-from-create-account-standin");
  record("AC3-4", c.length === 1 && c[0].package === "$rc_monthly" && c[0].customerEmail === email && s.url === `${BUY}#plans` ? "pass" : "fail",
    `sign-up page kept next (${new URL(signUpUrl).search}); after confirming the email: url=${s.url ?? page.url()}; checkouts=${j(c.map((x) => [x.offering, x.package]))}`);
  await context.close();
});

await scenario("AC3-5", async () => {
  const { page, context } = await fresh({ signedIn: true, stand: { infoWaits: true } });
  await page.goto(`${AUTH}${BUY}?plan=lifetime#plans`);
  await page.waitForFunction(() => window.__asked > 0);
  const pending = await state(page);
  await page.evaluate(() => document.querySelector('[data-buy-plan="monthly"]').click());
  await page.waitForTimeout(300);
  await page.evaluate(() => window.__answer());
  await waitFor(async () => (await checkouts(page)).length >= 1);
  await page.waitForTimeout(1000);
  const c = await checkouts(page);
  const s = await state(page);
  record("AC3-5", c.length === 1 && c[0].package === "$rc_lifetime" && pending.buttons.lifetime === "disabled" && pending.buttons.monthly === "disabled" && s.buttons.monthly === "disabled" ? "pass" : "fail",
    `buttons while the lookup is pending=${j(pending.buttons)}; checkouts after pressing Monthly meanwhile=${j(c.map((x) => x.package))}; buttons with the checkout open=${j(s.buttons)}`);
  await context.close();
});

await scenario("AC3-6", async () => {
  const { page, context } = await fresh({ signedIn: true, stand: {} });
  let refused = 0;
  await page.route("**/billing/config", (route) => (refused++ ? route.fallback() : route.fulfill({ status: 503, json: { error: "unavailable" } })));
  await page.goto(`${AUTH}${BUY}?plan=monthly#plans`);
  await waitFor(async () => (await checkouts(page)).length === 1);
  const c = await checkouts(page);
  const s = await state(page);
  record("AC3-6", c.length === 1 && c[0].offering === "all-access" && c[0].package === "$rc_monthly" ? "pass" : "fail", `first /billing/config answered 503 (${refused} requests in all); checkouts=${j(c.map((x) => [x.offering, x.package]))}; url=${s.url}; status=${s.status}`);
  await context.close();
});

await scenario("AC3-7", async () => {
  const { page, context } = await fresh({ signedIn: true, stand: { infoFails: true } });
  await page.goto(`${AUTH}${BUY}?plan=lifetime#plans`);
  await waitFor(async () => (await state(page)).status);
  const s = await state(page);
  await page.locator("[data-buy-status]").scrollIntoViewIfNeeded();
  await shot(page, "AC3-7-lookup-fails-on-the-way-back-standin");
  record("AC3-7", /you have not been charged/.test(s.status ?? "") && /support@jazzjam\.app/.test(s.status) && (await checkouts(page)).length === 0 && s.buttons.lifetime === "enabled" && s.buttons.monthly === "enabled" ? "pass" : "fail",
    `status="${s.status}"; checkouts=${(await checkouts(page)).length}; buttons=${j(s.buttons)}; url=${s.url}`);
  await context.close();
});

await scenario("AC3-8", async () => {
  const a = await fresh({ stand: {} });
  await a.page.goto(`${AUTH}${BUY}?plan=lifetime#plans`);
  await settle(a.page);
  await a.page.waitForTimeout(500);
  const sa = await state(a.page);
  const ca = (await checkouts(a.page)).length;
  await a.context.close();
  const b = await fresh({ signedIn: true, stand: {} });
  await b.page.goto(`${AUTH}${BUY}?plan=constructor`);
  await settle(b.page);
  await b.page.waitForTimeout(500);
  const sb = await state(b.page);
  const cb = (await checkouts(b.page)).length;
  await b.context.close();
  record("AC3-8", ca === 0 && cb === 0 && sa.url === `${BUY}#plans` && sa.status === null && sb.status === null && sa.buttons.lifetime === "enabled" && sb.buttons.lifetime === "enabled" ? "pass" : "fail",
    `signed out ?plan=lifetime: url=${sa.url}, checkouts=${ca}, status=${sa.status}; signed in ?plan=constructor: url=${sb.url}, checkouts=${cb}, status=${sb.status}`);
});

// ---------- AC4
const PROBE = `
  <div class="rcb-ui-root" data-checkout-probe>
    <div class="rcb-ui-container fullscreen" style="position: fixed; inset: 0; overflow: auto; background: white;">
      <section class="rcb-modal-section" data-probe="section">
        <h1 data-probe="h1">Checkout (QA probe, not the real checkout)</h1>
        <h2 data-probe="h2">Order summary</h2>
        <h3 data-probe="h3">Payment</h3>
        <p data-probe="p">Subtotal</p>
        <p data-probe="p2">Tax</p>
        <hr data-probe="hr" />
        <ul data-probe="ul"><li data-probe="li">Line item</li></ul>
        <table data-probe="table"><tr><td data-probe="td">Total</td></tr></table>
        <a href="#" data-probe="a">Terms</a>
        <span data-probe="span">Secure</span>
      </section>
      <form data-probe="form">
        <label data-probe="label">Email <input type="email" data-probe="input" /></label>
        <select data-probe="select"><option>Country</option></select>
      </form>
      <header data-probe="header">Header</header>
      <main data-probe="main">Main</main>
      <nav data-probe="nav">Nav</nav>
      <footer class="rcb-modal-footer" data-probe="footer">
        <button type="button" data-probe="button">Continue</button>
        <a href="#" data-probe="footer-a">Privacy</a>
      </footer>
    </div>
  </div>`;
async function probe(page, keep = false) {
  return page.evaluate(
    ({ markup, keep }) => {
      document.body.insertAdjacentHTML("beforeend", markup);
      const out = {};
      for (const el of document.querySelectorAll("[data-checkout-probe] [data-probe]")) {
        const cs = getComputedStyle(el);
        const all = {};
        for (const name of cs) all[name] = cs.getPropertyValue(name);
        out[el.getAttribute("data-probe")] = all;
      }
      if (!keep) document.querySelector("[data-checkout-probe]").remove();
      return out;
    },
    { markup: PROBE, keep },
  );
}
// Properties every element inherits from the page (<body>): reported apart, since the repo's
// own probe compares them too.
function differences(site, bare) {
  const diffs = [];
  for (const [el, props] of Object.entries(bare))
    for (const [name, value] of Object.entries(props)) if (site[el][name] !== value) diffs.push(`${el}.${name}: site "${site[el][name]}" vs bare "${value}"`);
  return diffs;
}
const styleLog = [];
for (const [label, path, signedIn] of [["buy page", BUY, false], ["account page", "/account/", true]]) {
  for (const [w, h] of [[1280, 800], [375, 812]]) {
    const id = `${label === "buy page" ? "AC4-1" : "AC4-2"}@${w}`;
    await scenario(id, async () => {
      const { page, context } = await fresh({ signedIn, viewport: { width: w, height: h } });
      const bare = await context.newPage();
      await bare.setViewportSize({ width: w, height: h });
      await bare.setContent('<!doctype html><html lang="en"><head></head><body></body></html>');
      const unstyled = await probe(bare);
      await page.goto(AUTH + path);
      await settle(page);
      const where = new URL(page.url()).pathname;
      const styled = await probe(page, true);
      const diffs = differences(styled, unstyled);
      const footer = styled.footer;
      styleLog.push({ id, path: where, differences: diffs });
      await shot(page, `${id.replace("@", "-")}-probe-on-${label.replace(" ", "-")}`);
      record(id, diffs.length === 0 ? "pass" : "fail",
        `on ${where}: ${Object.keys(unstyled).length} probed elements × every computed property: ${diffs.length} differences from a page with no site styles${diffs.length ? " (" + diffs.slice(0, 6).join("; ") + (diffs.length > 6 ? "; …" : "") + ")" : ""}; checkout footer background=${footer["background-color"]}, margin-left=${footer["margin-left"]}, width=${footer["width"]}`);
      await context.close();
    });
  }
}
writeFileSync(join(outDir, "98-AC4-style-differences.json"), JSON.stringify(styleLog, null, 2));

await scenario("AC4-4", async () => {
  const out = [];
  for (const path of [BUY, "/courses/block-chords/"]) {
    const { page, context } = await fresh();
    await page.goto(AUTH + path);
    await settle(page);
    const f = await page.evaluate(() => {
      const el = [...document.querySelectorAll("footer")].at(-1);
      const cs = getComputedStyle(el);
      return { cls: el.className, bg: cs.backgroundColor, width: Math.round(el.getBoundingClientRect().width), window: document.documentElement.clientWidth };
    });
    out.push({ path, ...f });
    await page.locator("footer").last().scrollIntoViewIfNeeded();
    await shot(page, `AC4-4-site-footer-${path === BUY ? "buy" : "course"}`);
    await context.close();
  }
  const ok = out.every((f) => f.bg !== "rgba(0, 0, 0, 0)" && f.width === f.window);
  record("AC4-4", ok ? "pass" : "fail", `site footer: ${j(out)}`);
});

// ---------- AC5-2 is a file search, done outside this script.

// ---------- AC6
for (const [i, held] of ["block_chords", "all_access"].entries()) {
  await scenario(`AC6-${i + 1}`, async () => {
    const { page, context } = await fresh({ signedIn: true, stand: { held: [held] } });
    await page.goto(AUTH + BUY);
    await waitFor(async () => (await state(page)).owned);
    const s = await state(page);
    await page.locator("[data-buy-owned]").scrollIntoViewIfNeeded();
    await shot(page, `AC6-${i + 1}-owner-${held}-standin`);
    // a scripted press on the hidden buttons must not sell either
    await page.evaluate(() => document.querySelectorAll("[data-buy-plan]").forEach((b) => b.click()));
    await page.waitForTimeout(600);
    const c = (await checkouts(page)).length;
    record(`AC6-${i + 1}`, /^You already have this course/.test(s.owned ?? "") && s.ownedLink === "/courses/block-chords/" && Object.values(s.buttons).every((b) => b === "hidden") && c === 0 ? "pass" : "fail",
      `holding ${held}: owned="${s.owned}", link=${s.ownedLink}, buttons=${j(s.buttons)}; checkouts after scripted clicks on the hidden buttons=${c}`);
    await context.close();
  });
}

await scenario("AC6-3", async () => {
  const { page, context } = await fresh({ signedIn: true, stand: {} });
  await page.goto(AUTH + BUY);
  await settle(page);
  const before = await state(page);
  await page.evaluate(() => { window.__held = ["all_access"]; });
  await btn(page, "lifetime").click();
  await waitFor(async () => (await state(page)).owned);
  const s = await state(page);
  record("AC6-3", before.buttons.lifetime === "enabled" && /^You already have this course/.test(s.owned ?? "") && Object.values(s.buttons).every((b) => b === "hidden") && (await checkouts(page)).length === 0 ? "pass" : "fail",
    `page opened before the purchase (buttons ${j(before.buttons)}); pressing Lifetime once the account holds all_access: owned="${s.owned}", buttons=${j(s.buttons)}, checkouts=${(await checkouts(page)).length}`);
  await context.close();
});

await scenario("AC6-4", async () => {
  const { page, context } = await fresh({ signedIn: true, stand: {} });
  await page.goto(AUTH + BUY);
  await settle(page);
  await page.waitForTimeout(500);
  const s = await state(page);
  record("AC6-4", s.owned === null && s.status === null && s.buttons.lifetime === "enabled" && s.buttons.monthly === "enabled" ? "pass" : "fail", `nothing bought: owned=${s.owned}, status=${s.status}, buttons=${j(s.buttons)}`);
  await context.close();
});

await browser.close();
writeFileSync(join(outDir, process.env.ONLY ? "98-results-run2-AC4.json" : "98-results.json"), JSON.stringify(results, null, 2));
