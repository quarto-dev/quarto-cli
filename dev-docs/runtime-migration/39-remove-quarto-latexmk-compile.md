# PR 39: Remove the `quarto-latexmk` (`tinitex`) standalone build

> **For agentic workers:** execute this plan task by task as `AGENTS.md` says; any agent tool will do (superpowers:subagent-driven-development and superpowers:executing-plans are two options, neither is required).
> Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Delete the `deno compile` build of the standalone `tinitex` binary (`quarto-bld compile-quarto-latexmk`, its CI workflow and the standalone entry module), because `tinitex` is being rewritten in Rust as a separate project; the latexmk modules that `quarto render --to pdf` uses stay.
**Phase:** 1, before PR 25.
**Depends on:** PR 02 (README "The sequence").
**Unblocks:** PR 25 (its `src` and `package/src` zero needs `quarto-latexmk.ts`'s `Deno.args` and `compile-quarto-latexmk.ts`'s `Deno.build.target` gone: row 5 of PR 25's runtime residue table), PR 37 (which stops downloading Deno; this PR removes the last `deno compile`).
**Branch:** `rt/39-remove-quarto-latexmk-compile`.
**Suggested executor:** Sonnet.
Deletions from a complete inventory.
**Size:** S (11 files: 4 deleted, 7 edited, one of them the regenerated ratchet baseline).
**Ships on:** whatever runtime `main` is on when it lands (Deno before PR 33, Node after).
Gates: `tests/unit/latexmk/`, `tests/smoke/render/render-pdf.test.ts`, `test-bundle.yml`.

## Ready to launch

Prepared 2026-12-14 on `main` d039496 (Deno v2.9.8 from `configuration`). The checks below ran on 16fed24; the two commits since (#15482, an HTML Tab-order fix, and d039496, the preparation procedure in these docs) touch none of the plan's files, and preflight was rerun on d039496.

- Dependencies merged: PR 02. No open choice gates this plan.
- `OPEN-DECISIONS.md`: no rows left to read. "PR 39, ratchet baseline" is folded into Task 1 Step 4 and retired. "PR 39, order and inventory" stays under "Settled decisions" as the record of the order decision; its inventory line (the release checklist) is in the Context table, Files and Task 1 Step 2. Judged not applicable: the four "Any plan" rows (the plan writes no TypeScript, type-checks no `src/quarto.ts`, adds no ratchet key) and "Phase 1 plans, PRs 33–37 and tooling PR 38, release correction" (the plan names no Quarto version).
- Preflight: 0 blocking, 0 warnings.
- Verified against `main`: every line number in the Context table and Files; `compile-quarto-latexmk.ts:58,107` (`Deno.build.target`) and `quarto-latexmk.ts:128` (`import.meta.main`) cited in "When to land"; `Configuration.importmap` is read only by `compile` and `install`; the `info` and `isWindows` imports of `package/src/util/deno.ts` are used only by the three deleted functions; `bundle()` is imported only by `prepare-dist.ts`; nothing in `src/command/render/latexmk/` imports the two deleted modules; `main` has no required status checks, so removing the workflow touches no branch protection.
- Task 1 tried end to end on a discarded scratch branch: the acceptance `rg` prints nothing; `quarto-bld --help` no longer lists `compile-quarto-latexmk`; the `deno compile` grep prints nothing; the ratchet reports `src` 87 → 86 `Deno.*` calls and 8 → 7 std-import files, `package/src` 207 → 194; `deno check package/src/bld.ts` reports the same four errors with and without the change (`dependencies.ts:100`, `update-html-dependencies.ts:1372-1373`).
- Maintainer steps: Task 2 Step 2 (push), Task 2 Step 3 (open the PR).
- Tests to run, in order: `tests/unit/latexmk/*.test.ts`, `tests/smoke/render/render-pdf.test.ts` (needs TinyTeX).
- Not verified: the tests above (none imports a deleted module); `quarto-bld prepare-dist --set-version 99.9.9` (it deletes `package/dist/config`, so it was not run in a worktree whose dev build was needed afterwards; `test-bundle.yml` covers it on the PR).

## Spec

### Context

Decision 9 (`REVIEW-2026-10-15.md` section 6): `tinitex` is rewritten in Rust as a separate project, which replaces the standalone binary.
The CLI plan therefore stops building `quarto-latexmk` at all; the earlier draft of this PR (option D, a `quarto call latexmk` subcommand, with the `stopEarly` passthrough fix and the `isMainModule` guard question) is withdrawn with it.

How the standalone build works today, and everything that refers to it (`rg -n -i --hidden "tinitex|quarto-latexmk|compile-quarto-latexmk|compileQuartoLatexmk|kExeName|kExeVersion|kExeDescription" --glob '!.git/**' --glob '!.git'`, excluding `news/` history and `dev-docs/runtime-migration/`):

| Path | What it is | Action |
|---|---|---|
| `package/src/common/compile-quarto-latexmk.ts` | `quarto-bld compile-quarto-latexmk`: rewrites `quarto-latexmk-metadata.ts`, runs `deno compile` per `--target`, or `deno install` with `--development` | delete |
| `package/src/bld.ts:15-17,111-113` | import and registration of `compileQuartoLatexmkCommand()` | edit |
| `package/src/util/deno.ts` (`compile`, `install`, `updateDenoPath`) | the `deno compile`/`deno install` drivers, only used by the file above | delete those three functions; delete the file if PR 33 already removed `bundle()` |
| `package/src/common/config.ts:21,109,114` (`importmap`) | only read by `compile`/`install` (`--importmap=`) | delete the field (re-grep `\.importmap\b` in `package/src` first) |
| `src/command/render/latexmk/quarto-latexmk.ts` | the standalone Cliffy entry (`pdf(args)`, `import.meta.main` guard at line 128, `Deno.args` at 130) | delete |
| `src/command/render/latexmk/quarto-latexmk-metadata.ts` | `kExeVersion`, `kExeName = "tinitex"`, `kExeDescription`; imported only by the entry and the compile script | delete |
| `.github/workflows/test-quarto-latexmk.yml` | builds `tinitex` on three OSes and uploads it as an artifact | delete |
| `.github/workflows/test-ff-matrix.yml:69,84`, `.github/workflows/test-smokes-parallel.yml:34` | `paths-ignore` entries naming that workflow | delete the lines |
| `dev-docs/checklist-make-a-new-quarto-release.md:25` | lists "Test quarto-latexmk" among the checks to read on the source commit of a release | delete the item from that list |

No installer, release asset, `src/` code path or documentation page ships or spawns `tinitex` (`prepare-dist.ts` never calls `compile`).
`news/changelog-1.3.md` mentions it as history and is not edited.

Kept, unchanged: `src/command/render/latexmk/{babel-hyphen,latex,latexmk,parse-error,pdf,pkgmgr,texlive,types}.ts`, the modules `quarto render --to pdf` uses.
They become runtime-neutral through the Phase 1 codemods like the rest of `src/` (none of them imports the two deleted files: `rg -n "quarto-latexmk" src/command/render/latexmk` lists only the two files themselves).

### When to land

Merge before PR 25, which assumes these files are gone and does not allow-list them. PR 08 is not a prerequisite (see "PR 39, order and inventory" in [OPEN-DECISIONS.md](OPEN-DECISIONS.md#settled-decisions)).
After PR 39 merges, the coordinator removes the lines below from plans that have not executed yet:

- PR 06: edit each match of `rg -n -F quarto-latexmk dev-docs/runtime-migration/06-deps-cliffy-jsr.md` to drop the deleted paths and the retired check, and update any step title or expected output that counts them; keep everything else.
- PR 11: the `quarto-latexmk.ts` row of its table.
- PR 19: `import.meta.main` at `quarto-latexmk.ts:128` and `Deno.build.target` at `compile-quarto-latexmk.ts:58,107` (its Task 5).
- PR 22: `quarto-latexmk.ts` in the `flags` seam list.
- PR 24: the `compile-quarto-latexmk.ts`/`util/deno.ts` out-of-scope note.
- PR 33: the `test-quarto-latexmk.yml` `setup-deno` note (already removed from PR 33's current text).
- PR 25: nothing (it already assumes this PR landed).

### Scope

In: the inventory table.
Out: the latexmk modules used by `render --to pdf`; the Rust `tinitex` (separate project).

### Interfaces

None added.
Removed: the `quarto-bld compile-quarto-latexmk` command; `compile`, `install`, `updateDenoPath` from `package/src/util/deno.ts`; `Configuration.importmap`.

### Files

- Delete: `package/src/common/compile-quarto-latexmk.ts`, `src/command/render/latexmk/quarto-latexmk.ts`, `src/command/render/latexmk/quarto-latexmk-metadata.ts`, `.github/workflows/test-quarto-latexmk.yml`
- Modify: `package/src/bld.ts:15-17,111-113`, `package/src/util/deno.ts`, `package/src/common/config.ts:21,109,114`, `.github/workflows/test-ff-matrix.yml:69,84`, `.github/workflows/test-smokes-parallel.yml:34`, `dev-docs/checklist-make-a-new-quarto-release.md:25`, `tools/runtime-boundary-baseline.json` (regenerated)
- Test: existing `tests/unit/latexmk/parse-error.test.ts`, `tests/unit/latexmk/fmtutil-handler.test.ts`, `tests/smoke/render/render-pdf.test.ts`

### Acceptance criteria

- `rg -n -i --hidden "tinitex|quarto-latexmk|compileQuartoLatexmk|kExeName" --glob '!.git/**' --glob '!.git' --glob '!news/**' --glob '!dev-docs/runtime-migration/**' .` prints nothing.
- `cd package/src && ./quarto-bld --help` no longer lists `compile-quarto-latexmk`; `./quarto-bld prepare-dist --set-version 99.9.9` succeeds.
- `tests/unit/latexmk/` and `tests/smoke/render/render-pdf.test.ts` pass; `test-bundle.yml` passes.
- `grep -rn "deno compile\|\"compile\"" package/src` prints nothing.

## Plan

### Task 1: Delete the standalone build

**Files:** as listed.

- [x] **Step 1: Confirm the inventory is complete**

Run: `rg -n -i --hidden "tinitex|quarto-latexmk|compile-quarto-latexmk|compileQuartoLatexmk|kExeName|kExeVersion|kExeDescription" --glob '!.git/**' --glob '!.git' --glob '!news/**' --glob '!dev-docs/runtime-migration/**' .` Expected: only the paths in the Context table.
Any other hit is added to this PR (and to its description).

- [x] **Step 2: Delete and edit**

```bash
git rm package/src/common/compile-quarto-latexmk.ts src/command/render/latexmk/quarto-latexmk.ts src/command/render/latexmk/quarto-latexmk-metadata.ts .github/workflows/test-quarto-latexmk.yml
```

- `package/src/bld.ts`: delete the `import { compileQuartoLatexmkCommand } from "./common/compile-quarto-latexmk.ts";` block (lines 15-17) and the `commands.push(compileQuartoLatexmkCommand());` block (lines 111-113).
- `package/src/util/deno.ts`: delete `compile`, `install` and `updateDenoPath`, and the imports only they used (`info` and `isWindows`).
  If `bundle()` is also gone (PR 33 landed first), `git rm package/src/util/deno.ts`.
- `package/src/common/config.ts`: run `rg -n "\.importmap\b" package/src`; when only the definition remains, delete the `importmap: string;` field (line 21), the `const importmap = ...` line (109) and `importmap,` (114).
- `.github/workflows/test-ff-matrix.yml`: delete the two `- ".github/workflows/test-quarto-latexmk.yml"` lines (69, 84).
  `.github/workflows/test-smokes-parallel.yml`: delete line 34 (same text).
- `dev-docs/checklist-make-a-new-quarto-release.md:25`: delete `, Test quarto-latexmk` from the list of checks, so the line ends `Performance Check;`.

- [x] **Step 3: Verify**

Run:
```bash
rg -n -i --hidden "tinitex|quarto-latexmk|compileQuartoLatexmk|kExeName" --glob '!.git/**' --glob '!.git' --glob '!news/**' --glob '!dev-docs/runtime-migration/**' .
cd package/src && ./quarto-bld --help | grep -c compile-quarto-latexmk
cd ../../tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent $(find unit/latexmk/ -name '*.test.ts') smoke/render/render-pdf.test.ts
```
Expected: no output; `0`; all tests pass (the PDF smoke test needs TinyTeX, as today).

- [x] **Step 4: Ratchet baseline**

Run: `package/dist/bin/quarto run --dev tools/check-runtime-boundary.ts --update-baseline`
Expected: `src` 87 → 86 `Deno.*` calls (`Deno.args` in `quarto-latexmk.ts`) and 8 → 7 std-import files (its `flags` import); `package/src` 207 → 194 (8 in `compile-quarto-latexmk.ts`, 5 in `compile`, `install` and `updateDenoPath`); every other count unchanged. If `main` has moved, check the three deltas, not the absolute numbers.

- [x] **Step 5: Commit**

```bash
git add package/src/bld.ts package/src/util/deno.ts package/src/common/config.ts .github/workflows/test-ff-matrix.yml .github/workflows/test-smokes-parallel.yml dev-docs/checklist-make-a-new-quarto-release.md tools/runtime-boundary-baseline.json
git commit -m "build: remove the deno compile build of tinitex (rewritten in Rust separately)"
```

### Task 2: PR description and coordination

- [x] **Step 1:** In the PR description: one paragraph pointing to the Rust `tinitex` project as the replacement for the standalone binary (link to its repository when it exists), the list of deleted paths, and, when this lands before PR 33, the list of plans in "When to land" whose lines about these files the coordinator removes.

- [x] **Step 2 (maintainer): Push** `git push upstream rt/39-remove-quarto-latexmk-compile`.
- [x] **Step 3 (maintainer): Open the PR** with the description from Step 1.

No changelog entry: nothing user-visible was ever shipped.

## Verification

- The three commands of Task 1 step 3.
- PR checks: `Bundle Test` (`test-bundle.yml`) and `Parallel Smokes Tests` (`test-smokes-parallel.yml`, which calls `test-smokes.yml`) green; the `Test quarto-latexmk` check no longer appears (it is not a required check: `main` has none).

## Review checklist

- [x] Only the inventory's files changed; the eight latexmk modules used by `render --to pdf` are untouched.
- [x] No reference to `tinitex`, `quarto-latexmk` or `compile-quarto-latexmk` outside history.
- [x] `package/src/util/deno.ts` keeps `bundle()` only if PR 33 has not landed.

## Risks and rollback

- **Someone used the workflow artifact `tinitex-<os>`** (it was never released).
  The Rust project replaces it; until it ships, `git revert` restores the workflow, which builds with the Deno still downloaded before PR 37.
- **Rollback:** revert the commit.

## Decisions needed

1. Not changed because decision 9 withdrew it: the review's findings on the previous draft (option D's `src/quarto.ts:129` passthrough for `latexmk`, and the `isMainModule` guard firing inside the bundle) concern a subcommand this PR no longer adds.

## Execution log

### Task 1: Delete the standalone build

- Step 1: the inventory `rg` printed only paths listed in the Context table; no additional hits were found.
- Step 2: deleted the four standalone build files. Before editing `config.ts`, `rg -n "\.importmap\b" package/src` printed only:
  ```text
  package/src/util/deno.ts:63:    "--importmap=" + configuration.importmap,
  package/src/util/deno.ts:93:    "--importmap=" + configuration.importmap,
  ```
  Both uses were in the deleted `compile` and `install` functions. Retained `package/src/util/deno.ts` because `bundle()` remains.
- Step 3: the acceptance `rg` printed no output. `cd package/src && ./quarto-bld.cmd --help | grep -c compile-quarto-latexmk` printed:
  ```text
  0
  ```
  From `tests/`, with `QUARTO_TESTS_NO_CONFIG` set to `true`, `./run-tests.ps1 --agent unit/latexmk/babel-hyphen.test.ts unit/latexmk/fmtutil-handler.test.ts unit/latexmk/parse-error.test.ts smoke/render/render-pdf.test.ts` printed:
  ```text
  ok | 30 passed | 0 failed (11m42s)
  ```
- Step 4: `package/dist/bin/quarto.cmd run --dev tools/check-runtime-boundary.ts --update-baseline` printed:
  ```text
  Runtime boundary check (baseline: tools/runtime-boundary-baseline.json)
  scope         Deno.* calls            std-import files
  src           86 (baseline 87)        7 (baseline 8)
  src-js        7 (baseline 7)          0 (baseline 0)
  resources     12 (baseline 12)        1 (baseline 1)
  package/src   194 (baseline 207)      0 (baseline 0)
  tests         776 (baseline 776)      173 (baseline 173)
  Baseline written to tools/runtime-boundary-baseline.json
  ```
  Only the three expected counters changed.
- Additional acceptance check: `grep -rn "deno compile\|\"compile\"" package/src` printed no output.
- Not run: `quarto-bld prepare-dist --set-version 99.9.9`, as directed for this dev-build worktree; `test-bundle.yml` covers it on the PR.
- Outstanding: Task 2 Step 1 (PR description in the handoff); Task 2 Steps 2-3 (maintainer push and PR creation); PR workflow verification.
- Deviations: Windows `.cmd` launchers and the PowerShell test runner were used as directed; no code or inventory deviations.

### Task 2: PR description and coordination

- Step 1: drafted the PR description for the handoff. It links to the public Rust replacement at https://github.com/posit-dev/tinytex-rs, lists the four deleted paths, and includes the follow-up cleanup for PRs 06, 11, 19, 22, 24, 33 and 25 because PR 33 has not landed (`bundle()` remains in `package/src/util/deno.ts`).
- The description also records the completed local verification and leaves the PR checks pending. It names `test-smokes.yml`, which the PR does not trigger directly: when opening the PR, name `Bundle Test` and `Parallel Smokes Tests` instead, as in Verification. `quarto-bld prepare-dist --set-version 99.9.9` was not run in this dev-build worktree; `test-bundle.yml` covers it on the PR.
- Outstanding: Task 2 Steps 2-3 (maintainer push and PR creation); PR workflow verification.
- Deviations: none.

### Merge

- Merged as #15518 (`21a5afc7b`, 2026-12-15) at head `90de5f252`; all 51 PR checks green (`Bundle Test`, `Parallel Smokes Tests`). Squash merge by the maintainer.
