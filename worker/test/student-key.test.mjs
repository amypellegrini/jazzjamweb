import { test } from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers.mjs";

// jj_student names the signed-in student to the course's pages (amypellegrini/jazzjamweb#140): the
// key GET /api/lesson-reads gives, in a cookie they can read without asking. A page must never find
// one student's key beside another's session, so it comes and goes with the session cookies.
const API = "/api/lesson-reads";
const PASSWORD = "correct horse";
const ann = "ann@example.com";
const bob = "bob@example.com";

async function signIn(context, email) {
  if (!context.supabase.users.has(email)) context.supabase.addUser(email, PASSWORD);
  return context.request("/auth/sign-in", { method: "POST", form: { email, password: PASSWORD } });
}
const keyFromApi = async (context) => (await (await context.request(API)).json()).student;
const line = (response) => response.headers.getSetCookie().find((cookie) => cookie.startsWith("jj_student="));

test("signing in gives the page the student's key, and nothing else about them", async () => {
  const context = setup();
  const response = await signIn(context, ann);

  assert.match(context.jar.get("jj_student"), /^[0-9a-f]{32}$/);
  assert.equal(context.jar.get("jj_student"), await keyFromApi(context));
  assert.doesNotMatch(line(response), /HttpOnly/);
  assert.match(line(response), /; Path=\/; Secure; SameSite=Lax; /);
  // It lasts exactly as long as the session's own cookies.
  const ages = response.headers.getSetCookie().map((cookie) => cookie.match(/Max-Age=(\d+)/)[1]);
  assert.equal(ages.length, 3);
  assert.equal(new Set(ages).size, 1);
});

test("the key changes with the student, and goes when they sign out", async () => {
  const context = setup();
  await signIn(context, ann);
  const first = context.jar.get("jj_student");
  await signIn(context, bob);
  assert.notEqual(context.jar.get("jj_student"), first);
  assert.equal(context.jar.get("jj_student"), await keyFromApi(context));

  await context.request("/auth/sign-out", { method: "POST", form: {} });
  assert.equal(context.jar.has("jj_student"), false);
});

test("a session from before the key existed gets it when it is renewed", async () => {
  const context = setup();
  await signIn(context, ann);
  const key = context.jar.get("jj_student");
  context.jar.delete("jj_student");
  // Not before: an answer on its way while someone else signs in would bring back the wrong key.
  assert.equal(line(await context.request("/auth/session")), undefined);

  context.supabase.expireAccessTokens();
  await context.request("/auth/session");
  assert.equal(context.jar.get("jj_student"), key);
});

test("a key that is not the signed-in student's is taken away", async () => {
  for (const path of ["/auth/session", API]) {
    const context = setup();
    await signIn(context, ann);
    const other = context.jar.get("jj_student");
    await signIn(context, bob);
    context.jar.set("jj_student", other);
    await context.request(path);
    assert.equal(context.jar.has("jj_student"), false, path);
  }
});

test("a key left without a session is taken away, and only the key", async () => {
  // The answer may arrive after someone has signed in: it must not sign them out.
  const alone = setup();
  alone.jar.set("jj_student", "0".repeat(32));
  const cleared = (await alone.request("/auth/session")).headers.getSetCookie();
  assert.deepEqual(cleared.map((cookie) => cookie.split("=")[0]), ["jj_student"]);

  for (const tokens of [{}, { jj_at: "revoked", jj_rt: "revoked" }]) {
    const context = setup();
    for (const [name, value] of Object.entries(tokens)) context.jar.set(name, value);
    context.jar.set("jj_student", "0".repeat(32));
    await context.request("/auth/session");
    assert.equal(context.jar.has("jj_student"), false);
  }
});

test("an outage leaves the key with the session it belongs to", async () => {
  const context = setup();
  await signIn(context, ann);
  const key = context.jar.get("jj_student");
  context.env.SUPABASE_URL = "https://down.supabase.test";
  await context.request("/auth/session");
  assert.equal(context.jar.get("jj_student"), key);
});

test("a visitor who is not signed in is given no key", async () => {
  const context = setup();
  assert.deepEqual((await context.request("/auth/session")).headers.getSetCookie(), []);
  assert.deepEqual((await context.request(API)).headers.getSetCookie(), []);
});
