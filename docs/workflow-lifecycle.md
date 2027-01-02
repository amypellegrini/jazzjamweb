# Desk Check, review, QA and acceptance lifecycle

Both Claude and Codex workflows use this contract. The Workbench
[canonical board document](https://github.com/amypellegrini/jazzjam-workbench/blob/main/docs/board-columns.md)
and [parallel validation contract](https://github.com/amypellegrini/jazzjam-workbench/blob/main/docs/parallel-validation.md)
are the authorities. This child-only procedure implements the same contract when the
umbrella checkout is unavailable.

## Owner decisions that bind every rule below

Decided by the owner on 2 Jan 2027. The Workbench
[parallel validation contract](https://github.com/amypellegrini/jazzjam-workbench/blob/main/docs/parallel-validation.md)
holds the full text under *Owner decisions*. Where any other sentence in this document,
a skill or an agent profile disagrees, these win.

1. **Code review runs in a cloud environment, never on the owner's machine**, as soon
   as the PR is marked ready, in parallel with the Desk Check and QA. The reviewer is the
   Codex/Dot/ChatGPT automation or a Codex cloud task, or a Claude cloud review (a cloud
   session, a remote agent or the Claude GitHub Action). One review per head. A local
   `dev validate` may dispatch the review to a cloud environment but never runs it in a
   local worktree. With no cloud environment, review is outstanding: report it, and never
   substitute or record a local review. Findings are posted to the PR by default.
   The wired reviewer is the Claude GitHub Action in
   `.github/workflows/claude-review.yml`: it runs when a PR is opened ready, marked
   ready, reopened or pushed to while ready, reviews the exact head against the base
   branch's `.agents/skills/code-review/SKILL.md`, posts the findings on the PR and the
   `Code review — <date> — <full SHA> — <verdict>` record on the linked issue, and skips
   a head that already has one. It needs the `CLAUDE_CODE_OAUTH_TOKEN` secret and the
   Claude GitHub App; without the secret the run is skipped with a warning and the
   review is outstanding. To ask again on the same head, re-run that workflow's latest
   run for the PR. It never moves the board.
2. **QA may run locally when needed** (the phone, a listening check), within the limits
   under *Safe tests*.
3. **Push early, to a draft PR.** Open a draft PR with `Refs #N` as soon as the first
   commit exists and push every commit after it. Long-lived local branches are not used.
   A draft is WIP in In Progress and starts nothing. Rework on a ready PR converts it
   back to draft first (`gh pr ready <n> --undo`).
4. **The Desk Check is for functional changes**: behaviour an acceptance criterion
   describes, or anything the owner would see, hear or read in the product. Refactors
   that keep behaviour, tests, comments, docs, CI and tooling are not; when in doubt, it
   is functional. A head with no functional change carries the owner's standing waiver:
   record `Desk check readiness — <full SHA> — waived` with the reason
   `no functional change: <what changed>`. After rework the same rule decides whether a
   fresh Desk Check is needed. Any other waiver needs the owner's explicit decision.
5. **Website copy is written by ChatGPT or Codex and implemented by Claude.** The
   implementer uses the strings in the issue's latest `## Copy handoff` comment exactly.
   With no handoff it keeps the existing text or leaves the string out and records it
   under `Outstanding copy` on the issue; it never writes the wording, placeholder
   included. Review and QA compare the page with the handoff. Content approved in the
   private editorial loop is not reopened downstream. App in-app text is outside this
   rule.

## Cutover and ready PR

1. Preserve WIP on a pushed feature branch or a draft PR. Drafts remain In Progress;
   don't add a closing issue link if it would trigger an inappropriate board move.
   Batch substantive changes on a draft or branch before marking ready; do not make
   partial ready pushes that repeatedly dispatch validation. When implementation is
   ready, open a ready PR or explicitly mark its draft ready. After verified cutover
   a linked In Progress item moves to Desk Check without waiting for CI. Existing
   board membership and later/human-parked states are respected. Never infer readiness
   from a push, draft PR or green CI.
2. Before all three Workbench and child migrations are accepted/landed, lossless board
   option update is owner-authorized and verified, and event delivery is demonstrated,
   the event automation is evidence-only. The scoped local coordinator is default
   until the owner records cutover in the Workbench iteration doc. Use the existing
   active board contract before cutover, never invent a missing column. After cutover
   the event coordinator starts review and CI on a ready head. It waits for the owner's
   accepted Desk Check before starting formal QA, which does not wait for review/CI.
   Local `dev validate` is scoped fallback if automatic dispatch is disabled, failed,
   or unavailable after checking its live state; if activity is ambiguous, don't compete.
   Inspect live claims/results. Use independent detached read-only-on-code worktrees.
3. Read the trusted base branch's exact repository
   `.agents/skills/code-review/SKILL.md` and issue criteria; do not resolve a
   similarly named built-in skill. Review and QA workers record exact-head evidence;
   neither changes code, formally approves, merges or moves boards. The common
   coordinator owns the join.

## Early human Desk Check

On WIP, an exploratory desk check is feedback only, with no board movement. For a
ready PR the owner sees the actual build alongside code review. Record demoed ACs,
feedback, exact SHA, and the explicit owner decision whether the build is ready for QA.
The readiness record on the linked issue must include:

```
Desk check readiness — <full SHA> — <accepted | waived | rework | blocked>
```

Include the owner's decision and evidence. Post that same line and a link to the
issue record on the exact open ready PR to wake the coordinator. Only a verified
owner decision on the tested head releases QA; lack of feedback, comments or board
position alone never do. A waiver requires explicit owner approval for that head.
Reuse exploratory evidence only when demonstrated unchanged and the owner explicitly
accepts the ready head. On rejection use same-PR rework; a substantive new head
requires fresh desk readiness. Preserve verified legacy evidence at cutover; obtain
explicit owner head-specific readiness/waiver where missing. Final sign-off remains
separate. No automatic regression, promotion or sweep of existing issues.

## Safe tests

Website QA uses only isolated local disposable builds (Eleventy or local Worker
with stand-ins), unique verified localhost ports, or an explicitly authorized
isolated sandbox with nonproduction credentials/data. No QA against production,
deployments, real migrations, real purchases or live secrets. Block unavailable
scenarios rather than fabricate a pass.

Native phone QA, desk checks and sign-off all use one shared atomic device lock on
the actual ADB host: `$HOME/.jazzjam-qa-device.lock`. Acquire by atomic mkdir; store
unique owner run ID, host, PID, issue and device serial, verify ownership/current
installed build before evidence, release only own lock after restoring settings.
Run headless/cloud-safe scenarios immediately. If no device or lock cannot be
acquired in a bounded 45 minutes, mark device scenarios blocked; unattended runs
never pause all QA. Never use a remote device where this shared lock is unavailable;
recover stale locks only after verifying the owner has stopped. No fabricated
emulator, listening or human evidence. An attended owner may explicitly choose an
emulator; label it accurately. WIP/draft exploratory tests cannot promote.

## Claims and independent evidence

Before launching an eligible missing lane, inspect the open ready PR, associated
issue, trusted SHA-stamped records, desk readiness, and active claims. Prefer the
designated coordinator; avoid competing automation/local sessions. The common key
is `<repo>#<PR>@<full-SHA>:<review|qa>`. A fallback records
`Validation claim — <key> — <unique run id>` and `Expires: <UTC timestamp>` on
the linked issue/PR if no active claim or current result exists; re-read claims and
results before starting. Earliest live claim (GitHub creation time and comment ID)
owns that lane. If uncertain, do not duplicate. On completion post a matching
result or `Validation claim released — <key> — <run id>`. Claims are coordination
records, not a transactional lock; prefer a single designated coordinator. Do not
retry failed same-head implementation automatically. Resume blocked/unverified
QA only after the environment becomes available or owner explicitly asks.

- Code review: `Code review — <date> — <full SHA> — passed` (or `changes requested` /
  `unreviewed`), linked PR, concrete findings and next action. Only `approve` with
  no blockers or unresolved questions maps to `passed`; `request-changes` or
  blockers map to `changes requested`; `comment`, unknown or incomplete is
  `unreviewed`. Pending CI can be recorded alongside review; failing CI blocks join.
- QA: separate assessment with `Tested SHA: <full SHA>` and
  `Result: <pass | gaps | blocked | unverified>`, per-scenario evidence and next action.
  After desk readiness QA can finish first. A true pass covers required scenarios;
  pending native/human-only scenarios cannot be called a pass.
- Only trusted workflow evidence counts. Verify owner/authorized workflow author,
  run provenance, exact SHA, and linked evidence; arbitrary public comments or edited
  records of uncertain provenance are not trusted. For multiple trusted records on
  a current/equivalent head, use latest by creation time and comment ID; later pass
  after a failure needs documented authorized retry or rework, else fail closed.
  Re-fetch live head and CI before reporting/moving; old heads are historical.
  Optional outward-facing comments/approvals retain separate authorization constraints.

## Common join and board transitions

Either lane finishing, accepted Desk Check, CI becoming green, or scoped resume
invokes the same join. If Workbench is available, use `scripts/validation-gate.py`;
otherwise apply identical conditions. Discover existing linked issue, project item,
field and exact options fresh. Re-fetch open ready PR, full current head,
owner Desk Check, CI, both trusted records, claims and existing status before mutation.
Missing membership/ambiguous linking, missing/stale readiness, pending or failed CI,
stale evidence, active claims or nonpassing lanes prevent promotion.

- After cutover, newly ready In Progress → Desk Check. Open review immediately;
  require accepted/waived desk readiness before starting formal QA.
- Desk Check accepted: → In Review if review/CI outstanding; → In Testing if they
  pass and QA is outstanding; direct to Ready For Sign Off if all gates pass.
- In Review or In Testing → Ready For Sign Off only when desk readiness, both
  current-head lanes and green CI are verified and no claims remain. In Review →
  In Testing when desk accepted and review + CI pass with QA outstanding. QA-first
  completion retains evidence in In Review. Don't rerun merely because review finishes.
- Draft/closed PR, later board state, human-parked Blocked, unrelated issue or missing
  live IDs: no automatic mutation. A changed head invalidates stale sign-off; start
  eligible missing lanes without regressing the board and surface need for fresh
  desk readiness and final approval. Do not automatically fix, approve, close,
  merge, create membership or park work.

Record evidence before the move and verify afterward; if either fails, report
incomplete handoff. Failure remediation is separate development on the same PR.
All actual board moves belong to the single coordinator, not workers. Event automation
remains evidence-only until coordinated migration, verified delivery, board option
and explicit owner cutover. CI wait is bounded to 45 minutes; pending → resume the
join via scoped `dev validate`, not re-run passed lanes.

## Main sync carries evidence forward

A PR head reached from a recorded SHA only through verified
`Main sync — <date> — <old-sha> → <new-sha>` issue records (the workbench
`sync-main` skill) counts as that recorded SHA **throughout this document**,
including Desk Check, review, QA and final sign-off. Verify the complete chain;
green CI remains required on the actual current head. Any commit not covered
by such a record is a changed head.

## Human acceptance and merge

For board-tracked work, close-issue requires Ready For Sign Off, current-head
accepted Desk Check, passing review and QA, green CI, and explicit human approval
of each acceptance criterion on that build. Reuse an observable demo across
criteria when appropriate, but record each criterion's explicit verdict, never
infer approval of one from another or from silence. The workbench sign-off skill
collects and records those decisions; without Workbench demonstrate each criterion
and record each decision on the issue with full SHA. Preserve verified unchanged
approvals. Never replace product acceptance with code-review approval.

A direct merge request does not itself establish QA or per-criterion acceptance.
Report missing gates and route to validation or sign-off. For untracked work,
require explicit human merge authorization and report board stages as not applicable.

Re-fetch status/head/CI before merging; changed heads invalidate stale records.
Blocked stays human-owned. Use `--match-head-commit <verified-SHA>` when squash
merging. After confirmed merge, move only Ready For Sign Off → Done; Done is
idempotent. Any other status is reported unchanged. After the authorized child
merge, invoke the Workbench's scoped post-merge pointer update, verifying the
actual merged SHA on child origin/main. If Workbench is unavailable or the pointer
guard refuses, report the exact outstanding pointer action without another merge or
manual workaround. Never alter other pointers, dirty checkouts or production.
