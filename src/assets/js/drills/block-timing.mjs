// When each block of a drill sounds, worked out from its published MusicXML by the contract the
// render endpoint answers (render-api.mjs): eight beats of count-in, then the score as many times
// over as asked, its eighths swung. The box uses it to say which chord a point of its bar is before
// there is a render to ask (#220), and the stand-in to answer with. Once a drill plays, the render's
// own times are what it follows; unit/drills/block-timing.test.mjs holds the two together.

import { isStraight, onsets, passBeats } from "./musicxml.mjs";
import { swung } from "./swing.mjs";

const COUNT_IN_BEATS = 8;

/**
 * What the timing needs of a score, whatever the tempo and the repeats: { starts, pass }, the beat
 * each block sounds on and the beats one pass lasts. Null for a file with nothing to play.
 */
export function readScoreTiming(xml) {
  const time = isStraight(xml) ? (beat) => beat : swung;
  const starts = onsets(xml).map(({ beat }) => time(beat));
  const pass = passBeats(xml);
  return starts.length && pass > 0 ? { starts, pass } : null;
}

/** That score's { countInBeats, durationSeconds, blocks }, as a render at this tempo has them. */
export function blockTiming({ starts, pass }, { tempo, repeats }) {
  const beat = 60 / tempo;
  return {
    countInBeats: COUNT_IN_BEATS,
    durationSeconds: (COUNT_IN_BEATS + repeats * pass) * beat, // where the music ends
    blocks: Array.from({ length: repeats }, (_, repeat) =>
      starts.map((start, index) => ({ repeat, index, startSeconds: (COUNT_IN_BEATS + repeat * pass + start) * beat })),
    ).flat(),
  };
}
