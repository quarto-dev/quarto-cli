# Preparing a plan for execution

A plan is written months before it runs, against a `main` that has moved since: line numbers drift, files are renamed, tools appear or never existed, decisions settle, and other PRs leave corrections in `OPEN-DECISIONS.md`.
Before execution, check the plan's citations, commands and assumptions against current `main`, fold in the applicable corrections from `OPEN-DECISIONS.md`, and leave the plan executable as written.

The preparatory session runs in the plan's worktree and its result is the first commit of the `rt/` branch (no docs PR to wait for); a plan prepared well ahead of its launch may instead go through a docs PR.
It runs locally, with the dev build and the test harness available, as close as possible to the launch (same day or the day before); a plan prepared more than a week before launch, or whose dependency merged since, is prepared again: the coordinator stops at step 0, and a preparatory session reruns steps 1 to 7 and updates the existing "Ready to launch" section.
It never executes a plan task and never touches `src/`, `tests/` or `tools/` except to try a code block or a mechanical task's edits on a scratch branch that is discarded.

Inputs: the plan `NN-*.md`, `OPEN-DECISIONS.md`, `main`.
Output: one commit that changes the plan and `OPEN-DECISIONS.md`, with a "Ready to launch" section at the top of the plan.

## Steps

1. **Preflight.** `git fetch upstream main` and work on a branch from it. Run `quarto run tools/plan-preflight.ts dev-docs/runtime-migration/NN-*.md` (or `node tools/plan-preflight.ts …`). Use the output as the input of steps 2 to 6; step 7 reruns preflight on the edited plan.
2. **Fold the rows.** Print the plan's rows with the four `rg` commands at the top of `OPEN-DECISIONS.md`. For each row that applies, edit the plan where the row says (the task's step, the Files list, the table) so that the plan says what the corrected step does. Then, by kind of row:
   - A correction that applies to this plan alone: remove it from `OPEN-DECISIONS.md`. If its decider column also names a person for one part (an open sub-question), fold only the settled part, keep the row for the open part, and list it as a prerequisite in "Ready to launch".
   - A row that names several plans ("PRs 03, 05, 06 and 07, …"): leave it unchanged; other rows and docs cite it by name and the other plans still need it.
   - A settled decision: leave it as the record the plan and other rows cite; fold only the action it asks of this plan.
   - An open choice still waiting for its decider: leave it, and list it as a prerequisite in "Ready to launch".
   - A row for a range or a phase ("PRs 33–37", "Phase 1"): leave it; say in "Ready to launch" whether it applies and why.
3. **Fix what preflight found, in the text.**
   - Re-check every `path:N` citation: replace the number, or cite the symbol instead of a line, as README "Decisions and conventions" allows for rewritten plans.
   - Replace a tool that does not exist with the current one (`update-lock.sh` → `QUARTO_UPDATE_DENO_LOCK=1 ./configure.sh`).
   - Add `--allow-import` to every `deno check`.
   - Replace `git add -A` with explicit paths, `/tmp` paths with a path that survives the session, and `changelog-<old>.md` with the current changelog.
   - Move every push, PR or branch-protection change into its own `Step N (maintainer):` step, including one the plan only implies (such as "Push:" in its Verification); drop it once checked unneeded.
   - Delete cancelled steps (a status edit of `README.md`, decided 2026-12-10) instead of annotating them; when such a step also commits other files, keep that part.
   - Remove phantom prerequisites from `Depends on`, and put the "For agentic workers" line in `_TEMPLATE.md`'s current wording.
4. **Check the caller and site lists.** For every symbol, file or workflow the plan deletes, moves or renames, `rg` across `src package tests tools dev-docs .github news` including Lua and shell files, and compare with the plan's list (PR 00c missed a Lua caller; PR 39's inventory missed a `dev-docs` checklist line). For every mechanical rewrite (`sed`/`awk`, a shell helper), check the tools that landed since (`ls tools/`, `git log --oneline <plan baseline>..main -- tools/`); if a tool covers it, compare its dry run with the plan's file list.
5. **Try the code blocks**, on a scratch branch that is discarded at the end; what was proven goes into "Ready to launch", what was fixed goes into the plan.
   - Mechanical plan (deletions, renames, a codemod): apply its task's edits and run the task's verification and acceptance commands as written (PR 39's acceptance `rg` excluded `.git/**` but not a worktree's `.git` file, so it could never print nothing).
   - New `ts` block: write it where the plan puts it, run `deno check` (through the dev launcher's import map) and its test through the harness. For a block that changes an existing function, apply it and run the tests the plan names for that task.
   - Search every function the plan defines in `tests/utils.ts`, `tests/verify.ts`, `tests/unit/**/utils.ts` and `src/`, and reuse an existing helper. No block outside `src/deno_ral/` reaches `Deno` indirectly (`globalThis`, `self`, `window`, destructuring, alias); no block for `src` or `package/src` writes a `Deno.*` call the layer already covers (preflight check 2); no comment in a block names a plan or PR number (preflight check 3).
   - A command that deletes part of the dev build (`quarto-bld prepare-dist` removes the ignored `package/dist/config`, which discarding the scratch branch does not bring back): run it only with that directory saved and restored, as `.github/workflows/test-bundle.yml` does, or leave it to CI and list it under "Not verified".
6. **Refresh the facts.** The `main` SHA and the Deno version the Context cites; the expected ratchet deltas against the committed `tools/runtime-boundary-baseline.json`; workflow step names; "Quarto 1.11/1.12" wording against the release correction row; test file names; every list the plan enumerates without a line number (files kept, modules, call sites) against `ls` or `rg` on `main`, since preflight checks only cited lines (PR 39's kept-modules list missed a module added after it was written).
7. **Write "Ready to launch"** (template below) at the top of the plan, right after the header block. A plan split into parts (07a and 07b) is prepared per part: the section names the tasks it covers and their own dependencies, each part runs on its own branch (`rt/07a-…`, `rt/07b-…`), and the later part gets its section when it is prepared. The section shifts every line of the plan: run `rg -n '(<plan file>|PR NN):[0-9]' dev-docs/runtime-migration` (citations are written both ways, e.g. `PR 25:27`) and update each citation still left (rows not retired, other plans, reviews), or cite a section or symbol instead. Then rerun preflight on the edited files and record that result (the coordinator compares with it). Show the maintainer the diff and the retired rows, and commit the plan, `OPEN-DECISIONS.md` and every file whose citation changed (explicit paths) with the message `runtime-migration: prepare PR NN for execution`. No README or HANDOFF edit.

Budget: one session, small context; a plan that needs more than that (a design gap, a dependency that is not really merged, a measurement nobody can make locally) is reported in the "Ready to launch" section under "Not verified" and the plan is not declared ready.

## "Ready to launch" section

```markdown
## Ready to launch

Prepared YYYY-MM-DD on `main` <sha> (Deno <version> from `configuration`).

- Dependencies merged: PR xx (#n), PR yy (#n). Open choices still needed before <task>: <row name> (decider).
- `OPEN-DECISIONS.md`: applicable rows folded as of <sha>; <k> rows folded into Tasks <n> and retired; shared rows <names> folded (left in place for the other plans); settled decisions <names> kept as records; rows <names> judged not applicable because <reason>.
- Preflight: <blocking/warning/info counts>; remaining warnings and why they are acceptable: <list>.
- Verified against `main`: <symbols, signatures, file names, workflow steps, counts> (one line each).
- Code blocks tried: <block> type-checks and <test> passes | not tried because <reason>.
- Maintainer steps: Task n Step m (push), Task n Step m (draft PR), …
- Tests to run, in order: <files>.
- Not verified: <what, and who can>.
```

Before Task 1, the coordinator follows `AGENTS.md` "Coordinator: step 0": rerun preflight and check the register for changes since the section's SHA.
