import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { blocks, symbols } from "../sheet-music/score-blocks.mjs";

// The text of Parts 4 and 5 says only what its scores show (QA gap S10, 17-12-2026: a paragraph and an alt
// text named Dm7/A, Dm7/F, G7/B … on a score that named only each bar's first block). Each lesson
// is read in page order, paragraph by paragraph and figure by figure, against the rendered
// MusicXML of its figures, the files the site publishes:
//   - a chord symbol in the paragraphs before a figure is written in that figure's score or in an
//     earlier one of the same lesson;
//   - a chord symbol in a figure's caption, or spoken in its alt text ("C sharp minor seventh over
//     E"), is written in that figure's score;
//   - an alt text that says every block is named describes a score that names every block.
// A symbol with a slash must be written exactly; one without (Am7) is the chord, in any inversion.
const root = path.join(import.meta.dirname, "../..");
const courseDir = path.join(root, "src/courses/block-chords");
const scoreDir = path.join(root, "src/assets/articles/block-chords");
const course = JSON.parse(readFileSync(path.join(courseDir, "block-chords.11tydata.json"), "utf8"));
const part4 = course.lessons.filter((lesson) => lesson.part === 4);
// Part 5 (amypellegrini/jazzjamweb#105) mirrors Part 4 and is held to the same rule.
const part5 = course.lessons.filter((lesson) => lesson.part === 5);

const plain = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
// Written symbols: C♯m7/E, G7♭9/A♭, Cmaj9, C6 … (a bare note name is not a chord symbol).
export function writtenSymbols(text) {
  const t = text.replace(/♯/g, "#").replace(/♭/g, "b").replace(/°7/g, "dim7").replace(/7\(b9\)/g, "7b9");
  return [...t.matchAll(/(?<![A-Za-z])([A-G][#b]?)(maj9|maj7|m7b5|m7|7b9|dim7|7|6)(?:\/([A-G][#b]?))?(?![\w#])/g)].map(
    ([, r, k, bass]) => `${r}${k}${bass ? `/${bass}` : ""}`,
  );
}
// Spoken symbols, as the alt text reads them: "D minor seventh over A" is Dm7/A.
const KIND = {
  "major ninth": "maj9",
  "minor seventh": "m7",
  "seventh flat nine": "7b9",
  "diminished seventh": "dim7",
  seventh: "7",
  sixth: "6",
};
const ALTER = { " sharp": "#", " flat": "b" };
export function spokenSymbols(text) {
  const kinds = Object.keys(KIND).join("|");
  const re = new RegExp(`\\b([A-G])( sharp| flat)? (${kinds})(?: over ([A-G])( sharp| flat)?)?`, "g");
  return [...text.matchAll(re)].map(
    ([, r, ra, k, b, ba]) => `${r}${ALTER[ra] ?? ""}${KIND[k]}${b ? `/${b}${ALTER[ba] ?? ""}` : ""}`,
  );
}
const inScore = (symbol, written) =>
  symbol.includes("/") ? written.includes(symbol) : written.some((w) => w.split("/")[0] === symbol);

test("reads written and spoken chord symbols", () => {
  assert.deepEqual(writtenSymbols("Dm7/A (A–C–D–F–A), C♯m7/E, G7♭9/A♭, Cmaj9 and C6; A♭ and E–G–B"), [
    "Dm7/A",
    "C#m7/E",
    "G7b9/Ab",
    "Cmaj9",
    "C6",
  ]);
  assert.deepEqual(
    spokenSymbols("C sharp minor seventh over E and over B, G seventh flat nine over A flat, C sixth, the top C"),
    ["C#m7/E", "G7b9/Ab", "C6"],
  );
});

test("Part 4 has lessons to read", () => {
  assert.ok(part4.length >= 4);
});

test("Part 5 has lessons to read", () => {
  assert.ok(part5.length >= part4.length);
});

for (const lesson of [...part4, ...part5]) {
  const html = readFileSync(path.join(courseDir, `${lesson.slug}.html`), "utf8");
  test(`${lesson.slug}: its text names only chord symbols its scores show`, () => {
    const wrong = [];
    let prose = [];
    const seen = [];
    let figures = 0;
    for (const [el] of html.matchAll(/<figure[\s\S]*?<\/figure>|<p\b[^>]*>[\s\S]*?<\/p>/g)) {
      if (el.startsWith("<p")) { prose.push(plain(el)); continue; }
      figures++;
      const score = el.match(/src="\/assets\/articles\/block-chords\/([^"]+)\.svg"/)[1];
      const xml = readFileSync(path.join(scoreDir, `${score}.musicxml`), "utf8");
      const written = symbols(xml);
      seen.push(...written);
      for (const s of writtenSymbols(prose.join(" ")))
        if (!inScore(s, seen)) wrong.push(`${s} in the text before ${score}`);
      const caption = plain(el.match(/<figcaption>([\s\S]*?)<\/figcaption>/)?.[1] ?? "");
      for (const s of writtenSymbols(caption)) if (!inScore(s, written)) wrong.push(`${s} in the caption of ${score}`);
      const alt = el.match(/alt="([^"]*)"/)[1];
      for (const s of spokenSymbols(alt)) if (!inScore(s, written)) wrong.push(`${s} in the alt text of ${score}`);
      if (/every block named/.test(alt) && !blocks(xml).every((b) => b.named))
        wrong.push(`${score}: the alt text says every block is named, the score does not name them all`);
      prose = [];
    }
    assert.ok(figures > 0);
    assert.deepEqual(wrong, []);
  });
}
