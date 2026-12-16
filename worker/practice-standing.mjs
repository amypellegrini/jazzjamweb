// A student's standing in each exercise and key, worked out from their stored practice
// sessions (rows of public.practice_sessions, see supabase/migrations/). Only exercises
// and keys that have been practised appear; anything absent has not been started.
//
//   { [exercise_id]: { [key]: { sessions, repeats, lastTempoBpm, lastPractisedAt } } }
export function practiceStanding(sessions) {
  const standing = {};
  for (const session of sessions) {
    const exercise = (standing[session.exercise_id] ??= {});
    const current = exercise[session.key];
    const isLatest = !current || Date.parse(session.practised_at) >= Date.parse(current.lastPractisedAt);
    exercise[session.key] = {
      sessions: (current?.sessions ?? 0) + 1,
      repeats: (current?.repeats ?? 0) + session.repeats,
      lastTempoBpm: isLatest ? session.tempo_bpm : current.lastTempoBpm,
      lastPractisedAt: isLatest ? session.practised_at : current.lastPractisedAt,
    };
  }
  return standing;
}
