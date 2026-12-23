## QA test plan — 23-12-2026

Tested SHA: caf26365661ceff7efa47d125eaf90ca8927f78b
PR: amypellegrini/jazzjamweb#182 (`ci/168-bot-triggers-ci`) · Lane: web, no device
Previous QA: 22-12-2026 on 5f316d0, 8/9 pass, gap S3 (dispatched runs green but absent from the PR's checks). Rework caf2636 makes each dispatched job post a `(bot commit)` commit status.

**AC1:** On a PR where Render Assets pushes a commit, CI, Registry guard and Shared Content run on that commit without anyone approving them. The user story (the item reaches In Review as soon as CI is green on the bot's head) needs those results visible on the PR.

### Live run setup (owner-authorized again, 23-12-2026)
Throwaway branch `qa/168-live` = tested SHA + one commit with a one-word wording change in a lesson paragraph (`sixth-diminished-scale.html`, "remain silent" to "stay silent", as last time; Kokoro narration, nothing paid). A draft PR `test(qa): #168 live check — do not merge` makes the checks visible. Both are closed/deleted afterwards.

### Scenarios

| ID | Category | Steps | Expected | AC |
|---|---|---|---|---|
| S1 | Happy path (Manual verification) | Push `qa/168-live`, open the draft PR, wait for Render Assets | Render Assets succeeds and pushes `chore(assets): render sheet music and narration` as github-actions[bot] | AC1 |
| S2 | Happy path | `gh run list --branch qa/168-live` after the bot push | CI, Registry guard and Shared Content each have a run with `event=workflow_dispatch`, actor/triggering_actor github-actions[bot], `head_sha` = bot commit, conclusion success; none `action_required` | AC1 |
| S3 | Happy path (previous gap) | `gh pr checks <draft>` and GraphQL `statusCheckRollup` on the bot head; statuses API history | `CI / test (bot commit)`, `CI / migrations (bot commit)`, `Registry guard (bot commit)`, `Shared Content (bot commit)` all success on the PR, target URLs = the dispatched runs; each went pending then success | AC1 |
| S4 | Edge (accepted noise) | Inspect `pull_request` runs on the bot head | Held `action_required` pull_request runs may appear; recorded, not a failure (owner-accepted) | AC1 |
| S5 | Edge | Shared Content dispatched run inputs/log | `base` = the draft PR's base (`main`); passes | AC1 |
| S6 | Negative | Bot commit message | No skip-CI marker (`[skip ci]`, `[ci skip]`, `[no ci]`, `[skip actions]`, `[actions skip]`, `skip-checks: true`) | AC1 |
| S7 | Negative | Render Assets run on PR #182's own head (nothing to render) | Dispatch step skipped: no dispatched runs without a bot push | AC1 |
| S8 | Negative | Statuses on PR #182's own head caf2636 (pull_request runs) | No `(bot commit)` status posted outside `workflow_dispatch` | AC1 |
| S9 | Static | `node --test unit/render-assets/bot-commit-checks.test.mjs` in the detached QA worktree | Passes | AC1 |
| S10 | Static | `actionlint` on `.github/workflows/*.yml` | No new findings beyond the pre-existing SC2206/SC2086 notes | AC1 |

**Out of scope (not tested):** pushing with a GitHub App token; any notification when a run is held; making the held pull_request runs disappear.
