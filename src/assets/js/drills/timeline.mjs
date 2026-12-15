// Where a drill is at a given moment of its render: the one place that turns the clock's time
// into "which repeat, which block". The cursor, the repeat counter and the end of the run all
// read this, so they cannot disagree with each other or with the audio on that clock.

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
    while (at + 1 < blocks.length && blocks[at + 1].startSeconds <= seconds) at++;
  }
  const { repeat, index } = blocks[at];
  return {
    phase: seconds >= durationSeconds ? "ended" : "playing",
    repeat,
    index,
    progress: Math.min(1, (seconds - first) / (durationSeconds - first)),
  };
}
