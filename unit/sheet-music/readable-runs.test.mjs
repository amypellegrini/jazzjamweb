import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { name, runs, unreadable } from "./staff-runs.mjs";

// Owner's editorial rule (sign-off of #104, 21-12-2026): "Notation should always prioritise
// readibility, scales should always start from a note that places most of the scale in the staff
// without the need of additional lines. When this is not possible ... a bass or treble clef change
// can be used." Read straight from the rendered MusicXML of Part 4, the files the site publishes.
const dir = path.join(import.meta.dirname, "../../src/assets/articles/block-chords");
const part4 = readdirSync(dir).filter((f) => f.endsWith(".musicxml") && f.includes("progression-"));
const read = (f) => readFileSync(path.join(dir, f), "utf8");

// The rule on hand-made scores, so it is known to catch what it is for.
const noteXml = (n, staff) => {
  const [, letter, octave] = n.match(/([A-G])(\d)/);
  return `<note><pitch><step>${letter}</step><octave>${octave}</octave></pitch><duration>1</duration><staff>${staff}</staff></note>`;
};
const clefXml = (staff, sign) => `<clef number="${staff}"><sign>${sign}</sign><line>${sign === "G" ? 2 : 4}</line></clef>`;
const grand = (lhClef, lh) =>
  `<measure number="1"><attributes><staves>2</staves>${clefXml(1, "G")}${clefXml(2, lhClef)}</attributes>${lh.map((n) => noteXml(n, 2)).join("")}</measure>`;
const melody = (ns) =>
  `<measure number="1"><attributes><clef><sign>G</sign><line>2</line></clef></attributes>${ns.map((n) => noteXml(n, 1)).join("")}</measure>`;

test("the rule flags a melody an octave too high, and passes it an octave lower", () => {
  assert.equal(unreadable(melody(["D5", "E5", "F5", "G5", "A5", "B5", "C6"])).length, 1);
  assert.deepEqual(unreadable(melody(["D4", "E4", "F4", "G4", "A4", "B4", "C5"])), []);
});

test("the rule flags a left-hand G7 run on treble ledger lines, and passes it in the bass clef", () => {
  const g7 = ["G3", "A3", "B3", "C4", "D4", "E4", "F4"];
  assert.equal(unreadable(grand("G", g7)).length, 1);
  assert.deepEqual(unreadable(grand("F", g7)), []);
});

for (const file of part4) {
  test(`${file}: every scale run reads on the staff`, () => {
    assert.deepEqual(unreadable(read(file)), []);
  });
}

// The cases the owner named, pinned to the notes and clefs they asked for.
const startsOf = (file) => runs(read(file)).map(({ measure, staff, clef, notes }) => `m${measure} s${staff} ${clef} ${name(notes[0])}`);

test("Example 61: Dorian from D4, Mixolydian from G4, sixth-diminished from C4, then C5", () => {
  const xml = read("progression-line.musicxml");
  assert.deepEqual(startsOf("progression-line.musicxml"), ["m1 s1 G D4", "m2 s1 G G4", "m3 s1 G C4"]);
  const last = [...xml.matchAll(/<measure number="4".*?<\/measure>/gs)][0][0];
  assert.match(last, /<step>C<\/step><octave>5<\/octave>/);
});

test("Example 62: the left-hand G7 run in the bass clef, Dm7 and C6 in the treble clef", () => {
  assert.deepEqual(startsOf("exercise-progression-scales.musicxml"), ["m1 s2 G D4", "m2 s2 F G3", "m3 s2 G C4"]);
});
