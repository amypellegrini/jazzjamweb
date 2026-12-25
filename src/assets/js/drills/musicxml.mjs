// Reads the note onsets of a drill's published MusicXML (scripts/sheet-music/block-chords.py
// writes one per key, beside the SVG MuseScore engraved from it).
//
// An onset is a moment some note starts: the notes of a chord, in either hand, start together and
// count once; rests and the held half of a tie start nothing. The render endpoint returns one
// block per onset of the same file (contract v2, amypellegrini/musicpracticepro#859), so this is
// what the stand-in plays and what the cursor's positions are checked against.
//
// Written for the score-partwise files the generator writes: one part, <backup>/<forward> between
// the hands, a quarter note for a beat. No DOM needed, so it runs in the page and under Node.

const STEPS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const tag = (xml, name) => xml.match(new RegExp(`<${name}>([^<]*)</${name}>`))?.[1];

/** Walks the score: every note with the time (in divisions) it starts at. */
function walk(xml) {
  const divisions = Number(tag(xml, "divisions")) || 1;
  const notes = [];
  let end = 0; // where the music ends
  let measureStart = 0;
  for (const [, measure] of xml.matchAll(/<measure\b[^>]*>([\s\S]*?)<\/measure>/g)) {
    let at = measureStart;
    let last = at; // where the previous note started, for the notes of a chord
    let longest = measureStart;
    for (const [item, name] of measure.matchAll(/<(note|backup|forward)\b[\s\S]*?<\/\1>/g)) {
      const duration = Number(tag(item, "duration")) || 0;
      if (name === "backup") at -= duration;
      else if (name === "forward") at += duration;
      else {
        const chord = /<chord\s*\/>/.test(item);
        const start = chord ? last : at;
        const step = tag(item, "step");
        const tied = /<tie\s+type="stop"\s*\/>/.test(item);
        if (step && !/<rest\b/.test(item))
          notes.push({
            at: start,
            tied,
            midi: (Number(tag(item, "octave")) + 1) * 12 + STEPS[step] + (Number(tag(item, "alter")) || 0),
          });
        if (!chord) at += duration;
        last = start;
      }
      longest = Math.max(longest, at);
    }
    measureStart = longest;
    end = Math.max(end, longest);
  }
  return { divisions, notes, end };
}

/**
 * The onsets in score order: { beat, pitches, top }, `beat` counted in quarter notes from the
 * start, `pitches` the MIDI numbers that start there (in score order), `top` the highest of them.
 */
export function onsets(xml) {
  const { divisions, notes } = walk(xml);
  const byTime = new Map();
  for (const { at, midi, tied } of notes) {
    if (tied) continue;
    if (!byTime.has(at)) byTime.set(at, []);
    byTime.get(at).push(midi);
  }
  return [...byTime.entries()]
    .sort(([a], [b]) => a - b)
    .map(([at, pitches]) => ({ beat: at / divisions, pitches, top: Math.max(...pitches) }));
}

/** How many beats one pass of the score lasts. */
export function passBeats(xml) {
  const { divisions, end } = walk(xml);
  return end / divisions;
}

/** Whether the score says it is played in even (straight) eighths instead of swung. */
export function isStraight(xml) {
  return /<swing>\s*<straight\s*\/>\s*<\/swing>/.test(xml);
}
