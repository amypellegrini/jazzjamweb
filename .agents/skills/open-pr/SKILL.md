---
name: open-pr
description: "Use whenever the user asks to open a pull request for the current branch. Reviews uncommitted changes, commits them atomically (defers to the `commit` skill), pushes the branch with upstream/protected-branch safety checks, opens the PR with `gh pr create` against `main`, and syncs the driving issue to Desk Check after verified cutover only for a ready PR; preserves branch/draft WIP in In Progress. Refuses to run on `main`."
---

# Open PR

Apply these steps whenever opening a pull request for the current branch.

## Pre-condition — never run on `main`

If the current branch is `main`, refuse. Pull requests are opened from feature branches; there is nothing to open against `main` itself. Surface the current branch name and stop.

The base branch is always `main`. `master`, `develop`, and per-repo base overrides are out of scope — this skill targets `main` only.

## Step 1 — review uncommitted changes

Inspect the working tree with `git status` and `git diff`. Anything not yet committed must be grouped into commits before the PR is opened — work through it in Step 2.

## Step 2 — commit outstanding work

Group related changes into atomic commits — **defer to the `commit` skill** for atomicity and Conventional Commits 1.0.0 format. One concern per commit; never bundle unrelated changes. If the `commit` skill's rules aren't already in context for this conversation, read that skill first.

Skip this step when the working tree is already clean and the branch already carries the commits to be reviewed.

## Step 3 — push the branch

Push the current branch, observing these safety conditions:

- **No upstream tracking ref** — set it as part of the push: `git push --set-upstream <remote> <branch>`.
- **Protected branch** — never push one without explicit authorization in the conversation.

The `commit-and-push` skill encodes the same conditions; when it is installed in the repo, defer to it. `open-pr` does not depend on it being present.

## Step 4 — open the PR

**Push early.** Open the draft PR (`gh pr create --draft`, `Refs #N`) as soon as the branch has its first commit, and push every later commit to it; do not wait for the work to be finished, and do not keep commits only locally (`docs/workflow-lifecycle.md` → *Owner decisions*). Marking it ready is the separate, later step below.

**Decide readiness first.** For unfinished implementation or an explicitly requested WIP preview, push the branch only or create a draft with `gh pr create --draft`. Use `Refs #N`, not a new closing link that could trigger project automation. WIP stays In Progress and starts no formal validation; do not sync step 5/6. Inspect actual `isDraft` on any existing PR and preserve it unless the work is explicitly being made ready. A completed implementation can open a ready PR even with CI, review and QA outstanding. Mark an existing draft ready only when the task authorizes readiness; add the appropriate issue link safely at that boundary, verify `isDraft=false` and follow step 5. Ready starts review and CI immediately; Desk Check acceptance releases QA independently of review/CI. Before cutover use local coordination; afterward respect active automation claims. Do not duplicate.

Before resolving the issue, always query existing open PRs for the current branch
with `gh pr list --repo <owner/repo> --head <branch> --state open`. If exactly one
exists, reuse/update it; if more than one matches, ask which one. Never run
`gh pr create` when reusing a PR, even if an explicit issue or numbered branch
already resolves the issue. Capture any existing closing references for comparison.

Then resolve the driving issue before creation, in this order:

1. Use an explicit issue reference supplied with the task, and verify it exists.
2. Otherwise parse `<N>` from `codex/<N>-...`, `feature/<N>-...` or `feat/<N>-...`
   (also accept conventional-commit prefixes such as `fix/`, `test/` and `chore/`).
3. Otherwise use the captured existing PR closing references, if any.
Check all available references for conflicts before creating or editing a link;
issue resolution never bypasses the independent duplicate-PR check above.

If no issue is identified and the task is not issue-driven, create the PR without
an auto-close link and report board synchronization as not applicable. If the task
is explicitly issue-driven but the reference is missing, ask for that reference.
A branch name without a number is valid; never invent an issue number.

For a resolved issue, read its live board state before adding a closing link.
Linking can trigger project automation. If it is Blocked or already In Testing,
Ready For Sign Off or Done, preserve the state: create the PR without a new closing
link (use Refs), report the deferred link and missing prerequisite, and skip board
mutation. Do not refuse PR creation just because a link cannot safely be added.

Run `gh pr create` against base `main`:

- **Title** — a concise summary of the branch's intent; Conventional-Commits-style where it fits.
- **Body** — a short summary of what changed and why, plus a test plan when tests were touched.
- **Issue auto-close link** — when the work is issue-driven, the body **must** contain
  `Closes #<number>` (or `Fixes #N` / `Resolves #N`) on its own line, so the issue closes on merge.
  Use the issue resolved above; honor the deferred-link case above. A bare `Refs #N` does **not**
  create the link and does **not** close the issue — use it for partial contributions or the deferred-link case above.

**Add an eligible closing link at creation.** GitHub Projects' "Pull request linked to issue"
automation fires the moment the link appears and resets the item's status. Created with the link,
that fires here, and step 5 corrects only the eligible transition under the active board contract. Added days later, it
fires then instead — yanking an item out of "Ready For Sign Off" mid-acceptance, for no reason
connected to the work.

When `gh pr create` returns, report the PR URL, and confirm the link registered:
`gh pr view <pr> --json closingIssuesReferences` should list the driving issue. For an issue-driven PR with a link added, an empty list means the keyword is
missing or malformed — fix it before moving on. An intentionally omitted/deferred
link is reported, not silently added here.

## Steps 5–6 — ready PR board handoff

Read `docs/workflow-lifecycle.md`. A draft stops before any board mutation. When
cutover is verified, an eligible linked In Progress item moves to **Desk Check**;
review starts immediately, formal QA waits for owner readiness on the exact head.
Before explicit cutover use existing board contract and scoped local coordination;
the event watcher is evidence-only. Do not invent a missing column. Do not reroute
later or human-parked items because a PR was linked.

Resolve active project, existing issue membership, Status field and exact target
option IDs fresh using `gh project list`, `gh project field-list`, and
`gh issue view --json projectItems`. If multiple projects are ambiguous, ask;
if membership/option/authorization is missing report and stop rather than add an
item just to manufacture eligibility. Verify ready PR SHA, linked issue and current
state immediately before the single authorized status update. Use
`gh project item-edit` with the resolved IDs; re-fetch issue projectItems and verify
the actual state. Do not regress later states, move into/out of Blocked, or overwrite
a concurrent human decision. Report skipped/incomplete moves clearly.

> **Issue auto-close link.** Handled in step 4, which opens the PR *with* `Closes #<number>` and
> verifies it registered. Non-GitHub trackers may need different syntax; that remains a follow-up.
