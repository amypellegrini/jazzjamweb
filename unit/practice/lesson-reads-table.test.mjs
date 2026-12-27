import { test } from "node:test";
import assert from "node:assert/strict";
import { createSupabaseStandIn } from "./supabase-stand-in.mjs";

// Lessons read (amypellegrini/jazzjamweb#140): a lesson a signed-in student has read is a row of
// public.lesson_reads, and a lesson with no row is not started. These tests apply the real
// migration to a Supabase stand-in and act as the roles PostgREST uses, so the row-level security
// is exercised, not just read.
const LESSON = "block-chords/building-block-chords";
// The statement PostgREST runs for the Worker's insert (Prefer: resolution=ignore-duplicates).
const INSERT = `insert into public.lesson_reads (lesson_id) values ($1)
  on conflict (user_id, lesson_id) do nothing`;

test("a signed-in student's read lesson is stored against their account, with when they read it", async () => {
  const { addUser, as } = await createSupabaseStandIn();
  const ann = await addUser("ann@example.com");

  const before = Date.now();
  await as(ann, INSERT, [LESSON]);

  const { rows } = await as(ann, "select user_id, lesson_id, read_at from public.lesson_reads");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].user_id, ann);
  assert.equal(rows[0].lesson_id, LESSON);
  assert.ok(rows[0].read_at.getTime() >= before - 1000);
});

test("reading a lesson again keeps the one row, as it was first stored", async () => {
  const { addUser, as } = await createSupabaseStandIn();
  const ann = await addUser("ann@example.com");
  const read = async () => (await as(ann, "select lesson_id, read_at from public.lesson_reads")).rows;

  await as(ann, INSERT, [LESSON]);
  const first = await read();
  await as(ann, INSERT, [LESSON]);

  assert.deepEqual(await read(), first);
});

test("a student reads only their own lessons, and two students can read the same one", async () => {
  const { addUser, as } = await createSupabaseStandIn();
  const ann = await addUser("ann@example.com");
  const bob = await addUser("bob@example.com");
  await as(ann, INSERT, [LESSON]);
  await as(bob, INSERT, [LESSON]);
  await as(bob, INSERT, ["block-chords/sixth-diminished-scale"]);

  const { rows } = await as(ann, "select user_id, lesson_id from public.lesson_reads");
  assert.deepEqual(rows, [{ user_id: ann, lesson_id: LESSON }]);
});

test("a student cannot store a read lesson against another student's account", async () => {
  const { addUser, as, db } = await createSupabaseStandIn();
  const ann = await addUser("ann@example.com");
  const bob = await addUser("bob@example.com");

  await assert.rejects(
    as(ann, "insert into public.lesson_reads (user_id, lesson_id) values ($1, $2)", [bob, LESSON]),
    /permission denied|row-level security/,
  );
  const { rows } = await db.query("select * from public.lesson_reads");
  assert.deepEqual(rows, []);
});

test("a student cannot change or remove what is stored", async () => {
  const { addUser, as, db } = await createSupabaseStandIn();
  const ann = await addUser("ann@example.com");
  await as(ann, INSERT, [LESSON]);

  await assert.rejects(as(ann, "update public.lesson_reads set lesson_id = 'a/b'"), /permission denied/);
  await assert.rejects(as(ann, "delete from public.lesson_reads"), /permission denied/);

  const { rows } = await db.query("select lesson_id from public.lesson_reads");
  assert.deepEqual(rows, [{ lesson_id: LESSON }]);
});

test("deleting a student's account deletes their read lessons with it", async () => {
  const { addUser, as, db } = await createSupabaseStandIn();
  const ann = await addUser("ann@example.com");
  const bob = await addUser("bob@example.com");
  await as(ann, INSERT, [LESSON]);
  await as(bob, INSERT, [LESSON]);

  await db.query("delete from auth.users where id = $1", [ann]);

  const { rows } = await db.query("select user_id from public.lesson_reads");
  assert.deepEqual(rows, [{ user_id: bob }]);
});

test("someone who is not signed in can neither store nor read any", async () => {
  const { addUser, as, db } = await createSupabaseStandIn();
  const ann = await addUser("ann@example.com");
  await as(ann, INSERT, [LESSON]);

  await assert.rejects(as(null, INSERT, [LESSON]), /permission denied/);
  await assert.rejects(as(null, "select * from public.lesson_reads"), /permission denied/);

  const { rows } = await db.query("select count(*)::int as n from public.lesson_reads");
  assert.equal(rows[0].n, 1);
});

test("a lesson is named by its course and slug", async () => {
  const { addUser, as } = await createSupabaseStandIn();
  const ann = await addUser("ann@example.com");

  for (const id of ["", "building-block-chords", "block-chords/", "Block Chords/one"])
    await assert.rejects(as(ann, INSERT, [id]), /check constraint/, id);
});
