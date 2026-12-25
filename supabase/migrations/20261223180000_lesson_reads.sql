-- The course lessons a signed-in student has read (amypellegrini/jazzjamweb#140). A lesson is in
-- one of two states: a row here means "read", no row means "not started". The states still to
-- come ("practiced", "learned", "mastered", #188) follow from the drill runs in practice_sessions.
--
-- lesson_id is the course and the lesson's slug from the course data
-- (src/courses/block-chords/block-chords.11tydata.json), e.g. 'block-chords/building-block-chords'.
-- It is checked against that list by the Worker, not here, so publishing a lesson never needs a
-- migration. A lesson is read once: storing it again changes nothing.
create table public.lesson_reads (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  lesson_id text not null check (lesson_id ~ '^[a-z0-9-]+/[a-z0-9-]+$'),
  read_at timestamptz not null default now(),
  primary key (user_id, lesson_id)
);

-- A student reads and adds only their own rows. Nobody edits or removes them through the API; they
-- go only with the account.
alter table public.lesson_reads enable row level security;

create policy "Students see the lessons they have read"
  on public.lesson_reads for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Students store the lessons they have read"
  on public.lesson_reads for insert to authenticated
  with check ((select auth.uid()) = user_id);

-- Supabase grants every new public table to anon and authenticated by default. Nothing is stored
-- or read for someone who is not signed in, and signed-in students only add and read. The account
-- and the time are always the database's own.
revoke all on public.lesson_reads from anon, authenticated;
grant select, insert (lesson_id) on public.lesson_reads to authenticated;
