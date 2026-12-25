import { test } from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers.mjs";

// The lesson-read API (amypellegrini/jazzjamweb#140): the course posts a lesson here when the
// student moves on from it, and reads the list back to mark the outline and to know where to
// continue. Stored with the student's own access token, so row-level security decides whose it is.
const API = "/api/lesson-reads";
const FIRST = "block-chords/building-block-chords";
const SECOND = "block-chords/sixth-diminished-scale";

async function signIn(context, email) {
  context.supabase.addUser(email, "correct horse");
  await context.request("/auth/sign-in", { method: "POST", form: { email, password: "correct horse" } });
}

const post = (context, body, headers = {}) => context.request(API, { method: "POST", json: body, headers });
const read = async (context) => (await (await context.request(API)).json()).lessons;
const restCalls = (supabase) => supabase.calls.filter((call) => call.path.startsWith("/rest/v1/"));

test("stores a lesson as read for the signed-in student, and reads it back", async () => {
  const context = setup();
  await signIn(context, "student@example.com");
  assert.deepEqual(await read(context), []);

  const response = await post(context, { lessonId: FIRST });

  assert.equal(response.status, 201);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { lesson: FIRST });
  assert.deepEqual(await read(context), [FIRST]);
  const insert = restCalls(context.supabase).find((call) => call.method === "POST");
  assert.equal(insert.path, "/rest/v1/lesson_reads");
  assert.match(insert.headers.get("authorization"), /^Bearer access-/);
});

test("reading a lesson again is no error, and keeps it once", async () => {
  const context = setup();
  await signIn(context, "student@example.com");

  await post(context, { lessonId: FIRST });
  assert.equal((await post(context, { lessonId: FIRST })).status, 201);

  assert.deepEqual(await read(context), [FIRST]);
});

test("a lesson read in one browser is read in another signed in to the same account, and in no one else's", async () => {
  const laptop = setup();
  await signIn(laptop, "ann@example.com");
  await post(laptop, { lessonId: FIRST });

  const phone = setup({}, laptop.supabase);
  await phone.request("/auth/sign-in", { method: "POST", form: { email: "ann@example.com", password: "correct horse" } });
  assert.deepEqual(await read(phone), [FIRST]);

  const bob = setup({}, laptop.supabase);
  await signIn(bob, "bob@example.com");
  await post(bob, { lessonId: SECOND });
  assert.deepEqual(await read(bob), [SECOND]);
  assert.deepEqual(await read(laptop), [FIRST]);
});

test("nothing is stored or read for someone who is not signed in", async () => {
  const context = setup();

  for (const response of [await post(context, { lessonId: FIRST }), await context.request(API)]) {
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: "signed_out" });
  }
  assert.deepEqual(restCalls(context.supabase), []);
});

test("refuses anything that is not a lesson of the course", async () => {
  const context = setup();
  await signIn(context, "student@example.com");

  for (const body of [
    { lessonId: "block-chords/not-a-lesson" },
    { lessonId: "building-block-chords" },
    { lessonId: [FIRST] },
    {},
    null,
    "not an object",
  ]) {
    const response = await post(context, body);
    assert.equal(response.status, 400, JSON.stringify(body));
    assert.deepEqual(await response.json(), { error: "invalid_lesson" });
  }
  assert.deepEqual(restCalls(context.supabase), []);
});

// The course may send a lesson again after the browser has changed hands. `student` says whose
// reading it is, so it can only ever be stored for them.
test("names the student by a key that stays the same, differs between students and gives nothing away", async () => {
  const ann = setup();
  await signIn(ann, "ann@example.com");
  const studentOf = async (context) => (await (await context.request(API)).json()).student;
  const key = await studentOf(ann);

  assert.match(key, /^[0-9a-f]{32}$/);
  ann.supabase.expireAccessTokens(); // a new access token, the same student
  assert.equal(await studentOf(ann), key);
  const { id } = ann.supabase.users.get("ann@example.com");
  assert.ok(!key.includes(id));

  const bob = setup({}, ann.supabase);
  await signIn(bob, "bob@example.com");
  assert.notEqual(await studentOf(bob), key);
});

test("stores a lesson sent for a student only while that student is signed in", async () => {
  const ann = setup();
  await signIn(ann, "ann@example.com");
  const { student } = await (await ann.request(API)).json();
  const bob = setup({}, ann.supabase);
  await signIn(bob, "bob@example.com");

  const refused = await post(bob, { lessonId: FIRST, student });
  assert.equal(refused.status, 409);
  assert.deepEqual(await refused.json(), { error: "other_student" });
  assert.deepEqual(await read(bob), []);
  assert.equal((await post(ann, { lessonId: FIRST, student })).status, 201);
  assert.deepEqual(await read(ann), [FIRST]);
});

// The course may not know who is signed in when a lesson is left. It is theirs only if they had
// signed in by then, which is told from how long ago that was.
test("says how long ago the student signed in, which a renewed session does not change", async () => {
  const context = setup();
  await signIn(context, "student@example.com");
  const user = context.supabase.users.get("student@example.com");
  const signedInFor = async () => (await (await context.request(API)).json()).signedInFor;
  assert.ok((await signedInFor()) < 60_000);

  user.last_sign_in_at = new Date(Date.now() - 3_600_000).toISOString();
  for (const renew of [false, true]) {
    if (renew) context.supabase.expireAccessTokens();
    const age = await signedInFor();
    assert.ok(age >= 3_600_000 && age < 3_660_000, String(age));
  }

  delete user.last_sign_in_at;
  assert.equal(await signedInFor(), null);
});

test("refuses a post from another site", async () => {
  const context = setup();
  await signIn(context, "student@example.com");
  const response = await post(context, { lessonId: FIRST }, { origin: "https://evil.example", "sec-fetch-site": "cross-site" });
  assert.equal(response.status, 403);
  assert.deepEqual(await read(context), []);
});

// A Worker ahead of its database (the table is not there yet) and an outage look the same to the
// course: it cannot know what was read.
test("says it is unavailable when the table is missing", async () => {
  const context = setup({ missingTables: ["lesson_reads"] });
  await signIn(context, "student@example.com");

  for (const response of [await post(context, { lessonId: FIRST }), await context.request(API)]) {
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: "unavailable" });
  }
});
