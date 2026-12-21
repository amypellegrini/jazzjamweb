// Scale runs read from a rendered MusicXML score, with the clef each one is written in, for the
// test that holds the course's notation to the owner's readability rule (sign-off, 21-12-2026):
// a scale starts from the note that puts most of it on the staff, without ledger lines, and where
// no octave does, the staff changes clef.
const LETTERS = "CDEFGAB";
const tag = (xml, name) => xml.match(new RegExp(`<${name}>([^<]*)</${name}>`))?.[1];

// The diatonic steps each clef writes without a ledger line: the five lines, the spaces between
// them, and the space just outside the top and bottom lines (D4 to G5 in treble, F2 to B3 in bass).
const step = ({ letter, octave }) => octave * 7 + LETTERS.indexOf(letter);
const ON_STAFF = { G: [step({ letter: "D", octave: 4 }), step({ letter: "G", octave: 5 })], F: [step({ letter: "F", octave: 2 }), step({ letter: "B", octave: 3 })] };
export const onStaff = (note, clef) => step(note) >= ON_STAFF[clef][0] && step(note) <= ON_STAFF[clef][1];
export const name = ({ letter, alter, octave }) => `${letter}${{ "-1": "b", "1": "#" }[alter] ?? ""}${octave}`;

// Every run of the score: per bar and staff, the notes of a staff that plays one note at a time
// (no block), at least four of them, with the clef in force on that staff in that bar. Blocks are
// voicings, not scales, so a staff with a block in the bar is no run.
export function runs(xml) {
  const clefs = {};
  const staves = Number(tag(xml, "staves") ?? 1);
  const out = [];
  for (const [, number, measure] of xml.matchAll(/<measure number="(\d+)"[^>]*>(.*?)<\/measure>/gs)) {
    const onsets = {}; // staff -> [[note, ...], ...]
    for (const [el] of measure.matchAll(/<clef(?: number="\d+")?>.*?<\/clef>|<note[ >].*?<\/note>/gs)) {
      if (el.startsWith("<clef")) {
        clefs[el.match(/number="(\d+)"/)?.[1] ?? "1"] = tag(el, "sign");
        continue;
      }
      const staff = tag(el, "staff") ?? "1";
      const list = (onsets[staff] ??= []);
      if (el.includes("<rest/>")) { list.push([]); continue; }
      const note = { letter: tag(el, "step"), alter: tag(el, "alter") ?? "0", octave: Number(tag(el, "octave")) };
      if (el.includes("<chord/>")) list[list.length - 1].push(note);
      else list.push([note]);
    }
    for (const [staff, list] of Object.entries(onsets)) {
      const sounding = list.filter((o) => o.length);
      if (sounding.length < 4 || sounding.some((o) => o.length > 1)) continue;
      out.push({ measure: Number(number), staff: Number(staff), staves, clef: clefs[staff], notes: sounding.map(([n]) => n) });
    }
  }
  return out;
}

// How readable a run is in a clef: the notes it puts on the staff, then whether it starts on it.
const shift = (notes, octaves) => notes.map((n) => ({ ...n, octave: n.octave + octaves }));
const readability = (notes, clef) => [notes.filter((n) => onStaff(n, clef)).length, onStaff(notes[0], clef) ? 1 : 0];
const better = ([a, b], [c, d]) => a > c || (a === c && b > d);

// The rule itself: what is wrong with each run of a score, if anything. A run is wrong when the
// other clef reads it better, or, in a melody-only score (one staff, so the octave is free), when
// the octave above or below does. On a grand staff the octave is not free: the left hand doubles
// the right, so only the clef can change.
export function unreadable(xml) {
  return runs(xml).flatMap(({ measure, staff, staves, clef, notes }) => {
    const here = readability(notes, clef);
    const alternatives = [[clef === "G" ? "F" : "G", notes]];
    if (staves === 1) alternatives.push([clef, shift(notes, 1)], [clef, shift(notes, -1)]);
    return alternatives
      .filter(([c, ns]) => better(readability(ns, c), here))
      .map(([c, ns]) => `m${measure} staff ${staff}: ${notes.map(name).join(" ")} in ${clef} clef reads better as ${ns.map(name).join(" ")} in ${c} clef`);
  });
}
