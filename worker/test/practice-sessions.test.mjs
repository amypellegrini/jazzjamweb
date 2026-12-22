import { test } from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers.mjs";

// The practice-session API (amypellegrini/jazzjamweb#116): the Drills box posts each
// finished run here, and the Worker stores it in Supabase with the signed-in student's
// own access token, so the table's row-level security decides whose row it is.
const RUN = { exerciseId: "block-chords/c6-positions", key: "Eb", tempoBpm: 80, repeats: 4 };

async function signIn(context, email) {
  context.supabase.addUser(email, "correct horse");
  await context.request("/auth/sign-in", { method: "POST", form: { email, password: "correct horse" } });
}

function post(context, body, headers = {}) {
  return context.request("/api/practice-sessions", { method: "POST", json: body, headers });
}

const restCalls = (supabase) => supabase.calls.filter((call) => call.path.startsWith("/rest/v1/"));

test("stores a signed-in student's run with its exercise, key, tempo and repeats, and when it was played", async () => {
  const context = setup();
  await signIn(context, "student@example.com");

  const response = await post(context, RUN);

  assert.equal(response.status, 201);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const { session } = await response.json();
  assert.equal(session.exercise_id, RUN.exerciseId);
  assert.equal(session.key, "Eb");
  assert.equal(session.tempo_bpm, 80);
  assert.equal(session.repeats, 4);
  assert.ok(!Number.isNaN(Date.parse(session.practised_at)));

  const [insert] = restCalls(context.supabase);
  assert.equal(insert.method, "POST");
  assert.equal(insert.path, "/rest/v1/practice_sessions");
  assert.match(insert.headers.get("authorization"), /^Bearer access-/);
  assert.equal(context.supabase.practiceSessions.length, 1);
});

test("reads back the student's sessions and their standing in each exercise and key", async () => {
  const context = setup();
  await signIn(context, "student@example.com");
  await post(context, RUN);
  await post(context, { ...RUN, tempoBpm: 90, repeats: 8 });

  const response = await context.request("/api/practice-sessions");

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const body = await response.json();
  assert.equal(body.sessions.length, 2);
  assert.deepEqual(
    { ...body.standing["block-chords/c6-positions"].Eb, lastPractisedAt: undefined },
    { sessions: 2, repeats: 12, lastTempoBpm: 90, lastPractisedAt: undefined, status: null, statusTempoBpm: null, statusAt: null },
  );
});

test("a student reads only their own sessions", async () => {
  const ann = setup();
  await signIn(ann, "ann@example.com");
  await post(ann, RUN);
  // A second browser on the same Supabase project, signed in as someone else.
  const bob = setup({}, ann.supabase);
  await signIn(bob, "bob@example.com");
  await post(bob, { ...RUN, key: "C" });

  const { sessions } = await (await ann.request("/api/practice-sessions")).json();
  assert.deepEqual(
    sessions.map((s) => s.key),
    ["Eb"],
  );
});

test("nothing is stored or read for someone who is not signed in", async () => {
  const context = setup();

  const stored = await post(context, RUN);
  assert.equal(stored.status, 401);
  assert.deepEqual(await stored.json(), { error: "signed_out" });

  const read = await context.request("/api/practice-sessions");
  assert.equal(read.status, 401);

  assert.deepEqual(restCalls(context.supabase), []);
  assert.equal(context.supabase.practiceSessions.length, 0);
});

test("refuses a run that names no catalogued exercise, an unknown key, a tempo out of range or no repeats", async () => {
  const context = setup();
  await signIn(context, "student@example.com");

  for (const body of [
    { ...RUN, exerciseId: "block-chords/not-an-exercise" },
    { ...RUN, key: "H" },
    { ...RUN, tempoBpm: 20 },
    { ...RUN, tempoBpm: 300 },
    { ...RUN, tempoBpm: 80.5 },
    { ...RUN, repeats: 0 },
    { ...RUN, repeats: "4" },
    "not an object",
  ]) {
    const response = await post(context, body);
    assert.equal(response.status, 400, JSON.stringify(body));
    assert.deepEqual(await response.json(), { error: "invalid_session" });
  }
  assert.deepEqual(restCalls(context.supabase), []);
});

test("stores the student's answer to a run of four or more repeats", async () => {
  const context = setup();
  await signIn(context, "student@example.com");

  for (const assessment of ["done", "progress", "attempted"]) {
    const response = await post(context, { ...RUN, assessment });
    assert.equal(response.status, 201);
    assert.equal((await response.json()).session.assessment, assessment);
  }
  assert.deepEqual(
    context.supabase.practiceSessions.map((row) => row.assessment),
    ["done", "progress", "attempted"],
  );
});

test("refuses an answer the question does not offer, or one to a run under four repeats", async () => {
  const context = setup();
  await signIn(context, "student@example.com");

  for (const body of [
    { ...RUN, assessment: "mastered" },
    { ...RUN, assessment: "" },
    { ...RUN, repeats: 1, assessment: "done" },
  ]) {
    const response = await post(context, body);
    assert.equal(response.status, 400, JSON.stringify(body));
  }
  assert.deepEqual(restCalls(context.supabase), []);
});

test("refuses a post from another site", async () => {
  const context = setup();
  await signIn(context, "student@example.com");
  const response = await post(context, RUN, { origin: "https://evil.example", "sec-fetch-site": "cross-site" });
  assert.equal(response.status, 403);
  assert.equal(context.supabase.practiceSessions.length, 0);
});

test("keeps a student whose access token expired signed in, and stores the run", async () => {
  const context = setup();
  await signIn(context, "student@example.com");
  const before = context.jar.get("jj_at");
  context.supabase.expireAccessTokens();

  const response = await post(context, RUN);

  assert.equal(response.status, 201);
  assert.notEqual(context.jar.get("jj_at"), before);
  assert.equal(context.supabase.practiceSessions.length, 1);
});

test("says storage is unavailable when Supabase is not configured", async () => {
  const context = setup();
  delete context.env.SUPABASE_URL;
  const response = await post(context, RUN);
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "unavailable" });
});

// The student is signed in; Supabase just cannot say so right now. Answering signed_out would
// have the Drills page invite them to log in again (amypellegrini/jazzjamweb#139).
test("an outage at Supabase is storage being unavailable, not the student being signed out", async () => {
  const context = setup();
  await signIn(context, "student@example.com");
  const before = { access: context.jar.get("jj_at"), refresh: context.jar.get("jj_rt") };
  context.env.SUPABASE_URL = "https://down.supabase.test"; // the test fetch throws for any other host

  const read = await context.request("/api/practice-sessions");
  assert.equal(read.status, 503);
  assert.deepEqual(await read.json(), { error: "unavailable" });
  assert.equal((await post(context, RUN)).status, 503);
  // The session is left for the next visit to try again.
  assert.deepEqual({ access: context.jar.get("jj_at"), refresh: context.jar.get("jj_rt") }, before);
});

test("unknown API routes are not found", async () => {
  const { request } = setup();
  assert.equal((await request("/api/nope")).status, 404);
  assert.equal((await request("/api/practice-sessions", { method: "DELETE" })).status, 404);
});
