import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

// Part 5, "Consolidating the 2 5 1" (amypellegrini/jazzjamweb#105): every run of Part 4 played
// descending, plus the one harmonisation Part 4 leaves out, Part 1's 2 5 1 passing tones on the
// 1 chord (the sixth degree as Dm7, approached chromatically). Read from the rendered MusicXML,
// the files the site publishes, and held against Part 4's own scores: a descending run is its
// ascending run in reverse wherever the harmonisation does not depend on direction, and differs
// from it only where a chromatic approach does.
const dir = path.join(import.meta.dirname, "../../src/assets/articles/block-chords");
const STEP = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const ACC = { "-2": "bb", "-1": "b", "0": "", "1": "#" };
const tag = (xml, name) => xml.match(new RegExp(`<${name}>([^<]*)</${name}>`))?.[1];

const symbolOf = (el) => {
  const root = tag(el, "root-step") + ACC[tag(el, "root-alter") ?? "0"];
  const kind = el.match(/<kind text="([^"]*)"/)?.[1] ?? "";
  const bass = tag(el, "bass-step");
  return `${root}${kind}${bass ? `/${bass}${ACC[tag(el, "bass-alter") ?? "0"]}` : ""}`;
};

// A score bar by bar: each onset's right-hand and left-hand notes (name with octave, midi,
// colour), its note type and the chord symbol written on it.
function read(key) {
  const file = path.join(dir, `${key}.musicxml`);
  assert.ok(existsSync(file), `${key}.musicxml is rendered`);
  const xml = readFileSync(file, "utf8");
  return [...xml.matchAll(/<measure number="\d+"[^>]*>(.*?)<\/measure>/gs)].map(([, measure]) => {
    const onsets = [];
    const count = { 1: 0, 2: 0 };
    let pending = null;
    for (const [el] of measure.matchAll(/<harmony>.*?<\/harmony>|<note[ >].*?<\/note>/gs)) {
      if (el.startsWith("<harmony>")) { pending = symbolOf(el); continue; }
      const staff = Number(tag(el, "staff") ?? 1);
      if (!el.includes("<chord/>")) count[staff]++;
      const onset = (onsets[count[staff] - 1] ??= { rh: [], lh: [], type: tag(el, "type"), symbol: null });
      if (pending && staff === 1) { onset.symbol = pending; pending = null; }
      if (el.includes("<rest/>")) continue;
      const step = tag(el, "step"), alter = tag(el, "alter") ?? "0", octave = Number(tag(el, "octave"));
      (staff === 1 ? onset.rh : onset.lh).push({
        name: `${step}${ACC[alter]}${octave}`,
        pitch: `${step}${ACC[alter]}`,
        midi: octave * 12 + STEP[step] + Number(alter),
        colour: el.match(/<note color="([^"]*)"/)?.[1] ?? null,
      });
    }
    return onsets;
  });
}
const top = (notes) => notes.reduce((a, b) => (b.midi > a.midi ? b : a));
// The melody: the top of the block, or, where the right hand rests, the left hand's note an
// octave higher (the left hand doubles the melody an octave lower).
const melody = (o) => (o.rh.length ? top(o.rh) : { ...top(o.lh), midi: top(o.lh).midi + 12 });
const line = (score) => score.map((bar) => bar.map((o) => melody(o).pitch));
// Everything an onset sounds, both hands, lowest first: what makes two blocks the same block.
const sounds = (o) => [...o.rh, ...o.lh].sort((a, b) => a.midi - b.midi).map((n) => n.name).join(" ");
const pitches = (o) => [...new Set(o.rh.map((n) => n.pitch))].sort();
const at = (bar, pitch) => {
  const found = bar.filter((o) => melody(o).pitch === pitch);
  assert.equal(found.length, 1, `one block on ${pitch}`);
  return found[0];
};
const shifted = (o, semitones) => o.rh.map((n) => n.midi + semitones).sort((a, b) => a - b);
const midis = (o) => o.rh.map((n) => n.midi).sort((a, b) => a - b);

// Each run of Part 4 and its descending lesson in Part 5: [Part 4 score, Part 5 score].
const MIRRORS = [
  ["exercise-progression-chord-tones", "exercise-progression-descending-chord-tones"],
  ["progression-line", "progression-descending-line"],
  ["exercise-progression-scales", "exercise-progression-descending-scales"],
  ["progression-diminished", "progression-descending-diminished"],
  ["exercise-progression-diminished", "exercise-progression-descending-diminished"],
  ["progression-diatonic", "progression-descending-diatonic"],
  ["exercise-progression-diatonic", "exercise-progression-descending-diatonic"],
  ["progression-chromatic", "progression-descending-chromatic"],
  ["exercise-progression-chromatic", "exercise-progression-descending-chromatic"],
];
// The variant Part 4 leaves out, ascending and descending, each as an example and an exercise.
const VARIANT_UP = ["progression-two-five-one", "exercise-progression-two-five-one"];
const VARIANT_DOWN = ["progression-descending-two-five-one", "exercise-progression-descending-two-five-one"];
const PART5 = [...MIRRORS.map(([, down]) => down), ...VARIANT_UP, ...VARIANT_DOWN];

const DOWN = [
  ["C", "B", "A", "G", "F", "E", "D"],
  ["F", "E", "D", "C", "B", "A", "G"],
  ["C", "B", "A", "Ab", "G", "F", "E", "D"],
  ["C"],
];
const TONES_DOWN = [["C", "A", "F", "D"], ["F", "D", "B", "G"], ["C", "A", "G", "E"], ["C"]];

for (const [up, down] of MIRRORS) {
  test(`${down} is ${up} descending`, () => {
    const ascending = read(up);
    const descending = read(down);
    assert.equal(descending.length, 4);
    // Each chord's scale from its seventh down to its root (C6 from the top C), then the low C.
    assert.deepEqual(line(descending), up.endsWith("chord-tones") ? TONES_DOWN : DOWN);
    // The same rhythm as the ascending run, bar for bar.
    assert.deepEqual(descending.map((bar) => bar.map((o) => o.type)), ascending.map((bar) => bar.map((o) => o.type)));
    // Every bar descends, and each bar's last note leads on: the final C is the lowest of its scale.
    for (const [i, bar] of descending.entries())
      for (let j = 1; j < bar.length; j++)
        assert.ok(melody(bar[j]).midi < melody(bar[j - 1]).midi, `bar ${i + 1} note ${j + 1} descends`);
    assert.ok(melody(descending[3][0]).midi < melody(descending[2].at(-1)).midi, "ends below the C6 bar");
    assert.equal(melody(descending[3][0]).midi + 12, melody(descending[2][0]).midi, "an octave below the top C");
  });
}

// Chord tones, scales, diminished and diatonic passing tones take the same chord in both
// directions, so the descending run is the ascending run's own blocks in reverse order: the Dm7
// bar, the G7 bar, and the C6 bar with its closing C (the top C opens it, the low C closes it).
for (const [up, down] of MIRRORS.filter(([up]) => !up.includes("chromatic"))) {
  test(`${down} plays the blocks of ${up} in reverse`, () => {
    const ascending = read(up).map((bar) => bar.map(sounds));
    const descending = read(down).map((bar) => bar.map(sounds));
    assert.deepEqual(descending[0], ascending[0].toReversed());
    assert.deepEqual(descending[1], ascending[1].toReversed());
    assert.deepEqual([...descending[2], ...descending[3]], [...ascending[2], ...ascending[3]].toReversed());
  });
}

// Chromatic approaches depend on direction: descending, a passing tone a half step above a chord
// tone takes that chord tone's block a half step higher (Parts 1 and 3). Dm7 has none, so its bar
// is the diatonic one; over G7 it is C (above B); over C6, A flat (above G) and F (above E).
for (const [key, diatonic] of [
  ["progression-descending-chromatic", "progression-descending-diatonic"],
  ["exercise-progression-descending-chromatic", "exercise-progression-descending-diatonic"],
]) {
  test(`${key} approaches from a half step above, and is diatonic everywhere else`, () => {
    const chromatic = read(key);
    const plain = read(diatonic).map((bar) => bar.map(sounds));
    const approaches = [[], ["C"], ["Ab", "F"]];
    const targets = { C: "B", Ab: "G", F: "E" };
    for (const i of [0, 1, 2]) {
      for (const [j, o] of chromatic[i].entries()) {
        const pitch = melody(o).pitch;
        if (!approaches[i].includes(pitch)) { assert.equal(sounds(o), plain[i][j], `bar ${i + 1} ${pitch}`); continue; }
        assert.equal(melody(chromatic[i][j + 1]).pitch, targets[pitch], `${pitch} leads to ${targets[pitch]}`);
        assert.deepEqual(midis(o), shifted(chromatic[i][j + 1], 1), `${pitch} is its target a half step higher`);
      }
    }
    assert.deepEqual(sounds(chromatic[3][0]), plain[3][0]);
    // Spelled as the chords they are: A flat 7 over C, B flat minor 7 over A flat and over F.
    assert.deepEqual(pitches(at(chromatic[1], "C")), ["Ab", "C", "Eb", "Gb"]);
    assert.deepEqual(pitches(at(chromatic[2], "Ab")), ["Ab", "Bb", "Db", "F"]);
    assert.deepEqual(pitches(at(chromatic[2], "F")), ["Ab", "Bb", "Db", "F"]);
  });
}

// The missing variant (the issue's example): over C6, Part 1's 2 5 1 passing tones. D, F and B
// take G7, the sixth degree takes Dm7 instead of Am7, and the chromatic passing tone, G sharp,
// approaches it as Dm7's own block a half step lower, C sharp minor 7. The Dm7 and G7 bars are
// Part 4's chromatic ones.
const G7 = ["B", "D", "F", "G"], DM7 = ["A", "C", "D", "F"], C6 = ["A", "C", "E", "G"];
for (const key of VARIANT_UP) {
  test(`${key} harmonises the sixth degree as Dm7, approached by C sharp minor 7`, () => {
    const score = read(key);
    const chromatic = read("progression-chromatic").map((bar) => bar.map(sounds));
    assert.deepEqual(score[0].map(sounds), chromatic[0]);
    assert.deepEqual(score[1].map(sounds), chromatic[1]);
    assert.deepEqual(score[3].map(sounds), chromatic[3]);
    assert.deepEqual(line(score)[2], ["C", "D", "E", "F", "G", "G#", "A", "B"]);
    const bar = score[2];
    for (const p of ["C", "E", "G"]) assert.deepEqual(pitches(at(bar, p)), C6, `C6 on ${p}`);
    for (const p of ["D", "F", "B"]) assert.deepEqual(pitches(at(bar, p)), G7, `G7 on ${p}`);
    assert.deepEqual(pitches(at(bar, "A")), DM7);
    assert.deepEqual(pitches(at(bar, "G#")), ["B", "C#", "E", "G#"]);
    assert.deepEqual(midis(at(bar, "G#")), shifted(at(bar, "A"), -1), "a half step below its target");
    for (let j = 1; j < bar.length; j++) assert.ok(melody(bar[j]).midi > melody(bar[j - 1]).midi);
  });
}
// Descending, every note keeps its chord except the chromatic passing tone: A flat approaches
// the C6 on G from a half step above, as D flat 6 over A flat (Part 1, Lesson 6).
for (const key of VARIANT_DOWN) {
  test(`${key} keeps Dm7 on the sixth degree and approaches C6 over G from above`, () => {
    const score = read(key);
    const chromatic = read("progression-descending-chromatic").map((bar) => bar.map(sounds));
    assert.deepEqual(score[0].map(sounds), chromatic[0]);
    assert.deepEqual(score[1].map(sounds), chromatic[1]);
    assert.deepEqual(score[3].map(sounds), chromatic[3]);
    assert.deepEqual(line(score)[2], DOWN[2]);
    const bar = score[2];
    for (const p of ["C", "E", "G"]) assert.deepEqual(pitches(at(bar, p)), C6, `C6 on ${p}`);
    for (const p of ["D", "F", "B"]) assert.deepEqual(pitches(at(bar, p)), G7, `G7 on ${p}`);
    assert.deepEqual(pitches(at(bar, "A")), DM7);
    assert.deepEqual(pitches(at(bar, "Ab")), ["Ab", "Bb", "Db", "F"]);
    assert.deepEqual(midis(at(bar, "Ab")), shifted(at(bar, "G"), 1), "a half step above its target");
    for (let j = 1; j < bar.length; j++) assert.ok(melody(bar[j]).midi < melody(bar[j - 1]).midi);
  });
}

// Playable as locked hands: four notes in the right hand within an octave, the left hand doubling
// the melody an octave lower, on every block of every Part 5 score.
for (const key of PART5.filter((k) => !k.endsWith("-line"))) {
  test(`${key}: every block is a locked-hands shape`, () => {
    let blocks = 0;
    for (const bar of read(key))
      for (const o of bar) {
        assert.equal(o.lh.length, 1, "one left-hand note");
        if (!o.rh.length) continue; // the scales exercise: the left hand alone on a passing tone
        blocks++;
        assert.equal(o.rh.length, 4);
        const ms = midis(o);
        assert.ok(ms.at(-1) - ms[0] < 12, `${sounds(o)} fits in one hand`);
        assert.equal(new Set(ms).size, 4, `${sounds(o)} has four different notes`);
        assert.equal(o.lh[0].midi, ms.at(-1) - 12, `${sounds(o)} doubles its melody an octave lower`);
        assert.equal(o.lh[0].pitch, top(o.rh).pitch, `${sounds(o)} spells the doubling as the melody`);
      }
    assert.ok(blocks > 0);
  });
}

// Plain black, naming only each bar's chord, as Part 4's scores (owner ruling, 18-12-2026). The two
// figures that introduce the variant colour and name the chromatic approach and its target
// (editorial rule, 21-12-2026: "Highlight approaching and target notes when describing chromatic
// approaches"), on top of each bar's governing chord. The examples are full-scale figures, so C6
// governs the closing C too (amypellegrini/jazzjamweb#92); the exercises leave it unnamed.
// Lesson 26 explains every descending approach, so its example lights each with its target, bar by
// bar, as Lesson 21's figure does ascending.
const LIT = {
  "progression-descending-chromatic": [{}, { C: "Ab7/C", B: "G7/B" }, { Ab: "Bbm7/Ab", G: "Am7/G", F: "Bbm7/F", E: "Am7/E" }],
  "progression-two-five-one": { "G#": "C#m7", A: "Dm7" },
  "progression-descending-two-five-one": { Ab: "Db6/Ab", G: "C6/G" },
};
for (const key of PART5) {
  test(`${key}: names each bar's chord, and colours only an approach the text explains`, () => {
    const score = read(key);
    const lit = LIT[key] ?? {};
    const litIn = (i) => (Array.isArray(lit) ? lit[i] ?? {} : i === 2 ? lit : {});
    for (const [i, bar] of score.entries())
      for (const [j, o] of bar.entries()) {
        const pitch = melody(o).pitch;
        const explained = pitch in litIn(i);
        const colours = [...o.rh, ...o.lh].map((n) => n.colour);
        if (explained) {
          assert.ok(colours.every((c) => c === "#2563EB"), `${pitch} is coloured in both hands`);
          assert.equal(o.symbol, litIn(i)[pitch]);
        } else {
          assert.ok(colours.every((c) => c === null), `bar ${i + 1} ${pitch} is black`);
          const closing = key.startsWith("exercise-") ? null : "C6";
          assert.equal(o.symbol, j === 0 ? ["Dm7", "G7", "C6", closing][i] : null, `bar ${i + 1} ${pitch}`);
        }
      }
  });
}
