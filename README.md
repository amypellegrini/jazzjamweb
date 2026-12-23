# Jazz Jam Web

This is the web site for Jazz Jam Studio.

## Development

```bash
npm install
npm run start
```

## Pre-commit hooks

This project uses [Husky](https://typicode.github.io/husky/) to run the test suite before each commit. Hooks are installed automatically via the `prepare` script when you run `npm install`.

If tests fail, the commit will be aborted.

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

## Drills

A lesson's Drills box (the exercise above it in every key, with a piano stem and a drums
backing to play along with) is built from course data: `exercises` and `drills` in
`src/courses/block-chords/block-chords.11tydata.json`. An exercise with a `drill` gets a box
under its Exercise box. `drill.score` names the sheet music example to drill; the Render Assets
workflow (`scripts/sheet-music/block-chords.py`) writes it in each of `drills.keys` to
`src/assets/courses/block-chords/drills/<score>/`: `<key>.musicxml`, the `<key>.svg` MuseScore
engraves from that very file, and `<key>.cursor.json` (where each block sits on the SVG). All
three are generated; adding a drill is a data change and a re-render.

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
