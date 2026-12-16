-- Every drill run a signed-in student finishes (amypellegrini/jazzjamweb#116): when,
-- which exercise, the key, the tempo and how many repeats. A student's standing in each
-- exercise and key is worked out from these rows; nothing else is stored.
--
-- exercise_id is an `exercises[].id` from the course data
-- (src/courses/block-chords/block-chords.11tydata.json), e.g. 'block-chords/c6-positions'.
-- It is checked against that list by the Worker, not here, so publishing a lesson never
-- needs a migration. The twelve keys are fixed, so the database holds them to it.
create table public.practice_sessions (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  practised_at timestamptz not null default now(),
  exercise_id text not null check (exercise_id ~ '^[a-z0-9-]+/[a-z0-9-]+$'),
  key text not null check (key in ('C', 'F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb', 'B', 'E', 'A', 'D', 'G')),
  tempo_bpm integer not null check (tempo_bpm > 0),
  repeats integer not null check (repeats > 0)
);

create index practice_sessions_user_exercise_key on public.practice_sessions (user_id, exercise_id, key);

-- A student reads and adds only their own sessions. Sessions are a record of what was
-- played, so nobody edits or removes them through the API; they go only with the account.
alter table public.practice_sessions enable row level security;

create policy "Students read their own practice sessions"
  on public.practice_sessions for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Students store their own practice sessions"
  on public.practice_sessions for insert to authenticated
  with check ((select auth.uid()) = user_id);

-- Supabase grants every new public table to anon and authenticated by default. Nothing is
-- stored or read for someone who is not signed in, and signed-in students only add and read.
revoke all on public.practice_sessions from anon, authenticated;
grant select, insert (user_id, exercise_id, key, tempo_bpm, repeats, practised_at) on public.practice_sessions to authenticated;
