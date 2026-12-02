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
[docs/supabase-setup.md](docs/supabase-setup.md).

## Drills

A lesson's Drills box (the exercise above it in every key, with a piano stem and a drums
backing to play along with) is built from course data: `exercises` and `drills` in
`src/courses/block-chords/block-chords.11tydata.json`. An exercise with a `drill` gets a box
under its Exercise box, and its sheet music in each key from the Render Assets workflow.
`drill.engineExercise` is the name the render endpoint knows the exercise by, kept apart from
the course's own `id`.

The audio is rendered on demand by an endpoint outside this repo
(amypellegrini/musicpracticepro#859). `DRILLS_RENDER_URL` sets its base URL at build time;
`src/assets/js/drills/render-api.mjs` is the only code that knows its contract. Built without
that variable, as local, test and preview builds are, the box plays a stand-in instead
(`src/assets/js/drills/standin.mjs`: a tone and a click, on the contract's timing) and says so
on the page.

## Tests

`npm test` runs the Worker's unit tests (`npm run test:worker`, Node's test runner), the
unit tests of the Drills box's modules (`npm run test:unit`, the same runner) and
the Playwright suite (`npm run test:e2e`). The account tests run the Worker against an
in-memory fake of Supabase, so no Supabase project is needed. `PLAYWRIGHT_PORT` and
`PLAYWRIGHT_AUTH_PORT` (default 8080 and 8788) move the test servers, e.g. to run two
worktrees side by side.
