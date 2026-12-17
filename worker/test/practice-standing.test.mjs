import { test } from "node:test";
import assert from "node:assert/strict";
import { practiceStanding } from "../practice-standing.mjs";

// A student's standing in each exercise and key, worked out from their stored practice
// sessions (amypellegrini/jazzjamweb#116): whether it has been practised, how often, the
// repeats played in all, and the tempo and time of the latest run.
const session = (practisedAt, exerciseId, key, tempoBpm, repeats) => ({
  practised_at: practisedAt,
  exercise_id: exerciseId,
  key,
  tempo_bpm: tempoBpm,
  repeats,
});
const NEVER_ASKED = { status: null, statusTempoBpm: null, statusAt: null };

test("no sessions means nothing has been practised", () => {
  assert.deepEqual(practiceStanding([]), {});
});

test("sums the sessions and repeats per exercise and key, and keeps the latest run's tempo", () => {
  const standing = practiceStanding([
    session("2026-12-16T10:00:00Z", "block-chords/c6-positions", "Eb", 60, 4),
    session("2026-12-16T10:05:00Z", "block-chords/c6-positions", "Eb", 80, 8),
    session("2026-12-16T10:02:00Z", "block-chords/c6-positions", "C", 70, 1),
    session("2026-12-16T11:00:00Z", "block-chords/exercise-scale-chord-tones", "Eb", 90, 4),
  ]);

  assert.deepEqual(standing, {
    "block-chords/c6-positions": {
      Eb: { sessions: 2, repeats: 12, lastTempoBpm: 80, lastPractisedAt: "2026-12-16T10:05:00Z", ...NEVER_ASKED },
      C: { sessions: 1, repeats: 1, lastTempoBpm: 70, lastPractisedAt: "2026-12-16T10:02:00Z", ...NEVER_ASKED },
    },
    "block-chords/exercise-scale-chord-tones": {
      Eb: { sessions: 1, repeats: 4, lastTempoBpm: 90, lastPractisedAt: "2026-12-16T11:00:00Z", ...NEVER_ASKED },
    },
  });
});

test("the latest run is the latest in time, whatever order the sessions arrive in", () => {
  const standing = practiceStanding([
    session("2026-12-16T10:05:00+00:00", "block-chords/c6-positions", "Eb", 80, 4),
    session("2026-12-16T09:00:00+00:00", "block-chords/c6-positions", "Eb", 60, 4),
  ]);
  assert.equal(standing["block-chords/c6-positions"].Eb.lastTempoBpm, 80);
  assert.equal(standing["block-chords/c6-positions"].Eb.lastPractisedAt, "2026-12-16T10:05:00+00:00");
});

// A key's status is the student's latest answer to the self-assessment (#118), with the tempo of
// that run. Runs that were not asked leave it as it was; a key never asked has none.
const assessed = (practisedAt, key, tempoBpm, assessment) => ({
  ...session(practisedAt, "block-chords/c6-positions", key, tempoBpm, 4),
  assessment,
});

test("a key's status is its latest answer, at the tempo of that run", () => {
  const standing = practiceStanding([
    assessed("2026-12-16T10:00:00Z", "Eb", 80, "done"),
    assessed("2026-12-16T10:10:00Z", "Eb", 88, "attempted"),
    assessed("2026-12-16T10:05:00Z", "Eb", 84, "progress"),
    { ...session("2026-12-16T10:20:00Z", "block-chords/c6-positions", "Eb", 100, 1), assessment: null },
  ]);
  const eb = standing["block-chords/c6-positions"].Eb;
  assert.equal(eb.status, "attempted");
  assert.equal(eb.statusTempoBpm, 88);
  assert.equal(eb.lastTempoBpm, 100);
});

test("a key that was never assessed has no status", () => {
  const standing = practiceStanding([
    { ...session("2026-12-16T10:00:00Z", "block-chords/c6-positions", "C", 60, 1), assessment: null },
  ]);
  assert.equal(standing["block-chords/c6-positions"].C.status, null);
  assert.equal(standing["block-chords/c6-positions"].C.statusTempoBpm, null);
});
