import { test } from "node:test";
import assert from "node:assert/strict";
import { createSupabaseStandIn } from "./supabase-stand-in.mjs";

// The student's own answer to a drill run (amypellegrini/jazzjamweb#118): after a run of four or
// more repeats they say whether they played it without mistakes, and that answer is stored on the
// run's practice session. These tests apply the real migrations to the Supabase stand-in.
const INSERT = `insert into public.practice_sessions (exercise_id, key, tempo_bpm, repeats, assessment)
  values ($1, $2, $3, $4, $5) returning *`;

test("a signed-in student's session keeps their answer to the run", async () => {
  const { addUser, as } = await createSupabaseStandIn();
  const ann = await addUser("ann@example.com");

  for (const assessment of ["done", "progress", "attempted"]) {
    const { rows } = await as(ann, INSERT, ["block-chords/c6-positions", "Eb", 80, 4, assessment]);
    assert.equal(rows[0].assessment, assessment);
  }
});

test("a session without an answer is still stored, with none", async () => {
  const { addUser, as } = await createSupabaseStandIn();
  const ann = await addUser("ann@example.com");

  const { rows } = await as(
    ann,
    `insert into public.practice_sessions (exercise_id, key, tempo_bpm, repeats)
     values ('block-chords/c6-positions', 'C', 60, 1) returning assessment`,
  );
  assert.equal(rows[0].assessment, null);
});

test("an answer is one of the three the question offers", async () => {
  const { addUser, as } = await createSupabaseStandIn();
  const ann = await addUser("ann@example.com");

  await assert.rejects(as(ann, INSERT, ["block-chords/c6-positions", "C", 60, 4, "mastered"]), /check constraint/);
});

test("only a run of four or more repeats carries an answer", async () => {
  const { addUser, as } = await createSupabaseStandIn();
  const ann = await addUser("ann@example.com");

  await assert.rejects(as(ann, INSERT, ["block-chords/c6-positions", "C", 60, 3, "done"]), /check constraint/);
});
