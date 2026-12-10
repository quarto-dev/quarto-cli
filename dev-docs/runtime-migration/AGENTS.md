# Agent instructions: runtime migration

These apply to any work in this directory or on a PR listed in README "The sequence": executing, reviewing, amending or closing out a plan.

Any agent tool may run these sessions; the `superpowers` sub-skill line in a plan header is optional.
Execute at most one plan task per session.
Tick its checkboxes, fold its execution-log updates into the task commit (a task with no commit step still commits the plan file), run the post-commit review, and stop at that task boundary (or earlier, before a maintainer step).
Keep any file a later task reads (a baseline, captured output) somewhere that survives the session, not `/tmp`, and record its path in the execution log.
Later tasks read it from that logged path, even if their commands name another one.
A fresh session resumes with the continuation prompt in README "How to execute a plan".
Write each maintainer-only action as its own `Step N (maintainer):` step (`_TEMPLATE.md`). The executor stops before it and hands it to the maintainer.
When resuming at a maintainer step, verify that the maintainer completed it: for example, check that the commit was pushed, the PR exists, a `workflow_dispatch` run of the named workflow exists whose head SHA is the commit handed over (a pull-request run on the same SHA does not count) (a plan may dispatch the same workflow on the same branch more than once), or the PR is no longer a draft after `gh pr ready`.
If the step is still pending, stop without ticking it. Otherwise, tick it and resume at the first unticked step. Include the tick in the next executor commit.
After the last executor step, the coordinator's wrap-up session runs the plan's Verification, its review checklist and the whole-branch checks of "How to execute a plan", lists the checks that need an open PR as pending in the PR description (or in the description it drafts for the maintainer when no PR exists yet), then hands the branch to the maintainer.
A PR may be opened as a draft before the wrap-up, and stays a draft until the wrap-up has run; otherwise it is opened after the wrap-up.
Opening the PR (`gh pr create`) and marking it ready (`gh pr ready`) are maintainer steps.

A PR branch does not edit status in `README.md` or `HANDOFF.md` (decided 2026-12-10: those edits conflicted on every rebase). Step 0 (coordinator, on the PR branch) changes neither file; the open PR is the record that a plan is in progress.
When the PR merges, the coordinator follows [post-merge closeout](README.md#after-a-pr-merges) on a fresh docs branch.

Record a finding that changes another plan (a new blocker, a command that no longer works, a defect in its steps) in `OPEN-DECISIONS.md` and name the affected plan.
The affected plan's coordinator reads its rows at step 0 (README "How to execute a plan"). The executor follows the corrections where they override the plan. Leave the original instructions unchanged.

Step 0 starts with `quarto run tools/plan-preflight.ts dev-docs/runtime-migration/NN-*.md` (README "How to execute a plan").

## Proposed changes (2026-12-09, to confirm)

The rules above stay in force until the maintainer confirms each of these.

- Wrap-up evidence (proposed 2026-12-09, to confirm): the wrap-up may reuse executor logs taken at the same `HEAD` instead of re-running those commands. The limit of one plan task per session stays (confirmed 2026-12-10: it keeps each session inside the executor's context window).
