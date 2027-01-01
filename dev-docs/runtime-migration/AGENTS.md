# Agent instructions: runtime migration

This file is the single entry point for any agent session that works on a plan in this directory or on a PR listed in README "The sequence".
Read it whole; then read only what your session kind names below.
The other files are references: `README.md` is the execution index (sequence, dependencies, ground rules, post-merge closeout), `OPEN-DECISIONS.md` the register of open choices and corrections, `_TEMPLATE.md` the plan structure and the `deno_ral` vocabulary, `HANDOFF.md` the state and the reading order for planning sessions.

## Which session are you?

| Session | Reads | Does | Stops |
|---|---|---|---|
| **Preparatory** (one per plan, before its first task) | `PREPARE-A-PLAN.md`, the plan, its `OPEN-DECISIONS.md` rows | makes the plan executable as written: preflight, rows folded, citations and commands fixed, code blocks tried; writes the plan's "Ready to launch" section | when the section is written and committed, as the first commit of the plan's `rt/` branch or on a docs branch |
| **Coordinator** (step 0, wrap-up, closeout) | the plan's "Ready to launch" section, README "How to execute a plan" and "After a PR merges" | creates the worktree, hands tasks to executors, runs the wrap-up checks, prepares the PR description, runs the post-merge closeout | at the maintainer steps (push, `gh pr create`, `gh pr ready`) |
| **Executor** (one plan task per session) | the plan, from "Ready to launch" to the end of its task; the execution log | works the task's checkboxes top to bottom, commits at its commit step, updates the execution log | at the task boundary or before a maintainer step |
| **Planning** (writing or reviewing plans) | `HANDOFF.md` "Start here", then what it lists | edits plans and these docs on a docs branch | — |

A plan without a "Ready to launch" section has not been prepared: run the preparatory session first (`PREPARE-A-PLAN.md`). Its step 0 is not shorter by skipping that; the same checks move into the first executor session and cost more there.

## Rules for every executor session

Any agent tool may run these sessions; the `superpowers` sub-skill line in a plan header is optional.
Execute at most one plan task per session: it keeps each session inside the executor's context window.
Tick its checkboxes, fold its execution-log updates into the task commit (a task with no commit step still commits the plan file), run the post-commit review, and stop at that task boundary (or earlier, before a maintainer step).
Keep any file a later task reads (a baseline, captured output) somewhere that survives the session, not `/tmp`, and record its path in the execution log.
Later tasks read it from that logged path, even if their commands name another one.
A fresh session resumes with the continuation prompt below.

Commits follow the plan's steps as written (a failing-test step followed by its implementation step may leave one red commit; no squash is required).
Changelog: a dependency bump gets a line under `## Dependencies` of `news/changelog-<version>.md`; a plan with no user-visible change says `Out: changelog` in its Scope with the reason.
A test that fails on an OS the executor cannot run: CI on that OS is the evidence; the reviewer triages the failure (`dev-docs/debugging-flaky-tests.md`); a test is never disabled, skipped or quarantined to get green; a manual Windows or macOS step the executor cannot do is done by the maintainer (README "Roles") or, when the plan names a CI job that covers it, trusted to that job with a line in the PR description saying so.
Code comments in `src/` and `tests/` describe the code as it is now, without plan or PR numbers; what a later PR changes belongs in that PR's plan.

Progress tracking (decided 2026-10-28):

- The plan file ends with an "Execution log" section: one entry per task with the commands run and their quoted output; numbers reported anywhere (test counts, ratchet counts, dry-run summaries) are copied from real output.
- Status in a tracker, if the maintainer keeps one, stays in that tracker (HANDOFF "Tracking"); nothing about it is committed.
- A plan may be executed over several sessions: hand off at a task boundary (a commit point) or before a maintainer step, never elsewhere mid-task.
- Continuation prompt for a fresh session: "Continue executing PR NN in worktree `<path>`. Read `dev-docs/runtime-migration/NN-*.md` from its 'Ready to launch' section and its execution log. Resume at the first unticked step, following the handoff rule in `AGENTS.md`."
  This is how every executor works, with or without sub-agent tooling: the artifacts above replace an orchestrator's memory.

## Maintainer steps and the handoff rule

Actions reserved to the maintainer (README "Roles"): `gh pr create`, `gh pr ready`, `git push` to `quarto-dev/quarto-cli`, `gh workflow run`, `gh label create` and branch-protection changes.
Write each as its own `Step N (maintainer):` step (`_TEMPLATE.md`). The executor stops before it and hands it to the maintainer.
When resuming at a maintainer step, verify that the maintainer completed it: for example, check that the commit was pushed, the PR exists, a `workflow_dispatch` run of the named workflow exists whose head SHA is the commit handed over (a pull-request run on the same SHA does not count) (a plan may dispatch the same workflow on the same branch more than once), or the PR is no longer a draft after `gh pr ready`.
If the step is still pending, stop without ticking it. Otherwise, tick it and resume at the first unticked step. Include the tick in the next executor commit.
PR branches are pushed to `upstream` (`quarto-dev/quarto-cli`), never to a fork, and the PR is opened from there.
A PR may be opened as a draft before the wrap-up, and stays a draft until the wrap-up has run; otherwise it is opened after the wrap-up.

## Coordinator: step 0, wrap-up, closeout

Step 0, on the PR branch:

1. If the preparation was committed on the plan's `rt/` branch, reuse that worktree and branch (creating the branch again fails, and a new worktree from `upstream/main` lacks the preparation commit); fetch and rebase it onto `upstream/main` first, so that preflight reads the merged files. Otherwise create the worktree from `upstream/main` (README "How to execute a plan"). Run the steps below in that worktree. Verify that every plan in the "Ready to launch" section's dependency list is merged. A section dated more than a week ago, or older than a dependency's merge, sends the plan back to preparation (`PREPARE-A-PLAN.md`).
2. Run `quarto run tools/plan-preflight.ts dev-docs/runtime-migration/NN-*.md` (or `node tools/plan-preflight.ts …`). On a prepared plan, expect the result recorded in "Ready to launch"; a new finding means `main` moved since preparation: fix the plan text on the PR branch and record it in the execution log before Task 1. Do not reread the whole register: read only what changed in it since preparation (`git diff <the section's main SHA> upstream/main -- dev-docs/runtime-migration/OPEN-DECISIONS.md`). An added or changed row that applies to the plan (naming it, "Any plan", or a range or phase covering it) was written after preparation: fold it into the plan the same way and record it in the execution log. Rows the preparation folded on the `rt/` branch still show on `upstream/main` until the PR merges; they are not in that diff.
3. Do not edit status in `README.md` or `HANDOFF.md` (those edits conflicted on every rebase); the open PR is the record that a plan is in progress.

After each task's commit, the reviewer runs a reuse and simplification pass over the task's diff, on top of the plan's own review checklist: the plan checks behaviour, this pass checks the code as committed.

Wrap-up, after the last executor step: run the plan's Verification, its review checklist and these whole-branch checks. You may reuse a command's recorded output if the executor ran it at the commit under review.

```bash
git diff main...HEAD -- src tests ':!src/deno_ral' | rg -nP '^\+.*(\bglobalThis\b|\bDeno\b(?!\??\.))'   # typeof Deno and prose hits are fine
git diff main...HEAD -- src tests | rg -n '^\+.*(//|\*).*\bPR [0-9]'
git diff main...HEAD -- tests | rg -n '^\+\s*(export )?(async )?function \w+'
```

Search `tests/` and `src/` for each function name the last command prints: an existing helper is reused, not added again.

List checks that need an open PR as pending in the PR description (or draft the description for the maintainer if no PR exists yet), then hand the branch to the maintainer.
When the PR merges, follow [post-merge closeout](README.md#after-a-pr-merges) on a fresh docs branch.

## Findings that change another plan

Record a finding that changes another plan (a new blocker, a command that no longer works, a defect in its steps) in `OPEN-DECISIONS.md` and name the affected plan.
If that plan is already prepared, also update its "Ready to launch" section (or say in the row that the section must be redone).
The affected plan's preparatory session folds the row into the plan; for a plan already prepared, its coordinator's step 0 does; for a plan already executing, the coordinator writes it into the plan on that branch before the affected task starts.
