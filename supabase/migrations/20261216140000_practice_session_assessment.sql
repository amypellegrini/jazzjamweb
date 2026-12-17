-- The student's own answer to a drill run (amypellegrini/jazzjamweb#118). After a run of four or
-- more repeats the Drills box asks "Were you able to play at least 4 reps at {tempo} bpm without
-- committing mistakes?", and the answer is kept on that run's session:
--
--   done       Yes
--   progress   Almost, I had a few mistakes. I need more reps
--   attempted  I can't play this exercise
--
-- A run that was not asked (fewer than four repeats) has none. A key's status is its latest
-- answer, worked out from the sessions like the rest of a student's standing.
alter table public.practice_sessions
  add column assessment text check (assessment in ('done', 'progress', 'attempted')),
  add constraint practice_sessions_assessment_after_four_repeats check (assessment is null or repeats >= 4);

-- Column-level grants: the student may now also store the answer.
grant insert (assessment) on public.practice_sessions to authenticated;
