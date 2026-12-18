# Course content style guide

Rules for the words and sheet music of the Block Chords course (`src/courses/block-chords/`), and
for any article or course written after it. Each rule is a ruling the owner made at a sign-off or
during a lesson's review. The source is cited under each one: settle a question by citing the rule,
not by arguing it again. If a rule is wrong, change it here first, then change the content.

Where a Playwright guard in `tests/block-chords-course.spec.ts` enforces a rule, the rule says so.

## Sheet music

### Highlight only what the text explains

Figures are plain by default. Colour what the surrounding text explains: the notes or chords its
paragraph names, passing tones or not; every other block stays black. When the passing tones
themselves are the subject of the text, as in Part 1 Lessons 2 and 3, colour them; the caption does
not mention it. Never colour every passing tone just because it is one. When it is unclear what the
text explains, colour nothing.

- In `scripts/sheet-music/block-chords.py` every block is black unless the figure asks for colour:
  `lit` (by chord symbol or melody note), `hl`/`dom_hl`, or per-block `rh`/`lh` overrides. There is
  no passing-tone default.
- An approach is lit with the chord it approaches, as in Lesson 6: C♯m7 and Dm7; D♭6/A♭ and C6/G.
- A caption bolds, with `<strong class="explained">`, the coloured chords it already names, and
  nothing else. It never adds words to say what is coloured.
- `unit/sheet-music/figure-colours.test.mjs` lists every coloured block of every figure, and
  `unit/sheet-music/figure-notes.test.mjs` pins every figure's notes, so a colour change can never
  change the audio.

Source: sign-off of amypellegrini/jazzjamweb#92, 17-12-2026 ("highlighting should be applied only in
relation to the concept explained"); plain by default and every course figure re-coloured, sign-off
18-12-2026; refined at the desk check of 18-12-2026 ("the passing tones highlight cleanup was too
harsh"), which restored the passing tones of Part 1 Lessons 2 and 3 and coloured the notes the
paragraphs of Examples 10, 12, 29, 40, 48 and 57 mention.

### Spell voicings bottom-up

Spell every voicing from the lowest note up, as it sits on the keyboard: "Am7/G (G–A–C–E–G)", not
"Am7/G (A–C–E–G over G)". When an inverted block is notated next to other slash chords, mark it as a
slash chord too, so its bass is named the same way as theirs.

Source: ruling 30-11-2026, applied in Part 2 (amypellegrini/jazzjamweb#102, PR #128) and Part 3
(PR #144, where a guard spells every five-note voicing lowest note first under its slash chord).

## Captions and alt text

### Never say what is highlighted

No caption or alt text states what is highlighted or what colour it is: no "X and Y are
highlighted", no "Passing tones in blue.", no "in blue" or "in green" in an alt. The sheet music
shows the highlight. A caption may still name the chords a figure is about, and mark them with
`<strong class="explained">`.

Source: sign-off of amypellegrini/jazzjamweb#92, 18-12-2026 ("Remove any mentions about what is
highlighted"). Guard: "never says what is highlighted in a caption or alt text", on every course
page.

### Alt text is written to be read aloud

Alt text is what a screen reader speaks, so write chord and note names out in words: "C6 over G",
"D flat 6 over A flat", "C sharp minor seventh". Do not use the ♭ or ♯ glyphs in alt text.

A "marked Dm7/A" label is deliberate: it names the chord symbol printed on the score, so the slash
stays there.

Captions are read on the page, so they use the literal chord symbols: "C6/G", "D♭6/A♭", "C♯m7".

Source: the course's existing alts, confirmed at the QA and sign-off of amypellegrini/jazzjamweb#92
(17-12-2026 and 18-12-2026); narrowed to the ♭/♯ glyphs at its 18-12-2026 sign-off.

## Wording

### Say "melody", never "tune"

Source: Part 2 (amypellegrini/jazzjamweb#102, PR #128). Guard: "never says "tune"", on every course
page, sidebar and opened exercises included.

### Say "ascending" and "descending"

Name direction with "ascending" and "descending", always, with no exceptions: in body text, exercise
titles, captions and alt text. Never "up and down", "up and back down", "going up", "coming down",
"on the way up" or "back down". For interval motion, say "a half step higher", "a half step lower"
or "ascending a half step to", not "up a half step" or "a half step down".

Source: ruling 26-11-2026, guarded in Part 3 (PR #144); made course-wide with no exceptions at the
sign-off of amypellegrini/jazzjamweb#92, 18-12-2026 ("we have a rule that the terms "ascending" and
"descending" are always used instead"). Guards: "names direction only as ascending or descending",
on every course page and in the course data.

The Lesson 6 sentence was dictated by the owner on 16-12-2026 and approved at the sign-off of
amypellegrini/jazzjamweb#92 on 18-12-2026, which also changed its opening to "Descending the scale":
"Descending the scale, the G♯/A♭ chromatic passing tone approaches the upcoming C6/G as D♭6/A♭ (or
Am7/G as B♭m7/A♭)."

## Harmony

### From Part 2 on, no bebop scales

Each chord is practised on its "group of 7": the notes of the chord's mode from the root to the
seventh. A minor 7th chord uses Dorian (Dm7: D E F G A B C); a dominant 7th uses Mixolydian (G7:
G A B C D E F). No added chromatic note.

Source: Part 2 (amypellegrini/jazzjamweb#102, PR #128) and Part 3 (PR #144). Guards: "builds on the
D Dorian group of 7, not on a bebop scale" and "builds on the G Mixolydian group of 7, not on a
bebop scale"; only the one note that explains why the bebop scale is left behind may name it.

### Diatonic passing tones

Harmonise the diatonic passing tones with the m7 chord built on the mode's fifth degree,
alternating with the tonic chord: Am7 on E and G over D Dorian, Dm7 on A and C over G Mixolydian.
The sixth degree takes a different chord: in Dorian, the dominant 7th (G7/B on B); in Mixolydian,
the tonic 6th of the key (C6/E on E).

Source: ruling 27-11-2026, applied in Part 2 (PR #128) and Part 3 (PR #144).
