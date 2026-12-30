import { test } from "node:test";
import assert from "node:assert/strict";
import { handleRequest } from "../index.mjs";
import { FAKE_ANON_KEY } from "../../tests/support/fake-supabase.mjs";
import { ORIGIN, setup, SUPABASE_URL } from "./helpers.mjs";

// Lesson 2 needs a login (amypellegrini/jazzjamweb#198). The site publishes only its teaser; the
// whole lesson is handed to the Worker, which gives it to a signed-in student and nobody else.
const LESSON = "/courses/block-chords/sixth-diminished-scale/";
const FULL = "<h1>The whole lesson</h1>";
const TEASER = "<h1>The teaser</h1>";
const GATED = { [LESSON]: { html: FULL, access: "login" } };

function open(browser, path = LESSON, { method = "GET", headers = {}, env = {}, gatedLessons = GATED } = {}) {
  const assets = [];
  const cookie = [...browser.jar].map(([name, value]) => `${name}=${value}`).join("; ");
  const request = new Request(new URL(path, ORIGIN), { method, headers: { cookie, ...headers } });
  const response = handleRequest(
    request,
    {
      SUPABASE_URL,
      SUPABASE_ANON_KEY: FAKE_ANON_KEY,
      ASSETS: {
        fetch: async (asset) => {
          assets.push(asset);
          return new Response(TEASER, {
            headers: { "content-type": "text/html", etag: '"teaser"', "cache-control": "public, max-age=0, must-revalidate" },
          });
        },
      },
      ...env,
    },
    { fetch: browser.fetch ?? browser.supabase.fetch, gatedLessons },
  );
  return response.then((r) => Object.assign(r, { assets }));
}

async function signedIn() {
  const browser = setup();
  browser.supabase.addUser("student@example.com", "a good long password");
  await browser.request("/auth/sign-in", {
    method: "POST",
    form: { email: "student@example.com", password: "a good long password" },
  });
  return browser;
}

test("a signed-out visitor is given the teaser", async () => {
  const response = await open(setup());
  assert.equal(response.status, 200);
  assert.equal(await response.text(), TEASER);
});

test("a signed-in student is given the whole lesson", async () => {
  const response = await open(await signedIn());
  assert.equal(response.status, 200);
  assert.equal(await response.text(), FULL);
  assert.equal(response.headers.get("content-type"), "text/html; charset=utf-8");
  assert.equal(response.assets.length, 0);
});

test("neither page is stored by a cache or a browser, so nobody is shown the other's", async () => {
  for (const browser of [setup(), await signedIn()]) {
    const response = await open(browser);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.equal(response.headers.get("etag"), null);
  }
});

test("the teaser is sent whole, never as an unchanged copy the browser already holds", async () => {
  const response = await open(setup(), LESSON, { headers: { "if-none-match": '"teaser"', range: "bytes=0-1" } });
  assert.equal(response.assets[0].headers.get("if-none-match"), null);
  assert.equal(response.assets[0].headers.get("range"), null);
});

test("made-up session cookies are given the teaser, and cleared", async () => {
  const browser = setup();
  browser.jar.set("jj_at", "made-up");
  browser.jar.set("jj_rt", "made-up");
  const response = await open(browser);
  assert.equal(await response.text(), TEASER);
  assert.deepEqual(response.headers.getSetCookie().map((c) => c.split(";")[0]), ["jj_at=", "jj_rt=", "jj_student="]);
});

test("a student whose access token expired is given the whole lesson, and stays signed in", async () => {
  const browser = await signedIn();
  browser.supabase.expireAccessTokens();
  const response = await open(browser);
  assert.equal(await response.text(), FULL);
  assert.deepEqual(response.headers.getSetCookie().map((c) => c.split("=")[0]), ["jj_student", "jj_at", "jj_rt"]);
});

test("a session nobody can check is given the teaser, and kept", async () => {
  for (const answer of [
    async () => { throw new TypeError("network down"); },
    async () => new Response("{}", { status: 500 }),
    async () => new Response("{}", { status: 429 }),
  ]) {
    const response = await open({ ...(await signedIn()), fetch: answer });
    assert.equal(response.status, 503);
    assert.equal(await response.text(), TEASER);
    assert.deepEqual(response.headers.getSetCookie(), []);
  }
});

test("without Supabase nobody can be signed in, so everyone is given the teaser", async () => {
  const response = await open(await signedIn(), LESSON, { env: { SUPABASE_URL: undefined } });
  assert.equal(await response.text(), TEASER);
});

test("HEAD answers like GET, without the lesson", async () => {
  const response = await open(await signedIn(), LESSON, { method: "HEAD" });
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "");
});

test("no other spelling of the address reaches the whole lesson signed out", async () => {
  for (const path of [
    LESSON.slice(0, -1),
    `${LESSON}index.html`,
    `${LESSON}?next=1`,
    LESSON.replace("sixth", "%73ixth"),
    LESSON.replace("/sixth", "//sixth"),
    LESSON.replace("sixth", "SIXTH"),
    LESSON.replace("/sixth", "/./x/../sixth"),
    LESSON.replace("/sixth", "%2Fsixth"),
  ]) {
    assert.equal(await (await open(setup(), path)).text(), TEASER, path);
  }
});

test("other lessons go straight to the published page, without asking who is reading", async () => {
  const browser = await signedIn();
  const asked = browser.supabase.calls.length;
  const response = await open(browser, "/courses/block-chords/building-block-chords/");
  assert.equal(response.assets.length, 1);
  assert.equal(response.headers.get("etag"), '"teaser"');
  assert.equal(browser.supabase.calls.length, asked);
});

test("a Worker handed no whole lesson can only give the teaser", async () => {
  const response = await open(await signedIn(), LESSON, { gatedLessons: {} });
  assert.equal(await response.text(), TEASER);
});
