## QA test plan — 04-12-2026 (third)

**Third plan of the day.** The head changed again, so the gated run at `aa50de7` (plan https://github.com/amypellegrini/jazzjamweb/issues/112#issuecomment-7414604370, assessment https://github.com/amypellegrini/jazzjamweb/issues/112#issuecomment-7415440140: 43 pass, 1 fail, S40) no longer counts. Gate for this run: PR #143 (`feat/112-drills-box`) at `a4ac4bc0c39c3f3fee3ed3fa3271bd0f78775adc`, one commit since `aa50de7` (the S40 fix: +10 lines in `src/_layouts/block-chords-lesson.njk`, two Playwright tests), passing code review recorded for this SHA, CI green, item in In Testing.

**All 44 scenarios of the last plan are run again at `a4ac4bc`, unchanged, with the same harness** (copied from `qa-evidence/112/04-12-2026-b/harness/` with paths repointed; only the S40 test is rewritten). **Five scenarios are added or rewritten for the S40 fix** (S40, S47–S50, at the end of the table).

**Configurations**
- **(A) stand-in**: site built with no `DRILLS_RENDER_URL`. This is what merging as is ships.
- **(E) real engine**: musicpracticepro `main` at `68715ec` (PR #861 merged; the local checkout `8c1f7e1` is identical in code to it), run locally with its own port, render folder and database copy; site built with `DRILLS_RENDER_URL` pointing at it and only that site's origin in `DRILLS_ALLOWED_ORIGINS`. Nothing deployed; no request goes to jazzjam.app.

**How it is run**
- Headless Playwright, audio muted. **Chromium** for everything; **WebKit** (desktop Playwright build, not iOS Safari) for layout and the core play / stop / mute flow.
- Sound is verified by instrumentation only: AudioContext state and clock, gain values, started and stopped sources, and analysis of the decoded stems. Nobody listens in this run.
- Phone width is viewport emulation: 320, 360, 375, 390, 414, 430, 600, 639, 640, 641, 700 px.

**Owner checks (not QA pass/fail, not blocks)** — O1 was approved by ear at the desk check of `41c9a99`; they are listed so sign-off can see them, and QA reports only what it could measure beside each:
- **O1** (was S29): side-stick count-in timbre, drums-only backing, sync by ear. AC13, AC14.
- **O2** (was S35): the issue's Manual verification, playing along at the piano on desktop and on a phone.
- **O3** (was S31, device part): whether audio starts in iOS Safari on a real iPhone, ring switch on and off.
- **O4**: layout and touch on a real phone (AC9 is emulated here).

**Known, recorded as observations only (same on `origin/main`, not from this PR, not in the criteria):** starting the Exercise box's own player during read-along leaves narration and exercise sounding together; replaying an earlier example by hand during narration does the same.

**Out of scope, deliberately not tested:** legend, stats line, status colours; saving and sign-in; plain metronome; piano diagrams (#145); stepping through chords (#146); visual count-in cue (#147); full-screen mode and sheet-music size (#148); press-and-hold stepper (#149); render speed (musicpracticepro#862). Follow-ups #145–#149 are not failures.

**Repo suites at the head:** `npm run test:worker`, `npm run test:unit`, `npx playwright test` (own ports, own output folder).

| ID | Cat | Config | Steps | Expected | AC |
|---|---|---|---|---|---|
| S01 | Happy | A, E | Open the Exercise 1 lesson | Exercise box (`details.exercise`) present, immediately followed by `section.drills` in the purple palette | 1 |
| S02 | Edge | A | Compare the built Exercise box markup with a build of `origin/main`; look for Drills markup inside it | Byte-identical; none inside | 1 |
| S03 | Negative | A | Open every other Block Chords lesson | No Drills box where course data names no drill | 1, 15 |
| S04 | Happy | A | Count and read the key buttons | 12 keys, C F B♭ E♭ A♭ D♭ G♭ B E A D G, C selected, each "not started" | 2 |
| S05 | Happy | A | Click each of the 12 keys | That key's SVG loads (200, non-empty), chord symbol and alt text change | 3 |
| S06 | Edge | A | Switch keys rapidly (B♭ → G → D), then Play | Final key's score, chord and cursor positions; the request names that key | 3, 4 |
| S07 | Negative | A | A key's SVG fails to load (blocked) | Box stays usable; the next key loads | 3 |
| S08 | Happy | A | 240 bpm, 1×, Play; record the cursor against the audio clock | Request carries tempo 240; each block shown once, in order, at its `cursor.json` x, inside its own time span | 4 |
| S09 | Happy | E | B♭, 120 bpm, 4×, Play (first render) | Spinner while waiting, controls locked, real render plays; 36 blocks; cursor in sync | 4, 5 |
| S10 | Happy | E | G♭ at 200 bpm 1× and E at 40 bpm 1× | Same as S09 at other keys and both ends of the tempo range | 4 |
| S11 | Negative | A, E | Render unreachable / answers 500 / a stem answers 404 | Error message, controls freed, no stuck spinner, next Play recovers | 4 |
| S12 | Edge | A, E | **Rework (was a fail):** Play before `<key>.cursor.json` arrives (held 3 s); and with its first fetch aborted | Cursor appears part-way through the run once the file lands; after a failed fetch the next Play asks again and that run has the cursor, with no key reselect | 4 |
| S13 | Happy | A | 240 bpm 4× | "Repeat n of 4" in order, then idle at `durationSeconds`, no loop | 5 |
| S14 | Happy | E | 240 bpm 8× and 1× | 72 / 9 blocks; ends and returns to idle; no loop | 5, 12 |
| S15 | Happy | A, E | Piano off before Play and mid-run | Piano gain 0, backing gain 1, clock and cursor continue; note "Piano muted" | 6 |
| S16 | Happy | A, E | Backing off mid-run, and before Play | Backing gain 0 after the count-in (held at 1 only through it); piano continues; note "Drums muted" | 7 |
| S17 | Edge | A | Both off; toggle back on mid-run | Clock continues, gains restore | 6, 7 |
| S18 | Happy | A, E | During loading and playing, try key, tempo, repeats (mouse, forced click and keyboard) | All disabled and unchanged; Stop and sound toggles live; unlocked after the run | 8 |
| S19 | Happy | A · Chromium + WebKit | Viewports 320, 360, 375, 390, 414, 430 px | No horizontal scroll; 12 keys and every transport control inside the viewport, not overlapping, tappable; Play works | 9 |
| S20 | Happy | A | Exercise box audio playing → Drills Play | Exercise audio pauses | 10 |
| S21 | Happy | A | Drill playing → Exercise box audio play | Drill stops (sources stopped, state idle) | 10 |
| S22 | Edge | A, E | **Rework (was a fail):** ▶ Listen narration and a drill, both orders | One player at a time: drill Play pauses the narration and the button returns to "▶ Listen"; starting the narration stops the drill | 10 |
| S23 | Happy | A | Step tempo from 60 down and up with − / + (mouse and keyboard) | Steps of 5; 40 and 240 reached exactly; − / + disabled at the ends; the value never leaves 40–240 | 11 |
| S24 | Negative | E | Engine asked directly for tempo 39 / 241 / 120.5 | 400 `{error}` | 11 |
| S25 | Happy | A | Repeat buttons | Exactly 1×, 4×, 8× (4× default), no loop control | 12 |
| S26 | Negative | E | Engine asked directly for repeats 2 / 0 | 400 | 12 |
| S27 | Happy | A, E | Play at 60, 120, 240 bpm | `countInBeats` 8; first block at 8 × 60 / tempo; status "Count-in", cursor hidden until the first block | 13 |
| S28 | Happy | E | Decode the real stems (ffmpeg) and measure them | Backing has hits in the count-in on beats 1, 3, 5, 6, 7, 8 and the piano stem is silent there; piano enters at the first block; both stems the same length | 13, 14 |
| S30 | Edge | A, E | **Rework (was a fail):** 4×, Play at 60, Stop at once, step to 240, Play; the stale 60 bpm render held so it lands after the new run starts; Backing off after the 2 s count-in. Variant: the stale render's *stems* held instead | Backing gain 0 at once (not held to 8 s); only one pair of sources sounding; the run stays the 240 bpm one | 7, 13 |
| S31 | Edge | A · Chromium + WebKit | **Rework:** contexts made to read `suspended`; press Play with the render held 2 s | `resume()` is called synchronously inside the click (before the render answers), in both browsers. Whether iOS then plays is O3 | 4, 13 |
| S32 | Happy | A | Inspect course data and page config; second build from a throwaway copy with an edited `drills` / `exercises` entry | Title, intro, chord, keys, tempo range/step/start and repeats follow the data; no code change | 15 |
| S33 | Happy | A, E | Stand-in label | Shown in A, absent in E | 4 (context) |
| S34 | Negative | E | Engine: foreign `Origin`; bad score path (`..`, outside `/assets/courses/`); missing key | No `Access-Control-Allow-Origin` for the foreign origin; 400; 404 | 4 (context) |
| S36 | Happy | A · Chromium + WebKit | **Rework (desk-check AC9):** at 320, 375, 430 px measure the transport | Play, the tempo row, the repeat row and the sound row each run edge to edge across the transport's content width; the progress track takes more than half its row | 9 |
| S37 | Edge | A | **Rework:** the same measurements in every state at 375 px: idle, preparing, count-in, playing, "Repeat 8 of 8", piano muted, both muted, after Stop | Nothing in the transport, key grid or score moves or resizes between states; "Repeat 8 of 8" fits its slot without overlapping the track | 9 |
| S38 | Edge | A · Chromium + WebKit | **Review note:** widths 600, 639, 640, 641, 700 px | No horizontal scroll and nothing clipped or overlapping at any of them; 640 has the phone layout, 641 the desktop row; Play works at each | 9 |
| S39 | Edge | A, E | **Review note:** Stop while the audio is being prepared (first render), then wait for the late render; then change key and tempo and Play | Idle at once, controls freed; nothing starts when the late render lands (no source started, state idle); the next Play runs the new settings | 8, 4 |
| S40 | Edge | A | **Fix under test (was a fail):** ▶ Listen, click the first notated example so read-along is on it → drill Play pauses it → resume the example with its own player | The drill stops; the Listen button reads "❚❚ Pause" while read-along plays on; one click pauses (label "▶ Listen"), a second click resumes on the same example | 10 |
| S41 | Edge | A | Run ends on its own and the stems ring out; then play the Exercise box audio; separately, Play again during the ring-out | The ringing stems are stopped; never more than one pair of sources sounding | 10, 5 |
| S42 | Edge | A | Rapid input: double-click Play; Play → Stop → Play inside 300 ms; ten fast Play/Stop presses | Exactly one run or none; never two pairs of sources sounding; state and button label agree | 4, 8 |
| S43 | Edge | A | Settings after a run: change key, tempo and repeats after Stop and after a natural end; Play | The new request carries exactly the settings shown | 3, 8, 11, 12 |
| S44 | Edge | A | Switch key while the previous key's `cursor.json` is still in flight (held), then Play | Cursor uses the selected key's positions, never the earlier key's | 3, 4 |
| S45 | Happy | A, E · WebKit | Core flow in WebKit: Play at 240 1×, cursor, Piano off, Backing off, Stop; one run to its natural end | Same results as Chromium: context running, clock advancing, gains as set, cursor in order, idle at the end | 4–8 |
| S46 | Happy | — | Repo suites at the head | All pass | all |
| S47 | Edge | A (main for comparison) | **New, fix variant without a drill:** read-along on an example; pause it with its own player, then resume it with its own player (scripted `play()`, and a mouse press on the native play button) | Paused: "▶ Listen". Resumed: "❚❚ Pause", read-along still on; one click pauses | 10 |
| S48 | Negative | A | **New:** play an example by itself, read-along never started; pause and resume it; start a drill; then press ▶ Listen | The label stays "▶ Listen" throughout and no read-along highlight appears; the drill still pauses the example; the first click on ▶ Listen starts read-along from the top ("❚❚ Pause") and stops the example | 10 |
| S49 | Negative | A | **New:** read-along runs to the end (jump to its last item and skip each item to its last moments), then play an example by hand; pause and resume it; press ▶ Listen | After the end: "▶ Listen", read-along off. The example playing by hand leaves the label "▶ Listen"; one click on ▶ Listen restarts read-along from the first item | 10 |
| S50 | Edge | A | **New:** read-along on an example, pause it with the ▶ Listen button, resume it with the example's own player; when it ends, read-along moves on | After the button: "▶ Listen". Resumed: "❚❚ Pause"; one click pauses; resumed again and run to its end, read-along goes on to the next item with "❚❚ Pause" | 10 |
