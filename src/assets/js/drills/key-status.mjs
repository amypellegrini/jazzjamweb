// How a drill's keys show the student's standing: the tempo and colour of each key's latest
// self-assessment (#118). Shared by the Drills box (drills-box.mjs) and the dashboard
// (dashboard.mjs), so a key reads the same in both. The markup is
// src/_includes/block-chords/drills-keys.njk, the colours are in drills.css.

// The practice-session API (worker/practice.mjs). It answers only a signed-in student; anyone
// else gets 401 signed_out (503 in an outage, 404 where no Worker runs).
export const SESSIONS = "/api/practice-sessions";

// What a key's status reads as, and the mark before its tempo on the key.
const STATUS = {
  done: { words: "done", mark: "✓ " },
  progress: { words: "in progress", mark: "" },
  attempted: { words: "attempted", mark: "↓ " },
};

/** Shows a key's latest self-assessment, { status, tempo }, or that it has none yet. */
export function showKeyStatus(el, chord, assessed) {
  const tempo = el.querySelector(".drills-key-tempo");
  if (assessed) {
    const { words, mark } = STATUS[assessed.status];
    el.dataset.status = assessed.status;
    el.setAttribute("aria-label", `${chord}, ${words} at ${assessed.tempo} bpm`);
    tempo.textContent = `${mark}${assessed.tempo}`;
  } else {
    delete el.dataset.status;
    el.setAttribute("aria-label", `${chord}, not started`);
    tempo.textContent = "–";
  }
}

/** key -> { status, tempo } of every assessed key, from one exercise's standing in the API. */
export function keyStatuses(exerciseStanding = {}) {
  const statuses = {};
  for (const [key, { status, statusTempoBpm }] of Object.entries(exerciseStanding))
    if (status) statuses[key] = { status, tempo: statusTempoBpm };
  return statuses;
}

/**
 * The student's standing in every exercise, and who they are: "signed-in", "signed-out" (the
 * Worker said so), or "unknown" (an outage, a failed request or any other answer).
 */
export async function loadStanding() {
  try {
    const response = await fetch(SESSIONS, { headers: { accept: "application/json" } });
    if (response.status === 401)
      return { who: (await response.json())?.error === "signed_out" ? "signed-out" : "unknown", standing: {} };
    if (!response.ok) return { who: "unknown", standing: {} };
    const { standing } = await response.json();
    return { who: "signed-in", standing: standing ?? {} };
  } catch {
    return { who: "unknown", standing: {} };
  }
}
