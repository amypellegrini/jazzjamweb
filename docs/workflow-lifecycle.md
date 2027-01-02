# Review, QA and acceptance lifecycle

Both Claude and Codex workflows use this contract. The Workbench
[canonical board document](https://github.com/amypellegrini/jazzjam-workbench/blob/main/docs/board-columns.md)
and [parallel validation contract](https://github.com/amypellegrini/jazzjam-workbench/blob/main/docs/parallel-validation.md)
are the authorities. This child-only procedure implements the same contract when the
umbrella checkout is unavailable.

## Ready PR, independent lanes

1. Preserve WIP on a pushed feature branch or a draft PR. Drafts remain In Progress;
   don't add a closing issue link if it would trigger an inappropriate board move.
   When the owner/implementation task determines that the work is ready, open a
   ready PR or explicitly mark its draft ready. An open non-draft PR moves to In Review;
   do not wait for CI. Existing board membership and later/human-parked states are
   respected. Never infer readiness from a push, draft PR or green CI.
2. The configured JazzJam PR event automation is the default validation coordinator.
   It starts independent code review and QA at the same captured full head SHA. A local
   `dev validate` is a scoped resume/fallback when automatic validation is unavailable;
   it must inspect live claims/results before starting. Neither lane waits for the
   other to pass. Use separate detached read-only-on-code worktrees. CI runs in parallel;
   pending/red/unknown CI prevents promotion, not safe QA execution. Native device
   scenarios are blocked when a real device is required but unavailable; do not
   fabricate emulator or musical evidence. Explicit WIP/draft exploratory tests are
   not formal validation and cannot promote anything.
3. Read the trusted base branch's code-review skill and issue criteria; keep static
   review and actual acceptance-criteria QA independent. Review workers don't push or
   formally approve; QA workers never fix code. Record review and QA results against
   the exact head tested. The only board mover is the common coordinator.

## Claims and independent evidence

Before launching a missing lane, inspect the open ready PR, associated issue, trusted
SHA-stamped records and active claims. Prefer the designated event coordinator; avoid
competing automation/local sessions. The common job key is `<repo>#<PR>@<full-SHA>:<review|qa>`.
A fallback records `Validation claim — <key> — <unique run id>` and `Expires: <UTC timestamp>`
on the linked issue/PR if no active claim or current result exists; re-read claims and
results before starting. Earliest live claim (GitHub creation time and comment ID)
coordinates the lane. If uncertain, do not duplicate. On completion post a matching
result or `Validation claim released — <key> — <run id>`. These comments are coordination
records, not a transactional lock; prefer a single designated coordinator. Do not
retry a failed same-head implementation automatically. Resume blocked/unverified
QA only after the environment becomes available or owner explicitly asks.

- Code review: `Code review — <date> — <full SHA> — passed` (or `changes requested` /
  `unreviewed`), linked PR, concrete findings and next action. Pending CI can be recorded
  alongside the review verdict; failing CI is a blocking review finding.
- QA: separate assessment with `Tested SHA: <full SHA>` and `Result: <pass | gaps |
  blocked | unverified>`, per-scenario evidence and next action. QA can finish first.
  A true pass covers the required scenarios; pending native/human-only scenarios
  cannot be called a pass. Do not rerun valid same-head QA because review finishes later.
- Only trusted workflow evidence counts. Re-fetch the live head and CI before
  reporting or moving; if the head changed, the old records remain historical.
  Optional detailed outward-facing review comments/approvals retain their separate
  authorization constraints. Never merge from a review verdict.

## Common join and board transitions

Either lane finishing, CI becoming green, or a scoped resume can invoke the same join.
If the Workbench is available, use `scripts/validation-gate.py` per its documented JSON
input; otherwise apply the identical conditions below. Discover linked existing issue,
project item, field and exact options fresh. Re-fetch open ready PR, full current head,
CI, both trusted evidence records and existing board state immediately before mutation.
Missing membership/ambiguous linking, pending or failed CI, stale evidence, outstanding
claims, or a failing/blocked/unverified lane prevent sign-off. Green CI never means
review or QA passed.

- Both current-head review and QA pass, CI is green and no active claims remain:
  the coordinator moves In Review or In Testing directly to Ready For Sign Off.
  Do not require an intermediate In Testing move.
- Review passes and CI is green, but QA is outstanding/failed/blocked: In Review →
  In Testing. This is a projection of evidence, not the prerequisite for QA start.
  If QA passes first, keep In Review and preserve its result until the other gate passes.
- Draft/closed PR, later board state, human-parked Blocked, unrelated issue or missing
  live IDs: no automatic mutation. A newly ready, linked issue already in In Progress
  may enter In Review; do not create membership solely to manufacture promotion.
  No automatic regression, rework pickup, closing, formal approval or merge.

Record the evidence before the move and verify afterward; if either fails, report
incomplete handoff, not a false promotion. Failure remediation is separate development
on the same PR. A verified stale sign-off must be revisited rather than silently
carrying it forward. All actual board moves belong to the single coordinator, not
workers. The event automation is evidence-only until the coordinated migration across
Workbench and children is accepted and enabled.

## Main sync carries evidence forward

A PR head reached from a recorded SHA only through `Main sync — <date> — <old-sha> →
<new-sha>` issue records (the workbench `sync-main` skill: a rebase onto `origin/main`,
chained record to record) counts as that recorded SHA everywhere below: "unchanged
head", "the same SHA" and "current head" accept it. Green CI is still required on the
actual current head. Any commit not covered by such a record is a changed head.

## Human acceptance and merge

For board-tracked work, close-issue requires Ready For Sign Off, passing review and
QA for the current head, green CI, and explicit human approval of every acceptance
criterion on that build. The workbench sign-off skill collects and records those
 decisions; without the workbench, demonstrate each criterion and record each human
 decision on the issue with the full SHA. Preserve valid approvals already given in
 this session. Never replace missing product acceptance with a code-review approval.

A direct merge request does not by itself assert QA or per-criterion acceptance
happened. Report missing gates and route to independent validation or sign-off; this
procedure does not define a shortcut around the workbench acceptance process.
For untracked work, require explicit human merge authorization and report board
stages as not applicable rather than manufacturing membership or evidence.

Re-fetch status, head and CI before merging; a changed head invalidates stale
records. Blocked always stays human-owned. Use `--match-head-commit <verified-SHA>`
when squash-merging. After confirmed merge, move only Ready For Sign Off → Done;
Done is an idempotent success. Any other live status is reported unchanged, even
if the issue auto-closed. Never sweep In Review, In Progress or Blocked into Done.
