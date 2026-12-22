// The swing of a drill, for the stand-in. The render endpoint swings its own audio at this same
// ratio (swingTime in the JazzJam engine), and the course's examples are rendered with it too
// (SWING in scripts/sheet-music/block-chords.py): the offbeat eighth sounds two thirds of the way
// into its beat, at every tempo. The scores are written in even eighths.
export const SWING = 2 / 3;

/**
 * When a moment of the score sounds, both in beats from its start. The first half of each beat
 * stretches to SWING and the second half takes the rest, so the beats themselves do not move.
 */
export function swung(beat) {
  const start = Math.floor(beat);
  const into = beat - start;
  return start + (into <= 0.5 ? into * 2 * SWING : SWING + (into - 0.5) * 2 * (1 - SWING));
}
