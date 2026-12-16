import { test } from "node:test";
import assert from "node:assert/strict";
import { createSupabaseStandIn } from "./supabase-stand-in.mjs";

// Practice-session storage (amypellegrini/jazzjamweb#116): every drill run a signed-in
// student finishes is kept as a row of public.practice_sessions. These tests apply the
// real migration to a Supabase stand-in and act as the roles PostgREST uses, so the
// row-level security is exercised, not just read.
const INSERT = `insert into public.practice_sessions (exercise_id, key, tempo_bpm, repeats)
  values ($1, $2, $3, $4) returning *`;

test("a signed-in student's session is stored with its date and time, exercise, key, tempo and repeats", async () => {
  const { addUser, as } = await createSupabaseStandIn();
  const student = await addUser("student@example.com");

  const before = Date.now();
  const { rows } = await as(student, INSERT, ["block-chords/c6-positions", "Eb", 80, 4]);

  assert.equal(rows.length, 1);
  const [session] = rows;
  assert.equal(session.user_id, student);
  assert.equal(session.exercise_id, "block-chords/c6-positions");
  assert.equal(session.key, "Eb");
  assert.equal(session.tempo_bpm, 80);
  assert.equal(session.repeats, 4);
  assert.ok(session.practised_at instanceof Date);
  assert.ok(session.practised_at.getTime() >= before - 1000);
});

test("a student reads only their own sessions, never another student's", async () => {
  const { addUser, as } = await createSupabaseStandIn();
  const ann = await addUser("ann@example.com");
  const bob = await addUser("bob@example.com");
  await as(ann, INSERT, ["block-chords/c6-positions", "C", 60, 4]);
  await as(bob, INSERT, ["block-chords/c6-positions", "F", 70, 8]);

  const { rows } = await as(ann, "select user_id, key from public.practice_sessions");
  assert.deepEqual(rows, [{ user_id: ann, key: "C" }]);
});

test("a student cannot store a session against another student's account", async () => {
  const { addUser, as } = await createSupabaseStandIn();
  const ann = await addUser("ann@example.com");
  const bob = await addUser("bob@example.com");

  await assert.rejects(
    as(
      ann,
      `insert into public.practice_sessions (user_id, exercise_id, key, tempo_bpm, repeats)
       values ($1, 'block-chords/c6-positions', 'C', 60, 4)`,
      [bob],
    ),
    /row-level security/,
  );
});

test("a student cannot change or remove another student's sessions", async () => {
  const { addUser, as, db } = await createSupabaseStandIn();
  const ann = await addUser("ann@example.com");
  const bob = await addUser("bob@example.com");
  await as(bob, INSERT, ["block-chords/c6-positions", "F", 70, 8]);

  await as(ann, "update public.practice_sessions set tempo_bpm = 200").catch(() => {});
  await as(ann, "delete from public.practice_sessions").catch(() => {});

  const { rows } = await db.query("select user_id, tempo_bpm from public.practice_sessions");
  assert.deepEqual(rows, [{ user_id: bob, tempo_bpm: 70 }]);
});

test("a student cannot change or remove their own sessions", async () => {
  const { addUser, as, db } = await createSupabaseStandIn();
  const ann = await addUser("ann@example.com");
  await as(ann, INSERT, ["block-chords/c6-positions", "C", 60, 4]);

  await assert.rejects(as(ann, "update public.practice_sessions set tempo_bpm = 200"), /permission denied/);
  await assert.rejects(as(ann, "delete from public.practice_sessions"), /permission denied/);

  const { rows } = await db.query("select user_id, tempo_bpm from public.practice_sessions");
  assert.deepEqual(rows, [{ user_id: ann, tempo_bpm: 60 }]);
});

test("deleting a student's account deletes their sessions with it", async () => {
  const { addUser, as, db } = await createSupabaseStandIn();
  const ann = await addUser("ann@example.com");
  const bob = await addUser("bob@example.com");
  await as(ann, INSERT, ["block-chords/c6-positions", "C", 60, 4]);
  await as(bob, INSERT, ["block-chords/c6-positions", "F", 70, 8]);

  await db.query("delete from auth.users where id = $1", [ann]);

  const { rows } = await db.query("select user_id from public.practice_sessions");
  assert.deepEqual(rows, [{ user_id: bob }]);
});

test("someone who is not signed in can neither store nor read sessions", async () => {
  const { addUser, as, db } = await createSupabaseStandIn();
  const ann = await addUser("ann@example.com");
  await as(ann, INSERT, ["block-chords/c6-positions", "C", 60, 4]);

  await assert.rejects(as(null, INSERT, ["block-chords/c6-positions", "C", 60, 4]), /permission denied/);
  await assert.rejects(as(null, "select * from public.practice_sessions"), /permission denied/);

  const { rows } = await db.query("select count(*)::int as n from public.practice_sessions");
  assert.equal(rows[0].n, 1);
});

test("a session must name one of the twelve keys, a tempo and at least one repeat", async () => {
  const { addUser, as } = await createSupabaseStandIn();
  const ann = await addUser("ann@example.com");

  for (const [key, tempo, repeats] of [
    ["H", 60, 4],
    ["C", 0, 4],
    ["C", -60, 4],
    ["C", 60, 0],
    ["C", 60, -4],
  ]) {
    await assert.rejects(as(ann, INSERT, ["block-chords/c6-positions", key, tempo, repeats]), /check constraint/);
  }
});
