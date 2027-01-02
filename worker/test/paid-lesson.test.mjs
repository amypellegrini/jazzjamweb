import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { writeGatedLessons } from "../../scripts/login-gate.mjs";
import { FAKE_SECRET_KEY } from "../../tests/support/fake-supabase.mjs";
import { COURSE, FAKE_REVENUECAT_KEY, SUBSCRIPTION } from "./fake-revenuecat.mjs";
import { setup } from "./helpers.mjs";

// A lesson that needs the course bought (amypellegrini/jazzjamweb#88): the whole page is given to
// an account that has the course, through either plan, and to nobody else. What counts as having
// bought it is worker/test/entitlements.test.mjs; this is who gets the page.
const LESSON = "/courses/block-chords/diminished-passing-tones/";
const FULL = "<h1>The whole lesson</h1>";
const BUY = "<p>Buy the course</p>";
const TRY_AGAIN = "<p>Try again</p>";
const teaserWith = (prompt) => `<h1>The teaser</h1>${prompt}<footer>`;
// A teaser that asks to buy, with what to say instead when the purchase cannot be checked.
const TEASER = teaserWith(`<!-- prompt: buy -->${BUY}<!-- prompt: try again ${TRY_AGAIN} -->`);
const EMAIL = "ann@example.com";
const PASSWORD = "correct horse";

async function visitor({ signedIn = true } = {}) {
  const site = setup();
  const asked = [];
  Object.assign(site.env, {
    SUPABASE_SECRET_KEY: FAKE_SECRET_KEY,
    REVENUECAT_WEBHOOK_SECRET: "Bearer webhook-secret",
    BILLING_ENVIRONMENT: "production",
    REVENUECAT_API_KEY_LIVE: FAKE_REVENUECAT_KEY,
    ASSETS: {
      fetch: async (request) => {
        asked.push(request);
        return new Response(request.method === "HEAD" ? null : TEASER, {
          headers: { "content-type": "text/html", "content-length": String(TEASER.length), etag: '"teaser"', "last-modified": "Tue, 29 Dec 2026 10:00:00 GMT", "cache-control": "public, max-age=0" },
        });
      },
    },
  });
  site.gatedLessons[LESSON] = { html: FULL, access: "purchase" };
  const ann = site.supabase.addUser(EMAIL, PASSWORD).id;
  if (signedIn) await site.request("/auth/sign-in", { method: "POST", form: { email: EMAIL, password: PASSWORD } });
  const event = (type, environment = "PRODUCTION") =>
    site.request("/webhooks/revenuecat", {
      method: "POST",
      headers: { authorization: "Bearer webhook-secret" },
      json: { event: { id: `evt-${type}`, type, app_user_id: ann, environment } },
    });
  const open = (options) => site.request(LESSON, options);
  return { ...site, ann, asked, event, open };
}

// The Worker logs what it does with an event; these tests are not about that.
const quietly = (name, run, options = {}) =>
  test(name, options, async (t) => {
    for (const level of ["log", "warn", "error"]) t.mock.method(console, level, () => {});
    await run(t);
  });

async function expectWhole(response) {
  assert.equal(response.status, 200);
  assert.equal(await response.text(), FULL);
}

async function expectTeaser(response) {
  assert.equal(response.status, 200);
  const text = await response.text();
  assert.ok(text.includes(BUY), text);
  assert.ok(!text.includes(FULL));
}

async function expectTryAgain(response) {
  assert.equal(response.status, 503);
  assert.equal(await response.text(), teaserWith(TRY_AGAIN));
}

for (const [plan, bought, terms] of [
  ["the lifetime purchase", COURSE, {}],
  ["an active subscription", SUBSCRIPTION, { days: 30 }],
])
  quietly(`an account with ${plan} is given the whole lesson`, async () => {
    const { ann, revenuecat, event, open, asked } = await visitor();
    revenuecat.buy(ann, bought, terms);
    await event("INITIAL_PURCHASE");
    await expectWhole(await open());
    assert.equal(asked.length, 0);
  });

quietly("signed in without a purchase, or signed out, only the teaser is sent", async () => {
  await expectTeaser(await (await visitor()).open());
  await expectTeaser(await (await visitor({ signedIn: false })).open());
});

quietly("a session Supabase turns down is signed out: the teaser, and its cookies cleared", async () => {
  const { jar, open } = await visitor({ signedIn: false });
  jar.set("jj_at", "made-up").set("jj_rt", "made-up");
  await expectTeaser(await open());
  assert.equal(jar.size, 0);
});

quietly("a purchase in the sandbox does not open the live site's lesson", async () => {
  const { ann, revenuecat, event, open } = await visitor();
  revenuecat.buy(ann, COURSE, { sandbox: true });
  await event("NON_RENEWING_PURCHASE", "SANDBOX");
  await expectTeaser(await open());
});

quietly("after a refund the lesson closes again", async () => {
  const { ann, revenuecat, event, open } = await visitor();
  revenuecat.buy(ann, COURSE);
  await event("NON_RENEWING_PURCHASE");
  await expectWhole(await open());
  revenuecat.refundOneTime(ann, COURSE);
  await event("CANCELLATION");
  await expectTeaser(await open());
});

quietly("after a refund of the subscription the lesson closes, though its period is not over", async () => {
  const { ann, revenuecat, event, open } = await visitor();
  revenuecat.buy(ann, SUBSCRIPTION, { days: 30 });
  await event("INITIAL_PURCHASE");
  await expectWhole(await open());
  revenuecat.customer(ann).subscriptions[SUBSCRIPTION.product].refunded_at = new Date().toISOString();
  await event("CANCELLATION");
  await expectTeaser(await open());
});

quietly("a cancelled subscription opens the lesson until its period is over, event or no event", async () => {
  const { ann, revenuecat, supabase, event, open } = await visitor();
  revenuecat.buy(ann, SUBSCRIPTION, { days: 10 });
  const subscription = revenuecat.customer(ann).subscriptions[SUBSCRIPTION.product];
  subscription.unsubscribe_detected_at = new Date().toISOString();
  await event("CANCELLATION");
  await expectWhole(await open());

  const ended = new Date(Date.now() - 1000).toISOString();
  subscription.expires_date = ended;
  revenuecat.customer(ann).entitlements.all_access.expires_date = ended;
  supabase.entitlements[0].expires_at = ended;
  await expectTeaser(await open());
});

quietly("while the purchase cannot be checked the visitor is told to try again, not to buy", async () => {
  const outage = () => new Response("{}", { status: 500 });
  // Supabase does not know what is stored.
  const stored = await visitor();
  const answer = stored.supabase.fetch;
  stored.supabase.fetch = async (input, init) =>
    String(input.url ?? input).includes("/rest/v1/entitlements") ? outage() : answer(input, init);
  await expectTryAgain(await stored.open());

  // Supabase does not know who this is; the session is kept.
  const session = await visitor();
  const cookies = [...session.jar.keys()];
  session.supabase.fetch = async () => { throw new TypeError("network down"); };
  await expectTryAgain(await session.open());
  assert.deepEqual([...session.jar.keys()], cookies);

  // Supabase is not set up at all.
  const unset = await visitor();
  delete unset.env.SUPABASE_URL;
  await expectTryAgain(await unset.open());

  // The period paid for has passed, and RevenueCat cannot say whether it was renewed.
  const renewal = await visitor();
  renewal.revenuecat.buy(renewal.ann, SUBSCRIPTION, { days: 1 });
  await renewal.event("INITIAL_PURCHASE");
  renewal.supabase.entitlements[0].expires_at = new Date(Date.now() - 1000).toISOString();
  renewal.revenuecat.respond = outage;
  await expectTryAgain(await renewal.open());
});

quietly("a purchase that is known opens the lesson though the other plan cannot be checked", async () => {
  const { ann, revenuecat, supabase, event, open } = await visitor();
  revenuecat.buy(ann, COURSE);
  await event("NON_RENEWING_PURCHASE");
  const answer = supabase.fetch;
  supabase.fetch = async (input, init) =>
    String(input.url ?? input).includes("eq.all_access") ? new Response("{}", { status: 500 }) : answer(input, init);
  await expectWhole(await open());
});

for (const [bought, terms, other] of [
  [COURSE, {}, SUBSCRIPTION],
  [SUBSCRIPTION, { days: 30 }, COURSE],
])
  quietly(`a buyer with ${bought.entitlement} does not wait for the answer about ${other.entitlement}`, async () => {
    const { ann, revenuecat, supabase, event, open } = await visitor();
    revenuecat.buy(ann, bought, terms);
    await event("INITIAL_PURCHASE");
    const answer = supabase.fetch;
    supabase.fetch = (input, init) =>
      String(input.url ?? input).includes(`eq.${other.entitlement}`) ? new Promise(() => {}) : answer(input, init);
    await expectWhole(await open());
  }, { timeout: 5_000 });

// An answer that starts, then loses its connection before the end.
const cutShort = () =>
  new Response(new ReadableStream({
    start(body) { body.enqueue(new TextEncoder().encode("[{")); },
    pull(body) { body.error(new TypeError("connection lost")); },
  }));

for (const [what, path, expected] of [
  ["one plan's answer", "eq.all_access", expectWhole],
  ["both plans' answers", "/rest/v1/entitlements", expectTryAgain],
  ["the answer to who is signed in", "/auth/v1/", expectTryAgain],
])
  quietly(`a buyer is not locked out when the connection drops partway through ${what}`, async () => {
    const { ann, revenuecat, supabase, jar, event, open } = await visitor();
    revenuecat.buy(ann, COURSE);
    await event("NON_RENEWING_PURCHASE");
    const cookies = [...jar];
    const answer = supabase.fetch;
    supabase.fetch = async (input, init) =>
      String(input.url ?? input).includes(path) ? cutShort() : answer(input, init);
    await expected(await open());
    assert.deepEqual([...jar], cookies);
  });

// Supabase takes the call and says nothing, or starts to answer and stops. Like fetch, it gives up
// only when the call's signal says so.
const silent = (signal) =>
  new Promise((_, reject) => signal?.addEventListener("abort", () => reject(signal.reason)));
const stalled = async (signal) =>
  new Response(new ReadableStream({
    start(body) {
      body.enqueue(new TextEncoder().encode("[{"));
      signal?.addEventListener("abort", () => body.error(signal.reason));
    },
  }));

// Calls to path go unanswered, and the time limit is up as soon as one does, so that no test waits
// for it. limits has the length of each limit set from now on, and unanswered each call to path.
function goQuiet(t, { supabase }, path, quiet = silent) {
  const limits = [];
  const unanswered = [];
  const clock = new AbortController();
  t.mock.method(AbortSignal, "timeout", (ms) => (limits.push(ms), clock.signal));
  const answer = supabase.fetch;
  supabase.fetch = async (input, init) => {
    init?.signal?.throwIfAborted();
    if (!String(input.url ?? input).includes(path)) return answer(input, init);
    unanswered.push(input);
    setImmediate(() => clock.abort(new DOMException("timed out", "TimeoutError")));
    return quiet(init?.signal);
  };
  return { limits, unanswered, recover: () => { supabase.fetch = answer; t.mock.restoreAll(); } };
}

for (const [how, quiet] of [["never answers", silent], ["stops partway through its answer", stalled]])
  for (const [what, path] of [["what they bought", "/rest/v1/entitlements"], ["who is signed in", "/auth/v1/user"]])
    quietly(`a buyer is soon told to try again when Supabase ${how} about ${what}`, async (t) => {
      const site = await visitor();
      site.revenuecat.buy(site.ann, COURSE);
      await site.event("NON_RENEWING_PURCHASE");
      const cookies = [...site.jar];
      const { limits, recover } = goQuiet(t, site, path, quiet);
      await expectTryAgain(await site.open());
      assert.deepEqual(limits, [3_000]); // one limit for the whole check
      assert.deepEqual([...site.jar], cookies);
      recover();
      await expectWhole(await site.open());
    }, { timeout: 2_000 });

quietly("when the limit is up the session is not renewed: the new tokens would be lost", async (t) => {
  const site = await visitor();
  const { unanswered } = goQuiet(t, site, "/auth/v1/");
  await expectTryAgain(await site.open());
  assert.deepEqual(unanswered.map((url) => new URL(url).pathname), ["/auth/v1/user"]);
}, { timeout: 2_000 });

// Supabase renewed the session but its answer came too late. It gives the same new tokens to whoever
// brings the old one back (https://supabase.com/docs/guides/auth/sessions), so that one must be kept.
quietly("a student is not signed out when the limit cuts off the renewal of their session", async (t) => {
  const site = await visitor();
  site.revenuecat.buy(site.ann, COURSE);
  await site.event("NON_RENEWING_PURCHASE");
  site.supabase.expireAccessTokens();
  const cookies = [...site.jar];
  const old = site.jar.get("jj_rt");
  const answer = site.supabase.fetch;
  const renewed = await answer(`${site.env.SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
    method: "POST",
    headers: { apikey: site.env.SUPABASE_ANON_KEY },
    body: JSON.stringify({ refresh_token: old }),
  });
  const { recover } = goQuiet(t, site, "/auth/v1/token");
  await expectTryAgain(await site.open());
  assert.deepEqual([...site.jar], cookies);

  recover();
  site.supabase.fetch = async (input, init) =>
    String(input).includes("/auth/v1/token") && JSON.parse(init.body).refresh_token === old
      ? renewed
      : answer(input, init);
  await expectWhole(await site.open());
  assert.notEqual(site.jar.get("jj_rt"), old);
}, { timeout: 2_000 });

quietly("a session renewed before the limit is up is kept, though the purchase could not be checked", async (t) => {
  const site = await visitor();
  site.supabase.expireAccessTokens();
  const old = site.jar.get("jj_rt");
  goQuiet(t, site, "/rest/v1/entitlements");
  await expectTryAgain(await site.open());
  assert.ok(site.jar.get("jj_rt"));
  assert.notEqual(site.jar.get("jj_rt"), old);
}, { timeout: 2_000 });

quietly("asking RevenueCat about a renewal is within the same limit", async (t) => {
  const site = await visitor();
  site.revenuecat.buy(site.ann, SUBSCRIPTION, { days: 1 });
  await site.event("INITIAL_PURCHASE");
  site.supabase.entitlements[0].expires_at = new Date(Date.now() - 1000).toISOString();
  const check = new AbortController(); // the first limit set is the whole check's, the next RevenueCat's own
  const limits = [];
  t.mock.method(AbortSignal, "timeout", (ms) => (limits.push(ms) === 1 ? check : new AbortController()).signal);
  site.revenuecat.respond = (request) => {
    setImmediate(() => check.abort(new DOMException("timed out", "TimeoutError")));
    return silent(request.signal);
  };
  await expectTryAgain(await site.open());
  assert.equal(limits.length, 2);
}, { timeout: 2_000 });

quietly("a signed-out visitor is not kept waiting by an outage: there is no purchase to check", async () => {
  const { supabase, open } = await visitor({ signedIn: false });
  supabase.fetch = async () => { throw new TypeError("network down"); };
  await expectTeaser(await open());
});

quietly("a buyer whose access token expired is given the whole lesson, and stays signed in", async () => {
  const { ann, revenuecat, supabase, jar, event, open } = await visitor();
  revenuecat.buy(ann, COURSE);
  await event("NON_RENEWING_PURCHASE");
  supabase.expireAccessTokens();
  const old = jar.get("jj_at");
  await expectWhole(await open());
  assert.notEqual(jar.get("jj_at"), old);
});

quietly("no answer is stored, or answered from a copy the browser holds", async () => {
  const buyer = await visitor();
  buyer.revenuecat.buy(buyer.ann, COURSE);
  await buyer.event("NON_RENEWING_PURCHASE");
  const outage = await visitor();
  outage.supabase.fetch = async () => { throw new TypeError("network down"); };
  const headers = { "if-none-match": '"teaser"', "if-modified-since": "Wed, 30 Dec 2026 10:00:00 GMT", range: "bytes=0-1" };
  for (const { open, asked } of [buyer, outage, await visitor(), await visitor({ signedIn: false })])
    for (const method of ["GET", "HEAD"]) {
      const response = await open({ method, headers });
      assert.notEqual(response.status, 304);
      assert.equal(response.headers.get("cache-control"), "private, no-store");
      for (const name of ["etag", "last-modified"]) assert.equal(response.headers.get(name), null, name);
      for (const request of asked)
        for (const name of Object.keys(headers)) assert.equal(request.headers.get(name), null, name);
      if (method === "HEAD") assert.equal(await response.text(), "");
    }
});

quietly("HEAD has GET's status for each visitor", async () => {
  const outage = await visitor();
  outage.supabase.fetch = async () => { throw new TypeError("network down"); };
  assert.equal((await outage.open({ method: "HEAD" })).status, 503);
  assert.equal((await (await visitor()).open({ method: "HEAD" })).status, 200);
});

quietly("a lesson whose gate is not one the Worker knows is treated as needing a purchase", async () => {
  const { gatedLessons, open } = await visitor();
  gatedLessons[LESSON] = { html: FULL, access: "typo" };
  await expectTeaser(await open());
});

// The limit is for lessons that have to be bought. One that only needs a login waits for Supabase as
// long as it takes, as it did before there was anything to buy.
for (const [what, expired, slowCall] of [
  ["says who is signed in", false, "/auth/v1/user"],
  ["renews the session", true, "/auth/v1/token"],
])
  quietly(`a login lesson opens however late Supabase ${what}`, async (t) => {
    const { supabase, gatedLessons, jar, open } = await visitor();
    gatedLessons[LESSON] = FULL;
    if (expired) supabase.expireAccessTokens();
    const old = jar.get("jj_rt");
    // By the time Supabase answers slowCall, any limit set on the check is up.
    const clock = new AbortController();
    const timeout = t.mock.method(AbortSignal, "timeout", () => clock.signal);
    const answer = supabase.fetch;
    supabase.fetch = async (input, init) => {
      const response = await answer(input, init);
      if (String(input).includes(slowCall)) clock.abort(new DOMException("timed out", "TimeoutError"));
      init?.signal?.throwIfAborted();
      return response;
    };
    await expectWhole(await open());
    assert.ok(clock.signal.aborted);
    assert.equal(timeout.mock.callCount(), 0);
    assert.ok(jar.get("jj_rt"));
    assert.equal(jar.get("jj_rt") !== old, expired);
  });

// The paywall (amypellegrini/jazzjamweb#96): what worker/main.mjs hands the deployed Worker, as the
// build writes it from the course data. Only wrangler can import an .html file, so here each page is
// its address instead.
quietly("on the site lesson 2 needs a login only, and each of the 26 after it a purchase", async () => {
  const { lessons } = JSON.parse(
    readFileSync(new URL("../../src/courses/block-chords/block-chords.11tydata.json", import.meta.url), "utf8"),
  );
  const urls = lessons.map(({ url }) => url);
  assert.equal(urls[1], "/courses/block-chords/sixth-diminished-scale/");
  assert.equal(urls[2], LESSON);
  const paid = urls.slice(2);
  assert.equal(paid.length, 26);

  const dir = mkdtempSync(path.join(tmpdir(), "gated-"));
  let held;
  try {
    writeGatedLessons(lessons, { dir });
    const file = path.join(dir, "lessons.mjs");
    writeFileSync(file, readFileSync(file, "utf8").replace(/^import (\w+) from "\.(.*)index\.html";$/gm, 'const $1 = "$2";'));
    held = (await import(pathToFileURL(file))).default;
  } finally {
    rmSync(dir, { recursive: true });
  }

  const opened = async ({ gatedLessons, request }) => {
    Object.assign(gatedLessons, held);
    const whole = [];
    for (const url of urls) if ((await (await request(url)).text()) === url) whole.push(url);
    return whole;
  };
  assert.deepEqual(await opened(await visitor({ signedIn: false })), []);
  assert.deepEqual(await opened(await visitor()), [urls[1]]);
  const buyer = await visitor();
  buyer.revenuecat.buy(buyer.ann, COURSE);
  await buyer.event("NON_RENEWING_PURCHASE");
  assert.deepEqual(await opened(buyer), urls.slice(1)); // lesson 1 is not the Worker's to give
});
