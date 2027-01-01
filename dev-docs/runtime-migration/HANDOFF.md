# Session handoff: runtime migration planning

## Start here

To execute, prepare or coordinate a plan, read [`AGENTS.md`](AGENTS.md) and stop there; it names what else to read for each session kind.
The reading order below is for planning sessions (writing or reviewing plans, the weekly check):

1. This file, to the end: state of the branch, what was decided, how to resume.
2. `00-assessment.md` section 0 (errata and decisions), then sections 1, 2, 7 and 11: why Node, what depends on Deno, the phased plan, the runtime-layer design.
3. `REVIEW-2026-10-15.md` sections 1, 2, 3 and 6: readiness per phase, the structural findings that shaped the rework, the landing strategy, the decisions table.
3b.
`REVIEW-2026-10-16.md` (the Codex review of the reworked plans, 21 findings) and `TRIAGE-2026-10-16.md` (every finding verified; the work split into maintainer decisions A1–A8, taken; a cross-plan reconciliation pass B1–B9, landed, one commit per item listed in the triage; and per-plan local corrections, bucket C, applied, and its step-4 re-read, done).
Its A9–A11 are still open: see "Known loose ends" below for where each is written.
4. `README.md`: the executable sequence, conventions, dependency graph and ratchet baseline.
   The index you consult while working, not the context.
5. `_TEMPLATE.md`: the normative vocabulary every plan uses.
6. `SPIKES.md`, then the plan file for the PR being executed.

The meeting summary with the roadmap and architecture drawings is a Claude doc (private until shared): https://claude.ai/code/artifact/4868893e-2d5f-4b0c-8035-bfbaa5f264fd.
The assessment is also published as a page: https://claude.ai/artifact/9thKkB7s15659uYgtwYUmW.
Both derive from the files here; the files are canonical.

Earlier state, the per-merge log and the planning-era notes are in [HANDOFF-HISTORY.md](HANDOFF-HISTORY.md); nothing there is needed to resume.

## State (2026-12-18)

- The plans merged to `main` as #15133 on 2026-10-20. Quarto 1.11.9 shipped on Deno 2.9.8 on 2026-10-30; `main` targets 1.12.
- Corrected release targets: boundary work and the script notice in 1.12 on Deno, Node in 1.13, bundled-Deno removal in 1.14. The release correction row of `OPEN-DECISIONS.md` governs old version promises, compatibility windows, rollback and changelog paths at plan step 0.
- Merged, 17 of 45 PRs: 02 (#15135), 02c (#15153), 02d (#15218), 00a (#15186), 09 (#15223), 10 (#15418), 11 (#15423), 12 (#15426), 13 (#15427), 14 (#15429), 08 (#15435), 22 (#15448), 14b (#15453), 00c (#15490), 00b (#15509, after #15259 landed its lockfile half), 39 (#15518), 03 (#15535).
  PR 01 is closed without a PR (README row 01).
- PR 00b (#15509, `adcd28293`): `quarto run`'s stdlib lock is frozen, `tools/check-test-imports.ts` keeps the unlocked tests inside the locked graph, and `Bundle Test` (one check per OS) builds the release bundle from an empty Deno cache with the frozen `deno.lock`, rejects external specifiers (`tools/check-bundle-externals.ts`) and renders HTML, a website, OJS, mermaid and a manuscript. A dependency change follows `dev-docs/add-typescript-dependency.md`.
- PR 00c (#15490, `61b9d4e18`): `.ts`/`.js` scripts run by `quarto run`, project `pre-render`/`post-render` or `ipynb-filters` print a one-time notice that they move to Node in Quarto 1.13 (`src/core/run/deno-notice.ts`); `QUARTO_RUN_DENO_NOTICE=0` silences it, and the test runners and the VS Code "Run Quarto test" configuration set it. `--dev` runs and Quarto's own scripts under `resourcePath()` print nothing. The notice links to `https://quarto.org/docs/projects/scripts-deno-to-node.html`, which the quarto-web author must publish before 1.12 ships. PR 35 removes the notice (its step-0 row lists the files).
- PR 39 (#15518, `21a5afc7b`): the `deno compile` build of the standalone `tinitex` is gone (`quarto-bld compile-quarto-latexmk`, the `Test quarto-latexmk` workflow, `quarto-latexmk.ts` and its metadata file, the `compile`, `install` and `updateDenoPath` helpers, `Configuration.importmap`). `quarto render --to pdf` is unchanged; the Rust rewrite lives in posit-dev/tinytex-rs. PR 25 and PR 37 no longer wait on it.
- Nothing else has started.
- Ratchet baseline (`tools/runtime-boundary-baseline.json`, `Deno.*` calls / std-import files): `src` 86 / 7, `src-js` 7 / 0, `resources` 12 / 1, `package/src` 194 / 0, `tests` 776 / 173. The `src` and `tests` counts include the prose `Deno.` in PR 00c's notice (`OPEN-DECISIONS.md`, PR 25 row).
- On `main`: `src/deno_ral/fs.ts`, `temp.ts`, `errors.ts`, `env.ts`, `process.ts`, `colors.ts`, `flags.ts`, `encoding.ts`, with contract tests under `tests/unit/ral/`; `tools/codemod-deno-ral.ts`; the end-to-end preview, Jupyter daemon, `inspect` pipe and process-group tests of PR 14b.
- Left on Deno on purpose, each with its owner:
  - the ratchet's `src` exclusions, standalone TS under `src/resources` and `src/webui`, and `src/core/lib` (bundled for the browser): skipped by the codemods of PRs 10–14;
  - `src/core/deno/monkey-patch.ts` and `src/core/performance/metrics.ts`, which patch `Deno`: PR 25 (Task 6 converts `metrics.ts` once PR 20b removes the patch);
  - process and stdio calls in `src/webui/quarto-preview/build.ts`, `src/resources/tools/ast-diagram/main.ts`, the julia-engine subtree, `src/core/lib/external/tree-sitter-deno.js` (PR 20b) and `src/resources/scripts/check-usage.ts` (PR 35);
  - `Deno.args` and `Deno.cwd()` in eight `package/src` files: PR 24;
  - std imports: `testing/asserts` in `src/core/cache/cache.ts` (PR 18).

## How to resume

1. Work from an up-to-date `main`: the plans are there.
2. To run a plan: `AGENTS.md`, then the plan. To write or review one: `README.md`, then `00-assessment.md` sections 10 and 11, then `_TEMPLATE.md`.
3. PR 00c is merged (#15490). Before 1.12 ships, the quarto-web author publishes the migration page its notice links to (`docs/projects/scripts-deno-to-node.qmd`).
4. PR 00b (#15509) and PR 03 (#15535) are merged. PRs 04–06 and 07a can start; 07b waits for 04–06; PR 25 waits for 04 and 07, PR 26 for 04–07. Their bundle-scan steps need the config save and restore around `prepare-dist` (`OPEN-DECISIONS.md`, row "PRs 05, 06 and 07, `quarto run --dev` after `prepare-dist`"), and every `update-lock.sh` step uses `QUARTO_UPDATE_DENO_LOCK=1` with `configure` instead.
5. The harness leak repair has a plan (`HL-test-harness-leak-repair.md`); PRs 15, 16, 23 and 31 wait for it.
5b. PR 39 is merged (#15518); the `quarto-latexmk` lines in plans 06, 19 and 24 are `OPEN-DECISIONS.md` rows for their step 0.
6. What else can start, and in what order, is the "Startable now" list at the top of README "The sequence".
7. A plan is prepared before it runs (`PREPARE-A-PLAN.md`: preflight, rows folded, citations and code blocks checked, a "Ready to launch" section written); the coordinator's step 0 reads that section.
8. For the per-worktree session ritual (window model, trust, fresh conversation, concurrency ceiling), check `local/multi-worktree-workflow.md` if it exists — it is a maintainer-local, untracked note.
9. When a migration PR merges, follow the README's [post-merge closeout](README.md#after-a-pr-merges).

## Known loose ends

- Triage A9 (who opens the upstream issue with PumasAI, whether the process/network interfaces freeze first): PR 08 "Decisions needed" and README row J. A10 (owners for the packaging readiness gate, the HTTP publishing contract, distribution compliance, the offline promise): the README "Decisions and conventions" bullet to fill in. A11 (performance baseline and thresholds): PR 34 "Decisions needed" 4.
- The `--reverse` backport demonstration for `v1.10` and `v1.11` is pending the first real maintenance fix to a migrated call site (PR 10 "Follow-up after merge"; repeated by PR 37 Task 6 Step 2 after the flip).
- Spike V may end inconclusive (`SPIKES.md` rule 4): PR 31 then keeps both harness variants and PR 32 cannot make the Node matrix required until the spike is re-run (README rows `27x–30x` and `SV-rerun`).
- Reasoned about, not run: Windows behaviour, interactive Cliffy prompts, Posit Connect publishing without a cookie jar, and the deno_dom WASM performance gate (PR 20).
- Not run on macOS: Ctrl-C on an external preview server (PR 08; checked by hand on Windows and on Linux under WSL) and `unit/process-group.test.ts` (PR 14b; the PR matrix has no macOS leg and the macOS nightly runs `smoke/` only; `OPEN-DECISIONS.md`, PR 28 row).
- Plans not yet rewritten cite line numbers measured at `b86f98d` (2026-10-14); the preflight re-checks them.

## Tracking

The maintainer's private beads tree tracks the PRs, spikes, milestone and additional prerequisites. It is not committed to the repository.
`README.md` holds the shared sequence, dependencies and status; each plan holds its design and checkbox steps. Keep the private tracker and README aligned, including blockers discovered after planning.
Record corrections to an unexecuted plan in `OPEN-DECISIONS.md`. The preparatory session folds the rows into the plan before it runs (`PREPARE-A-PLAN.md`); rows added after preparation are folded at coordinator step 0 (`AGENTS.md`).
