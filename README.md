# Jazz Jam Web

This is the web site for Jazz Jam Studio.

## Development

```bash
npm install
npm run start
```

## Pre-commit hooks

This project uses [Husky](https://typicode.github.io/husky/) to run the Worker tests, the unit tests and the registry guard before each commit. The browser tests (Playwright) run in CI on every pull request; run them locally with `npm run test:e2e`. Hooks are installed automatically via the `prepare` script when you run `npm install`.

If any of these checks fail, the commit will be aborted.

## Deployment

```bash
npm run build
```

The site is served by a Cloudflare Worker (`wrangler.jsonc`): the Eleventy build as static
assets, plus the account routes under `/auth/` in `worker/`. Accounts use Supabase; the
one-time project, Google sign-in and Worker secret setup is in
[docs/supabase-setup.md](docs/supabase-setup.md). The deploy applies new migrations in
`supabase/migrations/` to production before the Worker deploys, and skips the Worker deploy if
one fails; migrations must stay additive (see
[Migrations reach production with the deploy](docs/supabase-setup.md#migrations-reach-production-with-the-deploy)).
Purchases use the RevenueCat Web SDK
with Paddle: how a purchase is tied to an account, the webhook, and the manual setup are
in [docs/billing-setup.md](docs/billing-setup.md).

## Lessons that need a login or the course

Lesson 1 of the block chords course is open to everyone. The lesson marked `"access": "login"` in
`src/courses/block-chords/block-chords.11tydata.json` needs a login, and every lesson after it in
that list needs the course bought: `accessTo()` in `scripts/login-gate.mjs` works that out from the
order, so a lesson added later needs no mark.

Such a lesson is published only as its teaser. One that needs a login shows its title, first
paragraph and sign-in prompt; one that has to be bought, everything up to and including its first
example (its first paragraph alone, if it has no example before its exercise), then the prompt to
buy, which links to the buy page. The build writes the whole pages to `_gated/`, outside the
published `_site/`, with `_gated/lessons.mjs`, which lists them. `worker/main.mjs` builds them into
the Worker, which gives them to the students who may read them (`worker/gated-lesson.mjs`): anyone
signed in, or an account that has the course through either plan (`COURSE_ENTITLEMENTS` in
`src/assets/js/billing/course-plans.mjs`). When Supabase or RevenueCat cannot say whether it does,
the page answers 503 and asks to try again in place of the prompt to buy.

The Worker has to run before the static assets at those addresses, so a new lesson's address goes in
`run_worker_first` in `wrangler.jsonc`; `unit/courses/login-gate.test.mjs` fails until it is there.
The lessons' images, audio and scores stay public files.

`npm start` has no Worker, so it shows the teasers. To preview the whole lessons, run
`LESSON_GATE=off npm start`; a build ignores that variable.

## Drills

A lesson's Drills box (the exercise above it in every key, with a piano stem and a drums
backing to play along with) is built from course data: `exercises` and `drills` in
`src/courses/block-chords/block-chords.11tydata.json`. Every exercise gets a box
under its Exercise box, worked out by `scripts/drills/drill-of.mjs`: the exercise's id names the
sheet music example to drill, its part (`parts[].drill`) says what a key plays and which key the
box opens on, and its lesson gives the title. An exercise's own `drill` overrides any of these.

A key button is the root of the chord it plays: D gives Dm7 in Part 2, G gives G7 in Part 3. For a
2 5 1 it is the major key it resolves to: C gives Dm7 G7 C6. The published files and a student's
stored progress use the same twelve names (`drills.keys`); only the name shown can differ, where
the chord is written with sharps (the D♭ and G♭ buttons read C♯ and F♯ on the minor 7th).

The Render Assets
workflow (`scripts/sheet-music/block-chords.py`) writes each drill in each of `drills.keys` to
`src/assets/courses/block-chords/drills/<score>/`: `<key>.musicxml`, the `<key>.svg` MuseScore
engraves from that very file, and `<key>.cursor.json` (where each block sits on the SVG). From
those, `scripts/keyboards/keyboard.js` draws the box's keyboard chart as it does an example's:
`<key>.keyboard.svg` and `<key>.keys.json` (the keys each block lights). All five are generated; adding a drill is a data change and a re-render.

The audio is rendered on demand by an endpoint outside this repo
(amypellegrini/musicpracticepro#859, contract v2). The page asks it for
`/drills/render?score=<site path>&tempo=<40-240>&repeats=<1|4|8>`, where `score` is the published
`<key>.musicxml` of the selected key; the endpoint fetches that file from the site and renders
both stems from it, returning one block per note onset of the file. So the sheet music, the
audio and the cursor all come from one file, and the cursor has one position per block by
construction (a unit test checks the onset count of every published key against its
`cursor.json`; the box still draws no cursor if a render's block count differs).

`DRILLS_RENDER_URL` sets the endpoint's base URL at build time;
`src/assets/js/drills/render-api.mjs` is the only code that knows its contract. Built without
that variable, as local, test and preview builds are, the box plays a stand-in instead
(`src/assets/js/drills/standin.mjs`: it reads the same published MusicXML and plays a tone and a
click on the contract's timing, swung 2:1 as the endpoint swings) and says so on the page. The
Deploy workflow passes it from the repository variable of the same name, so the live site plays
the endpoint's audio.

## Tests

`npm test` runs the Worker's unit tests (`npm run test:worker`, Node's test runner), the
unit tests of the Drills box's modules (`npm run test:unit`, the same runner) and
the Playwright suite (`npm run test:e2e`). The account tests run the Worker against an
in-memory fake of Supabase, so no Supabase project is needed. `PLAYWRIGHT_PORT` and
`PLAYWRIGHT_AUTH_PORT` (default 8080 and 8788) move the test servers, e.g. to run two
worktrees side by side.
