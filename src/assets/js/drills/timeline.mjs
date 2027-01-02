// Where a drill is at a given moment of its render: the one place that turns the clock's time
// into "which repeat, which block". The cursor, the repeat counter and the end of the run all
// read this, so they cannot disagree with each other or with the audio on that clock.

// Shorter than anything heard: two times this close are one moment, worked out two ways.
const SAME = 1e-6;

/**
 * @param render  { durationSeconds, blocks: [{ repeat, index, startSeconds }] } in playing order
 * @param seconds time since the stems started
 * @returns { phase: "count-in" | "playing" | "ended", repeat, index, progress }
 *          index is -1 during the count-in; progress runs 0 to 1 over the played part.
 */
export function positionAt(render, seconds) {
  const { blocks, durationSeconds } = render;
  const first = blocks[0].startSeconds;
  if (seconds < first) return { phase: "count-in", repeat: 0, index: -1, progress: 0 };
  let at = blocks.length - 1;
  if (seconds < durationSeconds) {
    at = 0;
    while (at + 1 < blocks.length && blocks[at + 1].startSeconds <= seconds + SAME) at++;
  }
  const { repeat, index } = blocks[at];
  return {
    phase: seconds >= durationSeconds ? "ended" : "playing",
    repeat,
    index,
    progress: Math.min(1, (seconds - first) / (durationSeconds - first)),
  };
}

/** The moment of the render at a point of its played part, 0 to 1: positionAt's progress, back. */
export function secondsAt({ blocks, durationSeconds }, progress) {
  const first = blocks[0].startSeconds;
  return first + progress * (durationSeconds - first);
}

/**
 * Counts the times a run has been through the exercise: the repeats played from their start to
 * their end, however often each was. A jump forward leaves out the repeats it skipped any part of.
 * One back inside the repeat being played skips nothing of it.
 *
 * @param from where the run starts, in seconds of the render; the count-in belongs to no repeat
 */
export function timesThrough({ blocks, durationSeconds }, from) {
  const starts = blocks.filter((block, i) => block.repeat !== blocks[i - 1]?.repeat).map((block) => block.startSeconds);
  const ends = [...starts.slice(1), durationSeconds];
  let times = 0;
  let since = from; // the music has been played without a gap from here

  const upTo = (at) => times + starts.filter((start, i) => since <= start + SAME && at >= ends[i] - SAME).length;
  return {
    /** The run left the music at `at`, and goes on from `to`. */
    jump(at, to) {
      times = upTo(at);
      const begun = starts.filter((start) => start <= at).at(-1);
      const inside = at < durationSeconds && begun <= to && to <= at;
      since = inside ? Math.min(to, Math.max(since, begun)) : to;
    },
    /** How many times, with the run at `at`. */
    upTo,
  };
}

// The count-in the engine renders: eight beats, clicked as two half notes, then four quarters. The
// student counts it "1... 2... 1, 2, 3, 4", so there are six clicks, and six stops, not eight.
const COUNT_IN_BEATS = 8;
const CLICKS = [
  { beat: 0, number: 1 },
  { beat: 2, number: 2 },
  { beat: 4, number: 1 },
  { beat: 5, number: 2 },
  { beat: 6, number: 3 },
  { beat: 7, number: 4 },
];
/** Where each click falls along the count-in bar, 0 to 1. */
export const COUNT_IN_STOPS = CLICKS.map(({ beat }) => beat / COUNT_IN_BEATS);

/**
 * How far through the count-in a moment of the render is, for the bar that shows it.
 *
 * @returns { passed, number, progress }, or null when the count-in is not the eight beats above.
 *          `passed` is how many clicks have sounded; `number` the one being counted, null once
 *          the first block starts; `progress` runs 0 to 1, reaching 1 as the first block starts.
 */
export function countInAt({ countInBeats, blocks }, seconds) {
  if (countInBeats !== COUNT_IN_BEATS) return null;
  const first = blocks[0].startSeconds;
  if (seconds >= first) return { passed: CLICKS.length, number: null, progress: 1 };
  const progress = seconds / first;
  // Compared in seconds, as the clicks are placed, so a click's own instant is never missed.
  const passed = CLICKS.filter(({ beat }) => seconds >= (beat * first) / COUNT_IN_BEATS).length;
  return { passed, number: CLICKS[passed - 1].number, progress };
}
