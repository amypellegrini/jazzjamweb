---
name: close-issue
description: "Merge a PR after current-head Desk Check, review, QA and explicit human acceptance; verify the driving issue, squash-merge, and clean up the branch. Code-review approval alone never authorizes product acceptance."
---

# Close issue

Read [the shared lifecycle contract](../../../docs/workflow-lifecycle.md) before
acting. Both Claude and Codex use its acceptance, Blocked and same-head rules.

1. Resolve the repository, open PR, full head SHA and driving issue explicitly.
   Read the issue, comments, PR diff and current project items. List each acceptance
   criterion with its verification evidence; missing evidence is a gap, not a pass.
2. For board-tracked work require Ready For Sign Off, accepted/waived current-head Desk Check, passing review
   and QA records, and the human's explicit per-criterion sign-off. Quote/link the
   human decisions. If a gate is missing, report the actual status and next action:
   review handoff, qa-test, or sign-off. A reviewDecision of APPROVED, green CI,
   a coordinator instruction or silence does not supply human acceptance.
3. Verify the PR's closingIssuesReferences includes the driving issue. A PR that
   contributes only part of a cross-repo issue uses Refs instead of auto-closing it;
   close that issue only after all its work is accepted and merged. If adding a
   missing closing link is appropriate, use `gh pr edit --body-file`, then re-fetch
   board state: link automation may have changed it. Do not force it back or merge
   with an unmet status gate.
4. Read and follow check-ci in this tool's skill directory (or `gh pr checks` if
   unavailable). Require green configured checks at the verified head. Missing or
   pending checks are not green; if CI is not configured, report the missing gate
   and require an explicit user acknowledgement before proceeding.
5. Immediately re-fetch PR head, CI and board state and revalidate the shared
   contract. Squash-merge with `gh pr merge <PR> --repo <owner/repo> --squash
   --delete-branch=false --match-head-commit <verified-SHA>`. A mismatch stops the
   merge and requires fresh verification. Confirm merged state and merge commit.
6. Clean up only this task's branch/worktree. Check `git status --porcelain` and
   `git worktree list` first; leave dirty or other-task checkouts untouched. In this
   task's clean checkout, fetch main, switch to `main` and pull with `--ff-only`.
   If main is owned by another worktree, detach this checkout at `origin/main`
   instead; do not switch that other worktree. A disposable task-owned worktree
   may be removed from outside it. Only then delete the feature branch. Confirm
   its tip still equals the verified merged PR head before local deletion and use
   `git branch -D <branch>` only after that check (squash merges fail `-d` ancestry
   checks). Delete the remote branch with an explicit lease on that same SHA:
   `git push --force-with-lease=refs/heads/<branch>:<verified-SHA> origin :refs/heads/<branch>`.
   A newer tip or another checkout keeps the branch intact; report incomplete cleanup.
7. Re-fetch project items after merge. Move only Ready For Sign Off to Done with
   live IDs, then verify. Already Done needs no write. For every other status,
   including Blocked, leave it unchanged and report the discrepancy to the human.
8. Report PR URL, merged SHA, issue state, cleanup, AC evidence, CI and the exact
   human authorization. Report actual board state, including any incomplete cleanup.

## Post-merge pointer update and next step

After verified successful child merge and Done, report the exact merged SHA. If
delegated by Workbench close-issue, return it and let that coordinator run the pointer
update once. Otherwise, when the enclosing Workbench checkout is available, invoke
its `bump-pointers` skill in scoped mode:

```sh
bash <workbench>/scripts/bump-pointers-main.sh --child <this-repo> --merge-sha <verified-full-merge-sha>
```

The authorized successful sign-off/close includes this one exact gitlink update,
never any unrelated pointer, feature branch or arbitrary SHA. Use the existing
safe script and normal hooks; do not touch the user's worktree or bypass refusal.
If unavailable or refused, report the exact pointer action still outstanding.
Do not repeat a successful child merge or run pointers:bump in the user's checkout.
If stopped at a gate, report the actual state and missing Desk Check, review, QA,
CI or final acceptance step; no pointer action is due.
