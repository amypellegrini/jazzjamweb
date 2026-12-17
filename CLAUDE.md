# Project Rules

## Shared Content

`src/_data/shared.json` is GENERATED from the private jazzjam-workbench repo — never
edit it by hand. See [SHARED_CONTENT_SPEC.md](SHARED_CONTENT_SPEC.md) before touching
the Pro Unlock section or other app-shared content. Never add pricing to the site —
a Playwright guardrail enforces this.

## Workflow entry points

These repository rules apply to Claude and Codex. Claude uses `.claude/skills/` and
`.claude/agents/`; Codex uses `.agents/skills/` and `.codex/agents/`.
The self-contained `.agents/skills/code-review/SKILL.md` is shared by both tools;
Claude reads it as a procedure, without requiring a Codex runtime.
Both use [the child handoff procedure](docs/workflow-lifecycle.md). Board columns
and next steps are owned by the workbench `docs/board-columns.md`; this repo does
not define a separate column set.

## Article assets and cloud sessions

The block chords article is retired: the course replaced it. Its source stays in the repo,
because the narration and the jazzjam-videos pipeline read it, but `.eleventy.js` leaves it out
of the build. Its URL redirects (301) to the course from `worker/redirects.mjs`, which the
Worker and the dev server both use. The course still embeds its examples from
`src/assets/articles/block-chords/`.

Articles live in `src/articles/<slug>/index.html`. Their notated examples and narration are
GENERATED — edit the sources, never the outputs:

- Examples: `scripts/sheet-music/<slug>.py` → `src/assets/articles/<slug>/*.musicxml|svg|mp3|cursor.json`
  (MuseScore 4, version pinned in `.github/workflows/render-assets.yml`).
- Keyboard charts: those MusicXML + cursor timings → `scripts/keyboards/keyboard.js <slug>` →
  `src/assets/articles/<slug>/*.keyboard.svg|keys.json` (compact keyboards from the
  `piano-chord-charts` CLI; `keys.json` lists the keys each chord lights). Re-run it after
  re-rendering the examples; it needs no MuseScore, so it runs anywhere `npm ci` does.
- Drill scores: an exercise in all twelve keys, for the Drills box under it. The same script
  transposes the examples named by `exercises[].drill.score` in
  `src/courses/block-chords/block-chords.11tydata.json` into each of `drills.keys` →
  `src/assets/courses/block-chords/drills/<score>/<key>.musicxml|svg|cursor.json`
  (`python3 scripts/sheet-music/block-chords.py drills` renders only these). The `.musicxml` is
  published as is: the drills render endpoint fetches it from the site and renders the audio from
  it, so it must stay the exact file the SVG was engraved from — never edit or re-save it.
- Narration: the article's `h1/h2/h3/p/aside` text → `src/assets/articles/<slug>/narration/`
  (Kokoro TTS). Unchanged paragraphs keep their recording (matched by text hash).
- Course narration: each built lesson page of `src/courses/block-chords/` →
  `src/assets/courses/block-chords/narration/<lesson-slug>/`, the same way. A lesson reads along
  only the blocks whose text matches their recording's hash, so edited text stays silent until
  the Render Assets workflow re-records it.

Cloud sessions can't run MuseScore 4 or download the Kokoro model. Don't render locally there:
edit the sources, push to a branch, and the **Render Assets** workflow renders and commits the
outputs back (it runs on push when the sources or the workflow change; a person can also run it
from the Actions tab — cloud session tokens can't dispatch workflows). Pull before further edits, since the workflow
adds a commit. Changing the text of a paragraph re-records only that paragraph's narration.

## Highlighting in sheet music

In course and article sheet music, colour only the notes or chords the surrounding text explains;
every other block stays black. Never colour all passing tones by default, and don't add a
"Passing tones in blue." caption by habit: a caption that mentions a highlight names the chords or
notes it marks. Older figures still colour every passing tone through the legacy default in
`scripts/sheet-music/block-chords.py` (`default_color`, and `m_blk`/`d_blk` without `plain`), and
their captions say so; that is not a pattern to copy. A new figure is built plain and highlights
only what its text is about (`lit`, or per-block `rh`/`lh` overrides).
