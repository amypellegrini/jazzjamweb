# Course content style guide

Rules for the words and sheet music of the Block Chords course (`src/courses/block-chords/`), and
for any article or course written after it. Each rule is a ruling the owner made at a sign-off or
during a lesson's review. The source is cited under each one: settle a question by citing the rule,
not by arguing it again. If a rule is wrong, change it here first, then change the content.

Where a Playwright guard in `tests/block-chords-course.spec.ts` enforces a rule, the rule says so.

## Sheet music

### The two editorial rules

The owner's rules for what a figure highlights, verbatim:

> - Highlight the notes/chord/tones being discussed/mentioned in the explanation
> - Highlight approaching and target notes when describing chromatic approaches

Every other highlighting rule in this guide applies these two. Where one reads differently, these
win.

Source: the owner's rulings of 21-12-2026 on amypellegrini/jazzjamweb#92, after the code review at
`baf713f` ("We infer from this that the editorial rules are: […]"), given with these decisions on
the figures:

- "Example 33: looks good to me, no change needed": Am7/G is highlighted and named there, and the
  Dm7/A after it is not.
- "Example 38 should be re-worked to include the whole scale, with the chromatic ascending approach
  and target notes highlighted", because "it is very annoying for the reader to have all the
  ascending approaches explained without a single instance of the scale ascending to demonstrate
  how they fit in context".
- "Example 39 and the preceding paragraph […] should be converted to a Note component, as it is
  clarification, not new content (no need to show the full scale here)."
- "Everything else looks good": the diminished chords of Examples 6, 29 and 48 and the diatonic
  passing chords of Examples 40, 52, 53 and 59 stay highlighted on their own, with no target.

Agent-drafted, not the owner's wording: a lesson that explains a chromatic approach shows it once
in the whole scale, approach and target highlighted (Examples 38, 56, 58 and 65), and a clarification
that adds no new content goes in a Note (`<aside class="note">`), with its detail figure if it has
one.

### Highlight only what the text explains

Figures are plain by default. Colour what the surrounding text explains: the notes or chords its
paragraph names, passing tones or not; every other block stays black. When the passing tones
themselves are the subject of the text, as in Part 1 Lessons 2 and 3, colour them; the caption does
not mention it. Never colour every passing tone just because it is one. When it is unclear what the
text explains, colour nothing.

- In `scripts/sheet-music/block-chords.py` every block is black unless the figure asks for colour:
  `lit` (by chord symbol or melody note), `hl`/`dom_hl`, or per-block `rh`/`lh` overrides. There is
  no passing-tone default.
- A chromatic approach is lit with the chord it approaches (the second editorial rule): C♯m7 and
  Dm7, D♭6/A♭ and C6/G in Lesson 6; C♯m7/E and Dm7/F, C♯m7/B and Dm7/C in Lesson 11; F♯7/E and
  G7/F, A♭7/C and G7/B in Lesson 16; and in Lesson 21 every ascending pair of the 2 5 1: C♯m7/E
  and Dm7/F, C♯m7/B and Dm7/C, F♯7/E and G7/F, G♯m7 and Am7, B6 and C6.
- A caption bolds, with `<strong class="explained">`, the coloured chords it already names, and
  nothing else. It never adds words to say what is coloured.
- `unit/sheet-music/figure-colours.test.mjs` lists every coloured block of every figure, and
  `unit/sheet-music/figure-notes.test.mjs` pins every figure's notes, so a colour change can never
  change the audio.

Source: sign-off of amypellegrini/jazzjamweb#92, 17-12-2026 ("highlighting should be applied only in
relation to the concept explained"); plain by default and every course figure re-coloured, sign-off
18-12-2026; refined at the desk check of 18-12-2026 ("the passing tones highlight cleanup was too
harsh"), which restored the passing tones of Part 1 Lessons 2 and 3 and coloured the notes the
paragraphs of Examples 10, 12, 29, 40, 48 and 57 mention (Example 57, Lesson 16's closing figure,
is Example 59 since the sign-off of 21-12-2026 added two figures before it).

### Chord symbols on a full-scale figure

Print the chord that governs the bar once, on its first beat (G7 for a G Mixolydian run). After
that, print a symbol only on the highlighted blocks. When a highlighted block approaches another
chord (a chromatic or diatonic approach), highlight and name the target too, so the approach is
always heard and read as a pair (F♯7/E → G7/F; A♭7/C → G7/B).

Owner clarification, 21-12-2026, after the code review at `baf713f`: the pairing sentence applies to
chromatic approaches only. "Highlight approaching and target notes when describing chromatic
approaches"; and of Example 33, where Am7/G is highlighted and the Dm7/A after it is plain,
"looks good to me, no change needed". The words "or diatonic" in the rule above no longer apply: a
diminished chord or a diatonic passing chord is highlighted when the text discusses it, without
the block after it.

The bullets below are agent-drafted: they are how the rule was applied, not the owner's wording.
The owner saw the resulting figures on 21-12-2026 ("Everything else looks good") but has not
confirmed the wording.

- A full-scale figure shows the C scale, or a group of 7, ascending, descending or both, in time:
  in block chords, as a melody alone, or in the left hand with the chord on the chord tones.
- The governing chord is the one the lesson harmonises the scale on: C6 for the C scale of Part 1,
  Dm7 for the D Dorian group of 7, G7 for the G Mixolydian group of 7. It is printed plain (G7, not
  G7/F), whichever inversion opens the bar, and on every bar: a figure of two bars prints it twice.
  When the block on the first beat is itself highlighted, its own symbol takes that slot.
- A progression has a governing chord for each bar. Part 4's line is a bar a chord, so its
  full-scale figures (Examples 61, 63, 64 and 65) print Dm7, G7 and C6 on the first beat of their
  bars, and C6 again on the last bar, which holds the top C, as the last bar of Part 1's scales
  does. In `scripts/sheet-music/block-chords.py` that is `p_scale`, which applies `scale_lit` bar
  by bar.
- Part 4 colours only Example 65. Lesson 21 is about "the chromatic passing tones for each scale",
  so its example highlights and names each chromatic approach with its target. Lessons 18 to 20
  name no chord beyond Dm7, G7 and C6, so Examples 61, 63 and 64 stay plain black and print only
  each bar's chord, as the owner ruled for Part 4 on 18-12-2026 (amypellegrini/jazzjamweb#104:
  "plain black", naming "only Dm7, G7 and C6"; lessons 19 to 21 "don't explain each passing
  chord, because Parts 1 to 3 already do"). Example 65's caption keeps the owner's wording, which
  names no chord, so it bolds none.
- Part 4's slash-chord ruling (a score that notates a slash chord marks every inverted block with
  its slash chord) holds for every symbol a full-scale figure prints: C♯m7/E, Dm7/F, F♯7/E, G7/F.
  It does not ask a full-scale figure to name the blocks it leaves black
  (`unit/sheet-music/slash-chords.test.mjs`).
- A chromatic approach is found by its notes: a block whose every note sits the same half step
  from the next block's (C♯m7/E → Dm7/F). That is what the guard pairs.
- In `scripts/sheet-music/block-chords.py` a full-scale figure is built with `scale_lit`, or wrapped
  in `full_scale` or `governed`, which print the governing chord and drop the symbol of every other
  block left black.
- The rule does not reach:
  - detail figures, which set the chords a paragraph spells out side by side, each one named;
  - exercises, and the figures of one chord (the build-up of a block, a block in each of its
    positions), which name only their opening chord. Part 4's exercises play three chords, so
    they name each bar's chord (Dm7, G7, C6) and nothing else; two of them are also shown in the
    lesson as Examples 60 and 62, unchanged;
  - the two charts of the diatonic seventh chords of C major (Examples 31 and 50): seven different
    chords, none governing the bar, whose names are what the figure shows;
  - a mode or a group of 7 set out as note heads (Examples 23, 26, 30, 42, 45 and 49): no stems
    and no time signature, so no bar and no first beat. They name only what they highlight.
- Alt text describes the symbols the score prints: a "marked Dm7/A" label stays only for a block
  that is named, and an alt with such labels also says the bar is "marked Dm7 on the first beat".

Source: sign-off of amypellegrini/jazzjamweb#92, 21-12-2026, on Examples 56 and 58 ("The overarching
harmony chord symbol should be present (G7 displayed once at the beginning of the bar)"; "Both the
approach and the target harmony should be notated and highlighted"), the rule's wording confirmed
by the owner and applied course-wide; scoped to chromatic approaches by the owner's rulings of
21-12-2026 after the code review at `baf713f`, quoted above; applied to the figures of Part 4 by
the owner's decision of 22-12-2026 on the same issue (asked whether the rule also applies to them:
"Yes, in #163"). Part 4 merged while this rule was in review, with example numbers two lower than
they are now (Examples 60 to 65 were 58 to 63). It replaces the rule of the same day's earlier sign-off, "Name
only the highlighted chords on a full scale" ("For all examples showing the full scale, only add the
chord symbols for notes being highlighted"). Guards: `unit/sheet-music/full-scale-symbols.test.mjs`,
which holds every figure to the rule unless it is listed there with its reason, and "describes only
the chord symbols still printed", on every course page.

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
