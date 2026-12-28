# Project Rules

## Shared Content

`src/_data/shared.json` is GENERATED from the private jazzjam-workbench repo — never
edit it by hand. See [SHARED_CONTENT_SPEC.md](SHARED_CONTENT_SPEC.md) before touching
the Pro Unlock section or other app-shared content. Never type a price into the site.
The only prices it shows are the web course plans, `shared.web.plans`, rendered only on
the course's buy page (`src/courses/block-chords/buy.njk`, `/courses/block-chords/buy/`);
Playwright guardrails enforce both halves.

## Supabase migrations

`supabase/migrations/` reaches production only through the Deploy workflow's `migrate` job,
which runs before the Worker deploys. Never apply a migration by hand in the SQL Editor.
Migrations must stay backwards-compatible with the Worker already live (additive only: no
drop, rename or tightened constraint in the same deploy as the code change). See
[docs/supabase-setup.md](docs/supabase-setup.md#migrations-reach-production-with-the-deploy).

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
  (MuseScore 4, version pinned in `.github/workflows/render-assets.yml`). The notation is written
  in even eighths and the audio and cursor timings are swung 2:1 (`SWING` in the script). To play a
  score in even eighths, because its lesson says so, add its key to `STRAIGHT` there and re-render.
  Changing `SWING` re-renders nothing on push, since no MusicXML changes with it: run the
  **Render Assets** workflow by hand with `lessons` set to `all` (`narration` off).
- Keyboard charts: those MusicXML + cursor timings → `scripts/keyboards/keyboard.js <slug>` →
  `src/assets/articles/<slug>/*.keyboard.svg|keys.json` (compact keyboards from the
  `piano-chord-charts` CLI; `keys.json` lists the keys each chord lights). Re-run it after
  re-rendering the examples; it needs no MuseScore, so it runs anywhere `npm ci` does. The Drills
  box has the same charts, one per drill and key, beside its scores (below): `keyboard.js
  block-chords drills` draws them all, `drill:<score>` one.
- Drill scores: every exercise in all twelve keys, for the Drills box under it. An exercise added to
  `exercises` in `src/courses/block-chords/block-chords.11tydata.json` is drilled with no further
  data: what its keys mean comes from its part (`parts[].drill`), its title from its lesson
  (`scripts/drills/drill-of.mjs`), and an exercise's own `drill` overrides either. A key button is
  the root of the chord it plays, or the major key a 2 5 1 resolves to, and progress is stored under
  it, so that meaning must not change. The same script transposes each exercise's example into each
  of `drills.keys` → `src/assets/courses/block-chords/drills/<score>/<key>.musicxml|svg|cursor.json`
  (`python3 scripts/sheet-music/block-chords.py drills` renders only these, `drill:<score>` one). The `.musicxml` is
  published as is: the drills render endpoint fetches it from the site and renders the audio from
  it, so it must stay the exact file the SVG was engraved from — never edit or re-save it.
- Narration: the article's `h1/h2/h3/p/aside` text → `src/assets/articles/<slug>/narration/`
  (Kokoro TTS). Unchanged paragraphs keep their recording (matched by text hash). The block
  chords article is retired: the Render Assets workflow no longer renders or narrates it.
- Course narration: each built lesson page of `src/courses/block-chords/` →
  `src/assets/courses/block-chords/narration/<lesson-slug>/`, the same way. A lesson reads along
  only the blocks whose text matches their recording's hash, so edited text stays silent until
  the Render Assets workflow re-records it.

Cloud sessions can't run MuseScore 4 or download the Kokoro model. Don't render locally there:
edit the sources, push to a branch, and the **Render Assets** workflow renders and commits the
outputs back (it runs on push when the sources or the workflow change; a person can also run it
from the Actions tab — cloud session tokens can't dispatch workflows). Pull before further edits, since the workflow
adds a commit. Changing the text of a paragraph re-records only that paragraph's narration.

The workflow renders per lesson: `scripts/render-assets/plan.mjs` reads what the push changed and
picks the lessons it edited, then only their examples and drills that are out of date
(`python3 scripts/sheet-music/block-chords.py stale`: the MusicXML the generator builds now differs
from the committed file, or a rendered file is missing). Every other lesson's files stay byte for
byte as they are. A generator change renders every lesson's out-of-date examples; a style sheet
(`.mss`) change, every lesson's examples; a keyboard script change, every lesson's keyboards; a
narration script change, every lesson's narration. A run by hand takes `lessons` (slugs, or `all`)
and renders those lessons in full. An example only the article shows is never rendered.

## Course and article content

Course and article content (text, captions, alt text and the sheet music's highlighting) must
follow [the course content style guide](docs/course-style-guide.md). It collects the owner's
rulings, each with its source; add a new ruling there, not here.
