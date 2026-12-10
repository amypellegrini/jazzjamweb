import { test } from "node:test";
import assert from "node:assert/strict";
import { onsets, passBeats } from "../../src/assets/js/drills/musicxml.mjs";

// A grand-staff score as the sheet music generator writes it: the right hand, a <backup> to the
// start of the bar, then the left hand under it.
const note = (step, octave, duration, { chord = false, alter = 0, staff = 1, tie } = {}) =>
  `<note>${chord ? "<chord/>" : ""}<pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ""}` +
  `<octave>${octave}</octave></pitch><duration>${duration}</duration>${tie ? `<tie type="${tie}"/>` : ""}` +
  `<voice>1</voice><type>quarter</type><staff>${staff}</staff></note>`;
const rest = (duration, staff = 1) =>
  `<note><rest/><duration>${duration}</duration><voice>1</voice><staff>${staff}</staff></note>`;
const score = (...measures) =>
  `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part id="P1">` +
  measures.map((m, i) => `<measure number="${i + 1}">${m}</measure>`).join("") +
  `</part></score-partwise>`;
const attributes = `<attributes><divisions>2</divisions><key><fifths>-2</fifths></key></attributes>`;

test("counts the notes of a chord, in both hands, as one onset", () => {
  const xml = score(
    attributes +
      note("B", 4, 2, { alter: -1 }) + note("G", 4, 2, { chord: true }) +
      note("D", 5, 6) + note("B", 5, 6, { chord: true, alter: -1 }) +
      `<backup><duration>8</duration></backup>` +
      note("B", 3, 2, { alter: -1, staff: 2 }) + note("D", 4, 6, { staff: 2 }),
  );
  assert.deepEqual(onsets(xml), [
    { beat: 0, pitches: [70, 67, 58], top: 70 },
    { beat: 1, pitches: [74, 82, 62], top: 82 },
  ]);
  assert.equal(passBeats(xml), 4);
});

test("skips rests and the held half of a tie, and keeps counting across bars", () => {
  const xml = score(
    attributes + rest(2) + note("C", 5, 4) + note("C", 5, 2, { tie: "start" }),
    note("C", 5, 2, { tie: "stop" }) + note("E", 5, 6),
  );
  assert.deepEqual(
    onsets(xml).map(({ beat, top }) => [beat, top]),
    [
      [1, 72],
      [3, 72],
      [5, 76],
    ],
  );
  assert.equal(passBeats(xml), 8);
});

test("moves on past a <forward> gap in a voice", () => {
  const xml = score(attributes + `<forward><duration>4</duration></forward>` + note("G", 4, 4));
  assert.deepEqual(onsets(xml), [{ beat: 2, pitches: [67], top: 67 }]);
});

test("finds nothing to play in a score with no notes", () => {
  assert.deepEqual(onsets(score(attributes + rest(8))), []);
  assert.deepEqual(onsets("not music"), []);
});
