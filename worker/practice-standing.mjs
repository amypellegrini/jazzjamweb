// A student's standing in each exercise and key, worked out from their stored practice
// sessions (rows of public.practice_sessions, see supabase/migrations/). Only exercises
// and keys that have been practised appear; anything absent has not been started.
//
//   { [exercise_id]: { [key]: { sessions, repeats, lastTempoBpm, lastPractisedAt,
//                               status, statusTempoBpm, statusAt } } }
//
// status is the latest self-assessment (#118): done, progress or attempted, with the tempo and
// time of the run it answered. Runs that were not asked leave it alone; null if never asked.
const later = (a, b) => !b || Date.parse(a) >= Date.parse(b);

export function practiceStanding(sessions) {
  const standing = {};
  for (const session of sessions) {
    const exercise = (standing[session.exercise_id] ??= {});
    const current = exercise[session.key];
    const isLatest = later(session.practised_at, current?.lastPractisedAt);
    const isLatestStatus = session.assessment != null && later(session.practised_at, current?.statusAt);
    exercise[session.key] = {
      sessions: (current?.sessions ?? 0) + 1,
      repeats: (current?.repeats ?? 0) + session.repeats,
      lastTempoBpm: isLatest ? session.tempo_bpm : current.lastTempoBpm,
      lastPractisedAt: isLatest ? session.practised_at : current.lastPractisedAt,
      status: isLatestStatus ? session.assessment : (current?.status ?? null),
      statusTempoBpm: isLatestStatus ? session.tempo_bpm : (current?.statusTempoBpm ?? null),
      statusAt: isLatestStatus ? session.practised_at : (current?.statusAt ?? null),
    };
  }
  return standing;
}
