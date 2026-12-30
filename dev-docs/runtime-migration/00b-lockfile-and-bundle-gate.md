# PR 00b: Freeze the `quarto run` stdlib lock, check the bundle and the test imports, and gate the release bundle on three OSes

> **For agentic workers:** execute this plan task by task as `AGENTS.md` says; any agent tool will do (superpowers:subagent-driven-development and superpowers:executing-plans are two options, neither is required).
> Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build on #15259 by using a frozen `deno_std.lock` for the `quarto run` stdlib download. Add `tools/check-test-imports.ts` to check that every remote module reached by the test runner is also reachable from a lockfile entrypoint. On Linux, macOS and Windows, use `Bundle Test` to build the release bundle from an empty Deno cache, check for external `npm:`, `jsr:`, `http:` and `https:` imports, and run `quarto check` and five renders from an empty `DENO_DIR`.
**Phase:** 0, before PR 03.
**Depends on:** 02 and 00a (both merged), and #15259 (merged 2026-11-03), which landed the lockfile half of this plan.
**Unblocks:** 03, 04, 05, 06, 07a (each changes `src/import_map.json` and updates `deno.lock` in the same PR; the gate is their release check), 20, 33.
**Branch:** `rt/00b-lockfile-and-bundle-gate`.
**Suggested executor:** Opus. Shell, batch and workflow edits across three platforms, and judgement calls when a frozen run, the bundle scan or the first three-OS run reports something this plan could not measure in advance (each case is spelled out).
**Size:** M (18 files, 19 if `deno_std.lock` is rewritten; the list is under "Files").
**Ships on:** Deno; the existing test suite must stay green.

## Already on main (do not redo)

#15259 landed the lockfile half of the original plan, in its own form.
Check it at step 0 and leave it alone:

```bash
git ls-files deno.lock package/scripts/vendoring
git grep -n 'QUARTO_UPDATE_DENO_LOCK' -- package/scripts/vendoring package/src/quarto-bld package/src/quarto-bld.cmd
git grep -n -e '--frozen' -- package/scripts/common/quarto package/scripts/windows/quarto.cmd package/src/util/deno.ts
git grep -n '"lock": false' -- deno.jsonc package/src/common/deno-meta.json
git grep -n 'lockPath' -- tools/deno-esbuild-bundle.ts
git grep -n -e 'update-lock.sh' -e 'QUARTO_DENO_LOCK_MODE' -e 'QUARTO_DENO_LOCK_OPTIONS' -- . ':!dev-docs/runtime-migration'
```

Expected (measured on `main` at `9230683`): the first command lists `deno.lock`, `vendor.cmd` and `vendor.sh`; the next four each print hits; the last prints nothing.

What is on `main`:

- `deno.lock` (format version 5) is committed at the repository root; `tests/deno.lock` and `src/deno.lock` are git-ignored.
- `vendor.sh` and `vendor.cmd` run one `deno install --allow-import --no-config --frozen --lock=<root>/deno.lock` over six entrypoints (`src/quarto.ts`, `src/vendor_deps.ts`, `tests/test-deps.ts`, `package/scripts/deno_std/deno_std.ts`, `package/src/bld.ts`, `tools/deno-esbuild-bundle.ts`), and a failure stops `configure`.
- The dev mode of both launchers (`package/scripts/common/quarto`, `package/scripts/windows/quarto.cmd`), `quarto-bld`, `quarto-bld.cmd` and `bundle()` in `package/src/util/deno.ts` pass `--lock=<root>/deno.lock --frozen`. The release mode of both launchers and the Rust launcher keep `--no-lock`.
- `deno.jsonc` and `package/src/common/deno-meta.json` say `"lock": false`; `tools/deno-esbuild-bundle.ts` passes `lockPath` to `denoPlugins`.
- `deno.lock` is in the dev cache key of the `quarto-dev` action.
- `dev-docs/add-typescript-dependency.md` has "The Deno lockfile" section; `dev-docs/ci-deno-caching.md` lists six keyed files, `deno.lock` included.

The update switch is the environment variable `QUARTO_UPDATE_DENO_LOCK=1`, read by the vendor scripts and by `quarto-bld`:

```bash
QUARTO_UPDATE_DENO_LOCK=1 ./configure.sh
```

On Windows (`cmd`): `set "QUARTO_UPDATE_DENO_LOCK=1" && configure.cmd`, then `set "QUARTO_UPDATE_DENO_LOCK="`.
The update only adds entries; deleting `deno.lock` first re-resolves every range.

These names from the original plan never existed and must not be created: `package/scripts/vendoring/update-lock.sh`, `QUARTO_DENO_LOCK_MODE`, `QUARTO_DENO_LOCK_OPTIONS`.
The dev launcher has no escape hatch: it is always frozen.

## Spec

### Context

`REVIEW-2026-10-15.md` S9, cross-cutting findings 1–3 of the Phase 0 review, and its decision 3 (a committed lockfile, `--frozen` in configure and CI, and a bundle gate with a cold `DENO_DIR`, `--cached-only`, an external-specifier scan and real renders on three OSes, before PR 03).
The lockfile and `--frozen` are done (above). What `main` still lacks, each verified at `9230683`:

- `src/resources/deno_std/deno_std.lock` is a separate lockfile: it pins the `@std` 0.224 modules that `quarto run` gives users' scripts, cached into `src/resources/deno_std/cache` by `package/scripts/deno_std/download.sh` and shipped in `share/deno_std/` (PR 35 replaces it). `download.sh` and `download.bat` run `deno cache --lock` without `--frozen`, so a stale lock is rewritten silently. `lock.sh` passes `--lock-write`, a flag Deno 2 removed. `configure.cmd` does not check the exit code of `download.bat` (`configure.sh` runs under `set -e`). The file still says `"version": "3"`; Task 1 measures how Deno 2.9 treats that under `--frozen`.
- The tests run with `--no-lock` and without `--cached-only` (`QUARTO_DENO_OPTIONS` in `tests/run-tests.sh` and `tests/run-tests.ps1`). A lockfile constrains only the module graph of its entrypoints: a test that imports a remote module outside that graph fetches it at test time, at whatever version the specifier or an import-map redirect resolves to. Four tests do so today: `tests/smoke/inspect/{inspect-code-cells,inspect-extensions,inspect-include,inspect-recursive-include}.test.ts` import `https://deno.land/std@0.93.0/assert/assert_object_match.ts`, which `src/import_map.json` redirects to `std@0.217.0`; `deno.lock` has no entry for that module (R20). Nothing checks the rest of the tests' graph.
- The `quarto-dev` action restores the dev cache with `restore-keys`, and `QUARTO_SKIP_DENO_CACHE_WIPE=1` keeps it, so after an import-map change CI restores a superset cache that still holds the old modules: a missing download is hidden.
- `.github/workflows/test-bundle.yml` builds the bundle on `ubuntu-latest` with that warm cache and runs `quarto check` only. Nothing scans `quarto.js` for an import Deno would have to fetch at run time.
- `tools/deno-esbuild-bundle.ts` still imports `assert` from `https://deno.land/std@0.196.0/testing/asserts.ts` (its only use is inside a commented-out block) and keeps a commented `deno.land/x/esbuild` import.
- `dev-docs/add-typescript-dependency.md` still opens with a "FIXME THIS ALL NEEDS UPDATING" paragraph above stale instructions.

How `.github/workflows/test-smokes-built.yml` relates: it runs the smoke suite, Playwright and the feature-format matrix against a built distribution after the fact (on completion of `Build Installers` on `main`, or by manual dispatch). It complements this gate and does not replace it: it does not run on pull requests, it builds with the restored dev cache, it does not scan the bundle, and it does not force an empty `DENO_DIR`. This PR does not touch it.

Deno facts this plan relies on: `--lock=<file>` and `--frozen[=<bool>]` are accepted by `run`, `install`, `cache` and `info`; `--frozen` fails with `The lockfile is out of date` instead of writing; a `--lock` flag takes precedence over the config's `"lock"` key.
`deno check` and `deno info` of this repository's graphs need `--allow-import`, because the graphs reach `cdn.skypack.dev` and `dev.jspm.io`.
Deno 2.9 rejects any other permission flag on a non-global `deno install` (denoland/deno#36489); this plan adds no `deno install` line.

### Scope

In:
- `download.sh` and `download.bat` frozen by default, with `--update-lock` as the first argument to update; `lock.sh` calls `download.sh --update-lock`; `configure.cmd` stops when `download.bat` fails; `deno_std.lock` rewritten only if Task 1 measures that Deno requires it.
- `tools/check-bundle-externals.ts` (finds `import`, `export ... from` and `import()` of `npm:`, `jsr:`, `http:`, `https:` in a bundle) and its unit test.
- `tools/deno-esbuild-bundle.ts` without its `deno.land` lines.
- `tools/check-test-imports.ts` and its unit test: every remote module in the module graph of the test files is in the module graph of the six lockfile entrypoints. Two generated aggregate modules keep each `deno info` call to one argument, so there is no 360-file command line on Windows.
- The four `tests/smoke/inspect/*.test.ts` import `assertObjectMatch` from `tests/asserts.ts`; `tools/runtime-boundary-baseline.json` is lowered with `--update-baseline`.
- `quarto-dev` action: input `deno-cache` (default `"true"`); `"false"` skips both cache steps.
- `test-bundle.yml`: matrix `ubuntu-latest`, `macos-latest`, `windows-latest`; cold dev cache for the build; both checks; the bundle run with an empty `DENO_DIR` through `quarto check` and five renders; logs kept as an artifact.
- `dev-docs/add-typescript-dependency.md` (first section) and `dev-docs/ci-deno-caching.md` (one new section).

Out:
- Everything under "Already on main".
- Locking the test runs themselves: the test runners keep `--no-lock` (Decisions, 1).
- The release launchers keep `--no-lock`: no lockfile ships, and the gate proves the bundle needs none.
- Replacing `deno_std.lock` or the `quarto run` cache (PR 35).
- The renders as a performance gate (PR 05 records the `parseHtml` baseline; PR 20 gates on it).
- `.github/workflows/test-smokes-built.yml`.
- The remaining `deno.land` and CDN entries of `src/import_map.json` and `src/vendor_deps.ts` (PRs 03–07).
- Changelog: no user-visible change (build scripts, CI and developer tooling only).
- The PR's row in README "The sequence": the PR branch does not edit `README.md` or `HANDOFF.md` (`AGENTS.md`); the post-merge closeout updates the row.

### Interfaces

`tools/check-bundle-externals.ts`:

```ts
/** One external module specifier found in a bundle. */
export interface ExternalSpecifier { specifier: string; line: number; }

/** Specifiers in `code` that Deno would have to fetch at runtime: the target of `import ... from`,
 * `export ... from`, a side-effect `import "..."` or a dynamic `import("...")`, when it starts with
 * `npm:`, `jsr:`, `http:` or `https:`. `node:` built-ins, relative and `file:` specifiers are not reported.
 * Lines are 1-based. */
export function findExternalSpecifiers(code: string): ExternalSpecifier[];

/** Non-runtime scan matches to ignore, with a reason for each. */
export const kAllowedExternalSpecifiers: ReadonlyMap<string, string>;
```

CLI: `quarto run --dev tools/check-bundle-externals.ts <bundle.js>` prints `::error::<bundle.js>:<line>: external module specifier <specifier>` per finding not in the allow-list and exits 1; prints `OK: no external module specifiers in <bundle.js>` and exits 0 otherwise; exits 2 without an argument.

`tools/check-test-imports.ts`:

```ts
/** The six entrypoints `deno.lock` covers, relative to the repository root (the same list as `vendor.sh`). */
export const kLockEntrypoints: readonly string[];

/** The test files whose graph is checked: `tests/**\/*.ts`, repo-relative, sorted, minus the files that never
 * run with the test runner's import map: `tests/docs/**` (run by Quarto with the `quarto run` import map),
 * `tests/integration/playwright/**` (run by Node) and `tests/run-parallel-tests.ts` (run by `quarto run`
 * from `tests/run-parallel-tests.sh`; it imports `stdlib/*`, which only `run_import_map.json` defines). */
export function testEntrypoints(root: string): string[];

/** A remote module the tests reach that the lockfile entrypoints do not. */
export interface UnlockedImport { specifier: string; importers: string[]; }

/** Modules of `testGraph` whose specifier starts with `npm:`, `jsr:`, `http:` or `https:` and that `lockedGraph`
 * does not contain (after following `redirects`), each with the modules of `testGraph` that import it
 * (sorted; a module under `rootUrl` is shown repo-relative). Both graphs are parsed `deno info --json` output;
 * `rootUrl` is the `file:` URL of the repository root. */
export function unlockedImports(testGraph: DenoInfoJSON, lockedGraph: DenoInfoJSON, rootUrl: string): UnlockedImport[];
```

CLI: `quarto run --dev tools/check-test-imports.ts [--root <dir>]`, from the repository root.
It writes two aggregate modules into a temporary directory (one `import "file://...";` line per test file, and one per lockfile entrypoint), runs `deno info --json --no-config --no-lock --allow-import` with the dev import map on each, prints one block per unlocked module (`::error::<specifier> is imported by tests but not pinned by deno.lock`, then `  imported by <file>` lines) and exits 1; otherwise prints `OK: every remote module the tests reach is in the locked graph (<n> remote modules, <m> test files)` and exits 0.
`--no-lock` is deliberate: the check compares graphs, so it never fails with a lockfile message that names no importer. It does not detect a stale `deno.lock`; frozen `configure` does that.

`package/scripts/deno_std/download.sh [--update-lock]` and `download.bat [--update-lock]`: fill `src/resources/deno_std/cache` with `--frozen`; with `--update-lock` as the first argument, with `--frozen=false`.

`quarto-dev` action input `deno-cache` (default `"true"`): `"false"` skips both cache steps (YAML in Task 4 Step 1).

### Files

- Modify: `package/scripts/deno_std/download.sh`, `download.bat` (last line), `lock.sh` (its one command), `configure.cmd` (exit check after `download.bat`)
- Modify, only if Task 1 Step 3 says so: `src/resources/deno_std/deno_std.lock`
- Create: `tools/check-bundle-externals.ts`
- Test: `tests/unit/tools/check-bundle-externals.test.ts`
- Modify: `tools/deno-esbuild-bundle.ts` (the imports at the top)
- Create: `tools/check-test-imports.ts`
- Test: `tests/unit/tools/check-test-imports.test.ts`
- Modify: `tests/smoke/inspect/inspect-code-cells.test.ts`, `inspect-extensions.test.ts`, `inspect-include.test.ts`, `inspect-recursive-include.test.ts` (the `assertObjectMatch` import line), `tools/runtime-boundary-baseline.json` (`tests.stdImportFiles`)
- Modify: `.github/workflows/actions/quarto-dev/action.yml` (inputs and the two cache steps), `.github/workflows/test-bundle.yml` (whole file)
- Modify: `dev-docs/ci-deno-caching.md` (new last section), `dev-docs/add-typescript-dependency.md` (first section)

### Acceptance criteria

The commands and their expected output are under "Verification".

- The stdlib download is frozen on the three OSes and `git grep -n -e '--lock-write' -- package/scripts` prints nothing.
- The two new unit test files pass (6 tests); the bundle scan and the test-import check print `OK` on the tree, and the test-import check names the module and the importing file when a test gains a remote import outside the locked graph.
- `git grep -n 'deno\.land' -- tools/deno-esbuild-bundle.ts 'tests/smoke/inspect/*.ts'` prints nothing.
- The ratchet prints `OK`; the only count that moved is `tests.stdImportFiles`, down by 3 (176 → 173 on `main` at `9230683`).
- `Bundle Test` is green on `ubuntu-latest`, `macos-latest` and `windows-latest` on the PR's head commit.
- `git diff --stat main...HEAD -- deno.lock` is empty, unless a step named in the execution log recorded why it changed.

## Plan

Commands are written for a POSIX shell from the repository root, after `./configure.sh` (Windows: `configure.cmd`).
On Windows, run them in Git Bash and use `package/dist/bin/quarto.cmd`, `package/dist/bin/tools/x86_64/deno.exe` and, from `tests/`, `pwsh -File run-tests.ps1 --agent ...` with `QUARTO_TESTS_NO_CONFIG=true` in the environment, for the POSIX forms below; a step gives the Windows form itself where it differs more than that.
The Deno binary is `package/dist/bin/tools/x86_64/deno` (Apple Silicon: `tools/aarch64/deno`).
Stage by path; never `git add -A`.
Format only the files a task creates (`<deno> fmt <files>`; if it reports no target files because `deno.jsonc` limits `fmt` to `src/`, add `--no-config`); do not reformat the files a task edits by one line.
Keep any output a later step reads out of `/tmp` and out of `package/pkg-working/`, which every `prepare-dist` deletes (`package/src/common/prepare-dist.ts`): copy it into the execution log.
`package/pkg-working/` is fine for output read only in the step that produced it.
A step marked "measured" states an outcome this plan could not verify in advance; copy the real output into the execution log and follow the branch the step gives.

### Task 1: The `quarto run` stdlib lockfile

**Files:**
- Modify: `package/scripts/deno_std/download.sh`, `package/scripts/deno_std/download.bat`, `package/scripts/deno_std/lock.sh`, `configure.cmd`
- Modify, only if Step 3 says so: `src/resources/deno_std/deno_std.lock`

- [x] **Step 1: Frozen by default, `--update-lock` to update**

In `package/scripts/deno_std/download.sh` replace the last line (the `"$QUARTO_DENO" cache ...` command) with:
```bash
# deno_std.lock is frozen: a stale lockfile fails the download instead of being
# rewritten. package/scripts/deno_std/lock.sh updates it.
FROZEN_FLAG="--frozen"
if [ "$1" == "--update-lock" ]; then
  FROZEN_FLAG="--frozen=false"
  shift
fi
"$QUARTO_DENO" cache --allow-import --no-config --unstable-ffi --lock "$QUARTO_SRC_PATH/resources/deno_std/deno_std.lock" $FROZEN_FLAG "$@" "$QUARTO_PACKAGE_PATH/scripts/deno_std/deno_std.ts"
```
In `package/scripts/deno_std/lock.sh` replace `package/scripts/deno_std/download.sh --lock-write` with:
```bash
package/scripts/deno_std/download.sh --update-lock
```
In `package/scripts/deno_std/download.bat` replace the last line (the `%QUARTO_DENO% cache ...` command) with:
```bat
REM deno_std.lock is frozen: a stale lockfile fails the download instead of being
REM rewritten. Pass --update-lock as the first argument to update it.
SET "FROZEN_FLAG=--frozen"
IF "%~1"=="--update-lock" SET "FROZEN_FLAG=--frozen=false"
%QUARTO_DENO% cache --allow-import --no-config --unstable-ffi --lock %~dp0\..\..\..\src\resources\deno_std\deno_std.lock %FROZEN_FLAG% %~dp0\deno_std.ts
```
The `.bat` line gains `--no-config`, which the `.sh` line already has.
In `configure.cmd`, after the line `CALL !QUARTO_PACKAGE_PATH!\scripts\deno_std\download.bat`, add the same check the vendoring call above it has:
```bat
IF ERRORLEVEL 1 EXIT /B 1
```

- [x] **Step 2: Run the frozen download (measured)**

Run (Linux, macOS):
```bash
rm -rf src/resources/deno_std/cache
package/scripts/deno_std/download.sh; echo "exit=$?"
git status --short src/resources/deno_std/
```
Run (Windows, PowerShell; `download.bat` needs `QUARTO_DENO` when it is not called from `configure.cmd`):
```powershell
Remove-Item -Recurse -Force src\resources\deno_std\cache -ErrorAction SilentlyContinue
$env:QUARTO_DENO = (Resolve-Path package\dist\bin\tools\x86_64\deno.exe).Path
cmd /c package\scripts\deno_std\download.bat; "exit=$LASTEXITCODE"
git status --short src/resources/deno_std/
```
On the first run, expect the cache to be rebuilt, `exit=0`, and no output from `git status` (the cache directory is git-ignored). If those checks pass, skip Step 3.
Measured on Windows on 2026-12-10 (Deno 2.9.8, `main` at `9230683`): `deno cache --frozen` with a copy of the version-3 `deno_std.lock` and an empty `DENO_DIR` exits 0 and leaves the lockfile byte-identical; the same run with one specifier removed from the copy fails with `The lockfile is out of date`.
Linux and macOS run the same Deno version but were not measured.
If the run fails with `The lockfile is out of date`, do Step 3.
Any other failure: stop and report it.

- [x] **Step 3: Only if Step 2 reported the lockfile out of date: rewrite its format**

Run `package/scripts/deno_std/lock.sh` (Windows: `cmd /c package\scripts\deno_std\download.bat --update-lock`, with `QUARTO_DENO` set as in Step 2), then `git diff src/resources/deno_std/deno_std.lock`.
Expected: only the lockfile format changes. Compare the resolved versions of every `jsr:@std/...` package before and after the rewrite. If none changed, repeat the commands in Step 2. This time, expect `exit=0` and `git status` to list only `deno_std.lock`.
If a resolved version moved, stop and report it: that is a dependency update of the `quarto run` stdlib, not part of this PR.

- [x] **Step 4: Commit**

```bash
git add package/scripts/deno_std/download.sh package/scripts/deno_std/download.bat package/scripts/deno_std/lock.sh configure.cmd dev-docs/runtime-migration/00b-lockfile-and-bundle-gate.md
git commit -m "Download the quarto run stdlib with a frozen deno_std.lock; fix lock.sh for Deno 2"
```
If Step 3 ran, also `git add src/resources/deno_std/deno_std.lock` before the commit and say in the message that the lockfile format was rewritten with no version change.

### Task 2: The external-specifier scan and the bundler script

**Files:**
- Create: `tools/check-bundle-externals.ts`
- Test: `tests/unit/tools/check-bundle-externals.test.ts`
- Modify: `tools/deno-esbuild-bundle.ts`

- [x] **Step 1: Write the failing test**

Create `tests/unit/tools/check-bundle-externals.test.ts`:

```ts
/*
 * check-bundle-externals.test.ts
 *
 * The release bundle runs with --cached-only from the user's DENO_DIR, so it
 * must not import any npm:, jsr: or http(s): module at runtime.
 *
 * Copyright (C) 2026 Posit Software, PBC
 */

import { unitTest } from "../../test.ts";
import { assertEquals } from "../../asserts.ts";
import { findExternalSpecifiers } from "../../../tools/check-bundle-externals.ts";

// deno-lint-ignore require-await
unitTest("check-bundle-externals - finds static, re-export, side-effect and dynamic imports", async () => {
  const code = [
    `import x from "npm:foo@1.0.0";`,
    `export * from 'jsr:@luca/esbuild-deno-loader@0.11.1';`,
    `import "https://deno.land/x/a/mod.ts";`,
    `const m = await import("jsr:@b-fuze/deno-dom@0.1.56/native");`,
    `const n = await import ( 'http://example.com/m.js' );`,
  ].join("\n");
  assertEquals(findExternalSpecifiers(code), [
    { specifier: "npm:foo@1.0.0", line: 1 },
    { specifier: "jsr:@luca/esbuild-deno-loader@0.11.1", line: 2 },
    { specifier: "https://deno.land/x/a/mod.ts", line: 3 },
    { specifier: "jsr:@b-fuze/deno-dom@0.1.56/native", line: 4 },
    { specifier: "http://example.com/m.js", line: 5 },
  ]);
});

// deno-lint-ignore require-await
unitTest("check-bundle-externals - ignores node:, relative, file: and plain strings", async () => {
  const code = [
    `import fs from "node:fs";`,
    `import { a } from "./a.js";`,
    `import b from "file:///tmp/b.js";`,
    `const url = "https://quarto.org/docs/";`,
    `fetch("https://cdn.jsdelivr.net/npm/x");`,
  ].join("\n");
  assertEquals(findExternalSpecifiers(code), []);
});

// deno-lint-ignore require-await
unitTest("check-bundle-externals - several on one line", async () => {
  assertEquals(
    findExternalSpecifiers(`import a from "npm:a@1";import b from "npm:b@2";`),
    [{ specifier: "npm:a@1", line: 1 }, { specifier: "npm:b@2", line: 1 }],
  );
});
```

- [x] **Step 2: Run it and see it fail**

Run: `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent unit/tools/check-bundle-externals.test.ts`
Expected: FAIL at type-check time, `Module not found ".../tools/check-bundle-externals.ts"`.

- [x] **Step 3: Implement**

Create `tools/check-bundle-externals.ts`:

```ts
/*
 * check-bundle-externals.ts
 *
 * Release-bundle self-containment check: the bundle runs with --cached-only
 * from the user's DENO_DIR, so any npm:, jsr: or http(s): import left in it
 * fails at runtime (often only when a lazily loaded chunk is reached).
 *
 * Usage: quarto run --dev tools/check-bundle-externals.ts package/pkg-working/bin/quarto.js
 *
 * Copyright (C) 2026 Posit Software, PBC
 */

import { readTextFileSync } from "../src/deno_ral/fs.ts";
import { args, exit } from "../src/deno_ral/process.ts";

export interface ExternalSpecifier {
  specifier: string;
  line: number;
}

/** Specifiers allowed to stay external, each with the reason. */
export const kAllowedExternalSpecifiers: ReadonlyMap<string, string> = new Map(
  [],
);

const kImportRe =
  /(?:\bfrom|\bimport)\s*\(?\s*["'`]((?:npm|jsr|https?):[^"'`]+)["'`]/g;

export function findExternalSpecifiers(code: string): ExternalSpecifier[] {
  const found: ExternalSpecifier[] = [];
  const lines = code.split("\n");
  for (let i = 0; i < lines.length; i++) {
    for (const match of lines[i].matchAll(kImportRe)) {
      found.push({ specifier: match[1], line: i + 1 });
    }
  }
  return found;
}

if (import.meta.main) {
  const bundle = args()[0];
  if (!bundle) {
    console.error(
      "usage: quarto run --dev tools/check-bundle-externals.ts <bundle.js>",
    );
    exit(2);
  }
  const findings = findExternalSpecifiers(readTextFileSync(bundle))
    .filter((f) => !kAllowedExternalSpecifiers.has(f.specifier));
  for (const f of findings) {
    console.log(
      `::error::${bundle}:${f.line}: external module specifier ${f.specifier}`,
    );
  }
  if (findings.length > 0) {
    exit(1);
  }
  console.log(`OK: no external module specifiers in ${bundle}`);
}
```

`tools/` is not a ratchet scope, so the layer imports are a choice, not a requirement: they keep the file out of the later `tools/` clean-up.

- [x] **Step 4: Run the tests and format the two new files**

Run: `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent unit/tools/check-bundle-externals.test.ts`
Expected: `ok | 3 passed | 0 failed`.
Run: `package/dist/bin/tools/x86_64/deno fmt tools/check-bundle-externals.ts tests/unit/tools/check-bundle-externals.test.ts`, then the test again.

- [x] **Step 5: Drop the `deno.land` lines of the bundler script and rebuild the bundle (measured)**

In `tools/deno-esbuild-bundle.ts` delete these four lines:
```ts
// Import the Wasm build on platforms where running subprocesses is not
// permitted, such as Deno Deploy, or when running without `--allow-run`.
// import * as esbuild from "https://deno.land/x/esbuild@0.20.2/wasm.js";
```
```ts
import { assert } from "https://deno.land/std@0.196.0/testing/asserts.ts";
```
Leave the rest of the file as it is, including `lockPath` and the commented-out plugin block (the only place that names `assert`).
Do not regenerate `deno.lock`: the lock update never removes entries, and an entry nothing reaches any more is harmless.

Run (Linux, macOS):
```bash
(cd package/src && ./quarto-bld prepare-dist --set-version $(cat ../../version.txt)); echo "exit=$?"
git status --short deno.lock
```
Run (Windows, PowerShell):
```powershell
Push-Location package\src; .\quarto-bld.cmd prepare-dist --set-version (Get-Content ..\..\version.txt); "exit=$LASTEXITCODE"; Pop-Location
git status --short deno.lock
```
Expected: `exit=0`, `package/pkg-working/bin/quarto.js` exists, and `deno.lock` is unchanged (the bundle step runs frozen).
Not verified when this plan was written: that the frozen bundle step accepts a lockfile with entries the bundler script no longer reaches. If it fails with `The lockfile is out of date`, update the lock (`QUARTO_UPDATE_DENO_LOCK=1` with `configure`, see "Already on main"), check with `git diff deno.lock` what changed, stage `deno.lock` in Step 7 and record the diff summary in the execution log.

- [x] **Step 6: Scan the bundle (measured)**

Run: `package/dist/bin/quarto run --dev tools/check-bundle-externals.ts package/pkg-working/bin/quarto.js; echo "exit=$?"`
Expected: `OK: no external module specifiers in package/pkg-working/bin/quarto.js` and `exit=0`.
If a finding is reported, read its context (`sed -n '<line>p' package/pkg-working/bin/quarto.js | cut -c1-300`):
- an import Deno would execute is a real bundling bug: stop and report it (it ships broken today);
- an `import` inside a string that Quarto writes into an HTML page for the browser, which Deno never executes, goes into `kAllowedExternalSpecifiers` with its source file as the reason, in this commit.

- [x] **Step 7: Commit**

```bash
git add tools/check-bundle-externals.ts tests/unit/tools/check-bundle-externals.test.ts tools/deno-esbuild-bundle.ts dev-docs/runtime-migration/00b-lockfile-and-bundle-gate.md
git commit -m "Add a check for external module specifiers in the release bundle

Drops the unused deno.land imports from the bundler script."
```

### Task 3: The test-import check

**Files:**
- Create: `tools/check-test-imports.ts`
- Test: `tests/unit/tools/check-test-imports.test.ts`
- Modify: `tests/smoke/inspect/inspect-code-cells.test.ts`, `inspect-extensions.test.ts`, `inspect-include.test.ts`, `inspect-recursive-include.test.ts`, `tools/runtime-boundary-baseline.json`

The tests keep `--no-lock` (Decision 1). This task checks that every remote module they reach is also reachable from one of the six lockfile entrypoints. It also replaces the import shared by the four inspect tests that currently falls outside that graph.

- [x] **Step 1: Write the failing test**

Create `tests/unit/tools/check-test-imports.test.ts`:

```ts
/*
 * check-test-imports.test.ts
 *
 * Tests run with --no-lock, so every remote module they reach must be in the
 * module graph that deno.lock pins (the six lockfile entrypoints).
 *
 * Copyright (C) 2026 Posit Software, PBC
 */

import { unitTest } from "../../test.ts";
import { assertEquals } from "../../asserts.ts";
import { dirname, fromFileUrl, join } from "../../../src/deno_ral/path.ts";
import { testEntrypoints, unlockedImports } from "../../../tools/check-test-imports.ts";
import type { DenoInfoJSON } from "../../../package/src/common/import-report/deno-info.ts";

const repoRoot = join(dirname(fromFileUrl(import.meta.url)), "..", "..", "..");
const rootUrl = "file:///repo";
const mod = (specifier: string, deps: string[] = []) => ({
  specifier,
  local: specifier.replace("file://", ""),
  emit: "",
  map: null,
  mediaType: "TypeScript",
  size: 0,
  dependencies: deps.map((d) => ({ specifier: d, code: { specifier: d, span: { start: 0, end: 0 } } })),
});
const graph = (roots: string[], modules: ReturnType<typeof mod>[], redirects: Record<string, string> = {}): DenoInfoJSON =>
  ({ roots, modules, redirects } as unknown as DenoInfoJSON);

// deno-lint-ignore require-await
unitTest("check-test-imports - reports remote modules outside the locked graph with their importers", async () => {
  const locked = graph(["file:///repo/src/quarto.ts"], [
    mod("file:///repo/src/quarto.ts", ["npm:/zod@3.24.4"]),
    mod("npm:/zod@3.24.4"),
  ]);
  const tests = graph(["file:///tmp/tests-graph.ts"], [
    mod("file:///tmp/tests-graph.ts", ["file:///repo/tests/unit/a.test.ts", "file:///repo/tests/smoke/b.test.ts"]),
    mod("file:///repo/tests/unit/a.test.ts", ["npm:/zod@3.24.4", "https://deno.land/std@0.217.0/assert/assert_object_match.ts"]),
    mod("file:///repo/tests/smoke/b.test.ts", ["https://deno.land/std@0.217.0/assert/assert_object_match.ts"]),
    mod("npm:/zod@3.24.4"),
    mod("https://deno.land/std@0.217.0/assert/assert_object_match.ts", ["https://deno.land/std@0.217.0/assert/assertion_error.ts"]),
    mod("https://deno.land/std@0.217.0/assert/assertion_error.ts"),
  ]);
  assertEquals(unlockedImports(tests, locked, rootUrl), [
    {
      specifier: "https://deno.land/std@0.217.0/assert/assert_object_match.ts",
      importers: ["tests/smoke/b.test.ts", "tests/unit/a.test.ts"],
    },
    {
      specifier: "https://deno.land/std@0.217.0/assert/assertion_error.ts",
      importers: ["https://deno.land/std@0.217.0/assert/assert_object_match.ts"],
    },
  ]);
});

// deno-lint-ignore require-await
unitTest("check-test-imports - follows redirects and ignores local and node: modules", async () => {
  const locked = graph(["file:///repo/src/quarto.ts"], [
    mod("file:///repo/src/quarto.ts", ["https://deno.land/std@0.217.0/path/mod.ts"]),
    mod("https://deno.land/std@0.217.0/path/mod.ts"),
  ], { "https://deno.land/std@0.93.0/path/mod.ts": "https://deno.land/std@0.217.0/path/mod.ts" });
  const tests = graph(["file:///tmp/tests-graph.ts"], [
    mod("file:///tmp/tests-graph.ts", ["file:///repo/tests/unit/a.test.ts"]),
    mod("file:///repo/tests/unit/a.test.ts", ["https://deno.land/std@0.93.0/path/mod.ts", "node:fs", "file:///repo/tests/util.ts"]),
    mod("https://deno.land/std@0.217.0/path/mod.ts"),
    mod("node:fs"),
    mod("file:///repo/tests/util.ts"),
  ], { "https://deno.land/std@0.93.0/path/mod.ts": "https://deno.land/std@0.217.0/path/mod.ts" });
  assertEquals(unlockedImports(tests, locked, rootUrl), []);
});

// deno-lint-ignore require-await
unitTest("check-test-imports - testEntrypoints skips the trees the test runner does not run", async () => {
  const files = testEntrypoints(repoRoot);
  assertEquals(files.some((f) => f.startsWith("tests/docs/")), false);
  assertEquals(files.some((f) => f.startsWith("tests/integration/playwright/")), false);
  assertEquals(files.includes("tests/run-parallel-tests.ts"), false);
  assertEquals(files.includes("tests/test-deps.ts"), true);
  assertEquals(files.includes("tests/smoke/inspect/inspect-extensions.test.ts"), true);
});
```

The test file has no `Deno.` access (the repository root comes from `import.meta.url`), so the `tests` count of the ratchet does not move.

Run: `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent unit/tools/check-test-imports.test.ts`
Expected: fails to resolve `../../../tools/check-test-imports.ts`.

- [x] **Step 2: Write the check**

Create `tools/check-test-imports.ts`:

```ts
/*
 * check-test-imports.ts
 *
 * Tests run with --no-lock. Compare their module graph with the graph of the
 * six lockfile entrypoints and report the importers of any remote module found
 * only in the test graph. See dev-docs/add-typescript-dependency.md.
 *
 *   quarto run --dev tools/check-test-imports.ts [--root <dir>]
 *
 * Copyright (C) 2026 Posit Software, PBC
 */

import { removeSync, walkSync, writeTextFileSync } from "../src/deno_ral/fs.ts";
import { join, relative, resolve, toFileUrl } from "../src/deno_ral/path.ts";
import { args, exec, exit } from "../src/deno_ral/process.ts";
import { makeTempDirSync } from "../src/deno_ral/temp.ts";
import { architectureToolsPath } from "../src/core/resources.ts";
import type { DenoInfoJSON } from "../package/src/common/import-report/deno-info.ts";

// The same list as package/scripts/vendoring/vendor.sh and vendor.cmd.
export const kLockEntrypoints: readonly string[] = [
  "src/quarto.ts",
  "src/vendor_deps.ts",
  "tests/test-deps.ts",
  "package/scripts/deno_std/deno_std.ts",
  "package/src/bld.ts",
  "tools/deno-esbuild-bundle.ts",
];

// Files under tests/ that never run with the test runner's import map.
const kExcludedTestPaths = [
  "tests/docs/", // documents and scripts Quarto runs with the quarto run import map
  "tests/integration/playwright/", // run by Node from its own package.json
  "tests/run-parallel-tests.ts", // run by `quarto run` (tests/run-parallel-tests.sh)
];

export function testEntrypoints(root: string): string[] {
  const files: string[] = [];
  for (
    const entry of walkSync(join(root, "tests"), {
      exts: [".ts"],
      includeDirs: false,
      skip: [/node_modules/, /\.venv/],
    })
  ) {
    const rel = relative(root, entry.path).replaceAll("\\", "/");
    if (kExcludedTestPaths.some((p) => rel === p || rel.startsWith(p))) {
      continue;
    }
    files.push(rel);
  }
  return files.sort();
}

export interface UnlockedImport {
  specifier: string;
  importers: string[];
}

const isRemote = (s: string) => /^(npm:|jsr:|https?:)/.test(s);

type Graph = DenoInfoJSON & { redirects?: Record<string, string> };

function resolved(graph: Graph, specifier: string): string {
  return graph.redirects?.[specifier] ?? specifier;
}

function repoRelative(rootUrl: string, specifier: string): string {
  const prefix = rootUrl.replace(/\/$/, "") + "/";
  return specifier.startsWith(prefix)
    ? specifier.slice(prefix.length)
    : specifier;
}

export function unlockedImports(
  testGraph: Graph,
  lockedGraph: Graph,
  rootUrl: string,
): UnlockedImport[] {
  const locked = new Set(
    lockedGraph.modules.map((m) => resolved(lockedGraph, m.specifier)),
  );
  const importers = new Map<string, Set<string>>();
  for (const m of testGraph.modules) {
    for (const d of m.dependencies ?? []) {
      // Check the runtime and the declaration target independently: the type checker reaches both.
      for (const target of [d.code?.specifier, d.type?.specifier]) {
        if (!target) continue;
        const t = resolved(testGraph, target);
        if (!isRemote(t) || locked.has(t)) continue;
        if (!importers.has(t)) importers.set(t, new Set());
        importers.get(t)!.add(repoRelative(rootUrl, m.specifier));
      }
    }
  }
  return [...importers.keys()].sort().map((specifier) => ({
    specifier,
    importers: [...importers.get(specifier)!].sort(),
  }));
}

async function denoInfo(root: string, aggregate: string): Promise<Graph> {
  const out = await exec(architectureToolsPath("deno"), {
    args: [
      "info",
      "--json",
      "--no-config",
      "--no-lock",
      "--allow-import",
      "--unstable-kv",
      "--unstable-ffi",
      `--importmap=${join(root, "src", "import_map.json")}`,
      // A file URL: deno info reads an absolute Windows path's drive letter as a URL scheme
      // and reports the module as external, with no dependencies.
      toFileUrl(aggregate).href,
    ],
  });
  if (!out.success) {
    throw new Error(
      `deno info failed on ${aggregate}:\n${
        new TextDecoder().decode(out.stderr)
      }`,
    );
  }
  return JSON.parse(new TextDecoder().decode(out.stdout));
}

function writeAggregate(
  dir: string,
  name: string,
  root: string,
  files: readonly string[],
): string {
  const path = join(dir, name);
  writeTextFileSync(
    path,
    files.map((f) => `import "${toFileUrl(join(root, f)).href}";\n`).join(""),
  );
  return path;
}

if (import.meta.main) {
  const argv = args();
  const rootArg = argv.indexOf("--root");
  const root = resolve(rootArg >= 0 ? argv[rootArg + 1] : ".");
  const tests = testEntrypoints(root);
  const dir = makeTempDirSync({ prefix: "check-test-imports-" });
  let unlocked: UnlockedImport[];
  let remote: number;
  try {
    const testGraph = await denoInfo(
      root,
      writeAggregate(dir, "tests-graph.ts", root, tests),
    );
    const lockedGraph = await denoInfo(
      root,
      writeAggregate(dir, "locked-graph.ts", root, kLockEntrypoints),
    );
    unlocked = unlockedImports(testGraph, lockedGraph, toFileUrl(root).href);
    remote = testGraph.modules.filter((m) => isRemote(m.specifier)).length;
  } finally {
    removeSync(dir, { recursive: true });
  }
  if (unlocked.length > 0) {
    for (const u of unlocked) {
      console.log(
        `::error::${u.specifier} is imported by tests but not pinned by deno.lock`,
      );
      for (const i of u.importers) console.log(`  imported by ${i}`);
    }
    console.log(
      "Fix: import the module from an in-tree seam (tests/asserts.ts, src/) or add it to tests/test-deps.ts, then update deno.lock (QUARTO_UPDATE_DENO_LOCK=1 with configure, see dev-docs/add-typescript-dependency.md).",
    );
    exit(1);
  }
  if (remote === 0) {
    console.log(
      "::error::deno info found no remote module in the tests' graph: the check would pass without checking anything.",
    );
    exit(1);
  }
  console.log(
    `OK: every remote module the tests reach is in the locked graph (${remote} remote modules, ${tests.length} test files)`,
  );
}
```

Run: `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent unit/tools/check-test-imports.test.ts`
Expected: `ok | 3 passed | 0 failed`.
Run: `package/dist/bin/tools/x86_64/deno fmt tools/check-test-imports.ts tests/unit/tools/check-test-imports.test.ts`, then the test again.

- [x] **Step 3: Run the check on the current tree (measured)**

Run: `package/dist/bin/quarto run --dev tools/check-test-imports.ts; echo "exit=$?"`
Expected: `::error::https://deno.land/std@0.217.0/assert/assert_object_match.ts is imported by tests but not pinned by deno.lock`, four `imported by tests/smoke/inspect/...` lines, possibly the std 0.217 modules it pulls in that the lock does not hold (imported by `assert_object_match.ts` itself), the `Fix:` line and `exit=1`.
This is the cold-cache test-only dependency R20 describes.
Not verified when this plan was written (no Deno on the planning machine): the exact list, and whether `deno info` accepts every flag. Copy the full output into the execution log, then:
- if `deno info` rejects a flag, drop that flag from `denoInfo()` and record it (`info` builds the graph without executing, so the unstable flags are only there to match the launcher); keep `--allow-import`;
- if `deno info` fails for another reason, stop and report its stderr;
- For each reported module, follow the import chain. If only the four inspect tests reach the module, their import replacement in Step 4 covers it. If another test reaches it, fix that dependency in Step 4 too: use an existing in-tree module if available. Otherwise, add the import to `tests/test-deps.ts` with a comment naming the tests that need it, update `deno.lock` (`QUARTO_UPDATE_DENO_LOCK=1` with `configure`), and stage both files in Step 7. Do not exclude a file that the test runner runs.

- [x] **Step 4: Move the four inspect tests to the assertion seam**

In `tests/smoke/inspect/inspect-code-cells.test.ts`, `inspect-extensions.test.ts`, `inspect-include.test.ts` and `inspect-recursive-include.test.ts` replace
```ts
import { assertObjectMatch } from "https://deno.land/std@0.93.0/assert/assert_object_match.ts";
```
with
```ts
import { assertObjectMatch } from "../../asserts.ts";
```
`tests/asserts.ts` exports `assertObjectMatch`.
`inspect-extensions.test.ts` also imports `assert, assertEquals` from `"testing/asserts"`; leave that line alone (PR 23 moves it).
Change nothing else in the four files and do not run `deno fmt` on them.

- [x] **Step 5: Run the check, the inspect tests and the ratchet**

Run:
```bash
package/dist/bin/quarto run --dev tools/check-test-imports.ts; echo "exit=$?"
(cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent smoke/inspect/inspect-code-cells.test.ts smoke/inspect/inspect-extensions.test.ts smoke/inspect/inspect-include.test.ts smoke/inspect/inspect-recursive-include.test.ts)
package/dist/bin/quarto run --dev tools/check-runtime-boundary.ts --update-baseline
git diff tools/runtime-boundary-baseline.json
```
Expected: `OK: every remote module the tests reach is in the locked graph (...)` and `exit=0`; the four inspect tests pass; the ratchet reports the lower `tests` std-file count and rewrites the baseline; the diff changes one number, `tests.stdImportFiles`, by −3 (176 → 173 on `main` at `9230683`: three of the four files had no other std import, the fourth still imports `"testing/asserts"`).
If `tests.denoCalls` or any other count moved, stop: a new file added a `Deno.` access the plan did not intend.

- [x] **Step 6: Prove the check catches a new unlocked import (the failing test of this task)**

Run:
```bash
echo 'import "https://deno.land/std@0.224.0/assert/assert_exists.ts";' >> tests/smoke/inspect/inspect-cleanup.test.ts
package/dist/bin/quarto run --dev tools/check-test-imports.ts; echo "exit=$?"
git restore tests/smoke/inspect/inspect-cleanup.test.ts
git status --short tests/smoke/inspect/inspect-cleanup.test.ts
```
Expected: `::error::https://deno.land/std@0.224.0/assert/assert_exists.ts is imported by tests but not pinned by deno.lock`, `  imported by tests/smoke/inspect/inspect-cleanup.test.ts`, `exit=1`; after the restore, `git status` prints nothing.
(`deno.lock` has no entry for that module on `main` at `9230683`.)

- [x] **Step 7: Commit**

```bash
git add tools/check-test-imports.ts tests/unit/tools/check-test-imports.test.ts \
  tests/smoke/inspect/inspect-code-cells.test.ts tests/smoke/inspect/inspect-extensions.test.ts \
  tests/smoke/inspect/inspect-include.test.ts tests/smoke/inspect/inspect-recursive-include.test.ts \
  tools/runtime-boundary-baseline.json dev-docs/runtime-migration/00b-lockfile-and-bundle-gate.md
git commit -m "Check that every remote module the tests reach is pinned by deno.lock

Tests run with --no-lock, so the lockfile only covers them while their
module graph stays inside the six entrypoints' graph. The four inspect
tests imported assertObjectMatch from std@0.93.0 (redirected to 0.217),
a module nothing else reaches; they use tests/asserts.ts now."
```

### Task 4: The CI cache input and the three-OS bundle gate

**Files:**
- Modify: `.github/workflows/actions/quarto-dev/action.yml`
- Modify: `.github/workflows/test-bundle.yml`
- Modify: `dev-docs/ci-deno-caching.md`

- [x] **Step 1: Add the `deno-cache` input**

In `.github/workflows/actions/quarto-dev/action.yml`, between the `description:` line and `runs:`, add:
```yaml
inputs:
  deno-cache:
    description: "Restore and save the Deno caches (set to 'false' to configure from an empty cache)"
    required: false
    default: "true"

```
and add this line to both cache steps, `Cache deno std deps` and `Cache Deno development cache`, right under their `name:` line:
```yaml
      if: inputs.deno-cache == 'true'
```
Change nothing else: the cache keys already hash `deno.lock`, and the configure steps keep `QUARTO_SKIP_DENO_CACHE_WIPE: "1"` (with no restored cache, there is nothing to wipe).

- [x] **Step 2: Rewrite the bundle workflow**

Replace `.github/workflows/test-bundle.yml` with:

```yaml
# Release-bundle gate. Builds quarto.js from an empty Deno cache with the
# frozen deno.lock, checks that it imports no external module, then runs it the
# way installed Quarto does (--cached-only, see the release launchers) from an
# empty DENO_DIR and renders HTML, a website, OJS, mermaid and a manuscript.
# If this fails, the release version of Quarto would fail on users' machines.
# See dev-docs/ci-deno-caching.md and dev-docs/add-typescript-dependency.md.
name: Bundle Test
on:
  workflow_dispatch:
  pull_request:
    branches: [main]
    paths-ignore:
      - ".claude/**"
  push:
    # only trigger on branches, not on tags
    branches: [main]
    paths-ignore:
      - ".claude/**"

permissions:
  contents: read

jobs:
  test-bundle:
    name: Bundle Test (${{ matrix.os }})
    if: github.event_name != 'schedule' || (github.event_name == 'schedule' && github.repository == 'quarto-dev/quarto-cli')
    strategy:
      fail-fast: false
      matrix:
        os: [ubuntu-latest, macos-latest, windows-latest]
    runs-on: ${{ matrix.os }}
    steps:
      - name: Checkout Repo
        uses: actions/checkout@v6
        with:
          # checkout full tree
          fetch-depth: 0

      - name: Set Path
        shell: bash
        run: |
          echo "$HOME/bin" >> $GITHUB_PATH

      - name: Configure Quarto (empty Deno cache, frozen lockfile)
        uses: ./.github/workflows/actions/quarto-dev
        with:
          deno-cache: "false"

      - name: Build bundle (Linux, macOS)
        if: runner.os != 'Windows'
        shell: bash
        run: |
          pushd package/src
          ./quarto-bld prepare-dist --set-version $(cat ../../version.txt)

      - name: Build bundle (Windows)
        if: runner.os == 'Windows'
        shell: pwsh
        run: |
          Push-Location package\src
          .\quarto-bld.cmd prepare-dist --set-version (Get-Content ..\..\version.txt)

      - name: No external module specifiers in quarto.js
        shell: pwsh
        run: |
          quarto run --dev tools/check-bundle-externals.ts package/pkg-working/bin/quarto.js

      - name: Every remote module the tests reach is pinned by deno.lock
        shell: pwsh
        run: |
          quarto run --dev tools/check-test-imports.ts

      - name: Run the bundle from an empty DENO_DIR
        shell: bash
        run: |
          set -euo pipefail
          # the launchers run dev sources while src/quarto.ts exists
          mv src/quarto.ts src/quarto1.ts
          export DENO_DIR="$RUNNER_TEMP/empty-deno-dir"
          rm -rf "$DENO_DIR" && mkdir -p "$DENO_DIR"
          export QUARTO_LOG_LEVEL=debug
          LOGS="$RUNNER_TEMP/bundle-logs"
          mkdir -p "$LOGS"
          if [ "$RUNNER_OS" = "Windows" ]; then
            Q="$PWD/package/pkg-working/bin/quarto.cmd"
          else
            Q="$PWD/package/pkg-working/bin/quarto"
          fi
          run() {
            name="$1"; shift
            echo "::group::$name: quarto $*"
            if ! "$Q" "$@" > "$LOGS/$name.log" 2>&1; then
              cat "$LOGS/$name.log"
              echo "::endgroup::"
              echo "::error::bundled quarto failed: $name (quarto $*)"
              exit 1
            fi
            tail -n 5 "$LOGS/$name.log"
            echo "::endgroup::"
          }
          run check check
          run html render tests/docs/callouts.qmd --to html
          run website render tests/docs/website-image-base
          run ojs render tests/docs/ojs/test-ojs.qmd --to html
          run mermaid render tests/docs/smoke-all/2026/02/12/mermaid-typst.qmd --to typst
          run manuscript render tests/docs/manuscript/base
          test -f tests/docs/callouts.html
          test -f tests/docs/website-image-base/_site/index.html
          test -f tests/docs/ojs/test-ojs.html
          test -f tests/docs/smoke-all/2026/02/12/mermaid-typst.pdf
          test -f tests/docs/manuscript/base/_manuscript/index.html

      - name: Upload bundle logs
        if: always()
        uses: actions/upload-artifact@v7
        with:
          name: bundle-logs-${{ matrix.os }}
          path: ${{ runner.temp }}/bundle-logs
          if-no-files-found: ignore

      - name: Validate Bundle
        if: runner.os == 'Linux'
        shell: bash
        run: |
          pushd package/src
          ./quarto-bld validate-bundle
```

The job id stays `test-bundle` (`llm-docs/lua-filter-bundle-local-limit.md` names it); `actions/upload-artifact@v7` is the version every other workflow in the repository uses; all five render inputs exist on `main`.
The check name changes from `test-bundle` to `Bundle Test (<os>)`: see Risks.

- [x] **Step 3: Document the input**

At the end of `dev-docs/ci-deno-caching.md` add:
```markdown

## Configuring without the cache

The `quarto-dev` action takes `deno-cache: "false"` to skip both cache steps. `Bundle Test` uses it so that the release bundle is built from what `deno.lock` resolves, not from a restored superset cache (`restore-keys` would otherwise restore modules that the current import map no longer references, hiding a missing download).
```

- [x] **Step 4: Check the files locally**

Run: `git diff --check -- .github/workflows dev-docs/ci-deno-caching.md` and `git diff --stat -- .github/workflows/actions/quarto-dev/action.yml`
Expected: no whitespace error; the action diff is the `inputs:` block and two `if:` lines (8 added lines, none removed).
GitHub parses both YAML files for the first time in Task 6; a syntax error shows there as a workflow that does not start.

- [x] **Step 5: Run the bundle step locally (measured)**

After Task 2's `prepare-dist`, from the repository root, in bash (Git Bash on Windows, with `RUNNER_OS=Windows`):
```bash
export RUNNER_TEMP="$PWD/package/pkg-working/gate-tmp"
# Linux, macOS or Windows (what the workflow compares against); on Windows `uname` says MINGW64_NT-*.
case "$(uname)" in Linux) export RUNNER_OS=Linux;; Darwin) export RUNNER_OS=macOS;; *) export RUNNER_OS=Windows;; esac
mkdir -p "$RUNNER_TEMP"
```
then paste the body of the "Run the bundle from an empty DENO_DIR" step into a subshell (`( ... )`), so that its `exit 1` and `export` lines do not affect the session.
Afterwards, even when a render failed, restore the entry point and check it: `mv src/quarto1.ts src/quarto.ts && git status --short src/quarto.ts src/quarto1.ts` prints nothing.
Expected: each group prints the tail of its log and the five `test -f` lines pass.
Not verified when this plan was written: the five renders from the bundle with an empty `DENO_DIR`, on any OS. A failure here is a finding, not a plan error: copy the log (`package/pkg-working/gate-tmp/bundle-logs/<name>.log`) into the execution log before any later `prepare-dist` deletes it, and apply the triage rules of Task 6 Step 4.
Remove the render outputs afterwards: run `git clean -ndx tests/docs/callouts.html tests/docs/callouts_files tests/docs/website-image-base/_site tests/docs/ojs tests/docs/smoke-all/2026/02/12 tests/docs/manuscript/base`, check that only render outputs are listed, then run the same command with `-fdx`.

- [x] **Step 6: Commit**

```bash
git add .github/workflows/actions/quarto-dev/action.yml .github/workflows/test-bundle.yml dev-docs/ci-deno-caching.md dev-docs/runtime-migration/00b-lockfile-and-bundle-gate.md
git commit -m "Gate the release bundle on Linux, macOS and Windows

Builds from an empty Deno cache with the frozen lockfile, scans quarto.js
for external module specifiers, checks the tests' imports against the
locked graph, and runs the bundle from an empty DENO_DIR (--cached-only)
through check and five renders."
```

### Task 5: The dependency guide

**Files:**
- Modify: `dev-docs/add-typescript-dependency.md`

- [x] **Step 1: Replace the stale first section**

In `dev-docs/add-typescript-dependency.md` replace everything from the first line down to, and not including, the heading `## The Deno lockfile` with:

```markdown
## Adding or updating a TypeScript dependency

We vendor all external dependencies to avoid downloads during the execution of quarto in installed environments.

1. Add or change the entry in `src/import_map.json`. A new entry is an `npm:` or `jsr:` specifier pinned to an exact version, not a `deno.land` URL, a CDN URL (`cdn.skypack.dev`, `esm.sh`, `dev.jspm.io`) or a version range. If the dependency comes from the Deno standard library, match the version the import map already uses for it (otherwise two versions of the same module end up in the bundle).
2. If only tests use it, also import it in `tests/test-deps.ts`. The tests run with `--no-lock`, so the lockfile covers a test dependency only while one of the vendored entrypoints reaches it.
3. If scripts run with `quarto run` need it, add it to `package/scripts/deno_std/deno_std.ts` (notice the slightly different syntax there) and to `src/resources/deno_std/run_import_map.json`, then run `package/scripts/deno_std/lock.sh` (Windows: `package\scripts\deno_std\download.bat --update-lock`) and commit `src/resources/deno_std/deno_std.lock`. The download of that cache is frozen too.
4. Update `deno.lock` as described below and commit it with the import-map change. `configure`, the development `quarto` launcher, `quarto-bld` and the release bundle fail with `The lockfile is out of date` until you do.

## Checks in CI

The `Bundle Test` workflow (`.github/workflows/test-bundle.yml`) runs on Linux, macOS and Windows, from an empty Deno cache:

- `quarto run --dev tools/check-bundle-externals.ts package/pkg-working/bin/quarto.js` fails when the release bundle still imports an `npm:`, `jsr:` or `http(s):` module at run time. Installed Quarto runs with `--cached-only`, so such an import fails on users' machines.
- `quarto run --dev tools/check-test-imports.ts` fails when a test reaches a remote module that none of the vendored entrypoints reaches, and names the importing files. Fix it by importing through an in-tree module (`tests/asserts.ts`, `src/`) or by adding the import to `tests/test-deps.ts`.
- The bundle then runs from an empty `DENO_DIR` through `quarto check` and five renders.

Both scripts run locally with the same commands, the first one after `quarto-bld prepare-dist`.

```

Leave "The Deno lockfile" section and everything after it unchanged.

- [x] **Step 2: Check and commit**

Run: `git grep -n -e 'FIXME' -e 'update-lock.sh' -e 'QUARTO_DENO_LOCK' -- dev-docs/add-typescript-dependency.md dev-docs/ci-deno-caching.md`
Expected: no output.

```bash
git add dev-docs/add-typescript-dependency.md dev-docs/runtime-migration/00b-lockfile-and-bundle-gate.md
git commit -m "Document the dependency workflow and the bundle gate checks"
```

### Task 6: CI on three OSes (at most three rounds)

**Files:** none planned; a round may change `.github/workflows/test-bundle.yml`, `tools/check-bundle-externals.ts` or `deno.lock` under the rules of Step 4.

- [x] **Step 1 (maintainer): Push** `git push -u upstream rt/00b-lockfile-and-bundle-gate`.
- [x] **Step 2 (maintainer): Open the draft PR** `gh pr create --draft --base main --title "Freeze the quarto run stdlib lock and gate the release bundle on three OSes"`. The pull request starts `Bundle Test` on the three OSes; no `gh workflow run` is needed.

- [x] **Step 3: Read the results (measured)**

Run:
```bash
git rev-parse HEAD
gh pr checks <PR number>
gh run list --workflow test-bundle.yml --branch rt/00b-lockfile-and-bundle-gate --json databaseId,headSha,status,conclusion --limit 5
```
Confirm that the run's `headSha` is the commit handed over, and wait for it to complete.
Expected: `Bundle Test (ubuntu-latest)`, `Bundle Test (macos-latest)` and `Bundle Test (windows-latest)` green; every other workflow that uses the `quarto-dev` action on the PR passes its "Basic dev mode sanity check" (`configure` modified no tracked file).
Record in the execution log the conclusion and the duration of each of the three jobs (`gh run view <id> --json jobs`): the cost of the gate is a measurement this plan does not have.
If the three jobs are green, skip Steps 4 to 6.

- [x] **Step 4: Only if a job failed: triage and fix**

Download the logs (`gh run view <id> --log-failed`, and the `bundle-logs-<os>` artifact with `gh run download <id>`), then apply the matching rule. Each fix is its own commit, staged by path together with this plan file; then stop for Step 5.

- `The lockfile is out of date` in configure or in the build, on one OS only: the lockfile differs by platform. On that OS, update it (`QUARTO_UPDATE_DENO_LOCK=1` with `configure`, see "Already on main"), confirm that `git diff deno.lock` only adds entries, and commit `deno.lock`. `deno.lock` on `main` already holds every `@esbuild/*` platform package, so this is not expected. If it does not converge, Decision 2 applies: stop, do not relax `--frozen` on one OS.
- An external specifier reported by the scan: Task 2 Step 6's two rules.
- An unlocked test import reported on one OS only: Task 3 Step 3's rule for an extra module.
- A render fails because no browser is found (the mermaid leg): add a step `quarto install chrome-headless-shell --no-prompt` before "Run the bundle from an empty DENO_DIR", as `.github/workflows/test-smokes.yml` does, and say so in the commit message.
- A render fails with a module that is `not found` in the cache, or with a specifier Deno tried to fetch: this is the defect the gate exists to find. Stop and report it with the log; do not remove the render.
- The bash step fails on Windows before the first render (path form of `RUNNER_TEMP`, or starting `quarto.cmd` from bash): fix the step and keep it one step for the three OSes if a small change does it; otherwise split out a `pwsh` step for Windows with the same six commands and five file checks.
- Anything else: stop and report it. A render is never dropped and a leg is never made non-blocking to get green.

- [x] **Step 5 (maintainer): Push the fix commits** `git push upstream rt/00b-lockfile-and-bundle-gate`.

- [x] **Step 6: Read the results on the new head**

Repeat Step 3 on the new head commit.
If a job still fails, repeat Steps 4 to 6 and log each round under the same steps; after the third failing round, stop and hand the evidence to the maintainer.

- [x] **Step 7 (maintainer): Mark ready** `gh pr ready` after the wrap-up session.

## Verification

The wrap-up session runs these (`AGENTS.md`); Windows forms as in the Plan introduction.

- `package/scripts/deno_std/download.sh; echo "exit=$?"` → `exit=0`, and `git status --short src/resources/deno_std/` prints nothing.
- `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent unit/tools/check-bundle-externals.test.ts unit/tools/check-test-imports.test.ts unit/tools/check-runtime-boundary.test.ts` → all pass; the two new files account for `6 passed`.
- `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent smoke/inspect/inspect-code-cells.test.ts smoke/inspect/inspect-extensions.test.ts smoke/inspect/inspect-include.test.ts smoke/inspect/inspect-recursive-include.test.ts` → passed.
- `package/dist/bin/tools/x86_64/deno check --allow-import --unstable-kv --import-map=src/import_map.json tools/check-bundle-externals.ts tools/check-test-imports.ts tools/deno-esbuild-bundle.ts` → exit 0 (measured: if `tools/deno-esbuild-bundle.ts` reports errors that `main` reports too, record them and check the two new files alone).
- `quarto run --dev tools/check-test-imports.ts` → `OK: ...`, exit 0; Task 3 Step 6 was run and logged (a new remote import in a test is reported with its importer, exit 1).
- After `prepare-dist`: `quarto run --dev tools/check-bundle-externals.ts package/pkg-working/bin/quarto.js` → `OK: ...`, exit 0.
- `quarto run --dev tools/check-runtime-boundary.ts` → `OK`; `git diff main...HEAD -- tools/runtime-boundary-baseline.json` changes `tests.stdImportFiles` only, by −3.
- `./configure.sh` (Windows: `configure.cmd`) → success, and `git status --short` lists no tracked file.
- `Bundle Test` green on the three OSes on the PR's head commit (Task 6); this check needs the open PR.

## Review checklist

- [ ] Nothing under "Already on main" was redone: no `update-lock.sh`, no `QUARTO_DENO_LOCK_MODE`, no `QUARTO_DENO_LOCK_OPTIONS`; `vendor.sh`, `vendor.cmd`, both launchers, `quarto-bld`, `quarto-bld.cmd` and `package/src/util/deno.ts` are unchanged in the diff.
- [ ] `download.sh` and `download.bat` pass `--frozen` unless `--update-lock` is the first argument; `lock.sh` no longer passes `--lock-write`; `configure.cmd` stops when `download.bat` fails.
- [ ] `deno_std.lock` is unchanged, or the commit message says its format was rewritten and the log shows that no resolved version moved.
- [ ] `tools/deno-esbuild-bundle.ts` has no `deno.land` line and still passes `lockPath`.
- [ ] `kAllowedExternalSpecifiers` is empty, or every entry names the file and why Deno never executes it.
- [ ] `kLockEntrypoints` in `tools/check-test-imports.ts` lists the same six files as `vendor.sh` and `vendor.cmd`; `kExcludedTestPaths` has exactly the three entries of the Interfaces section; `Bundle Test` runs the check.
- [ ] The bundle gate runs on three OSes, configures with `deno-cache: "false"`, scans `quarto.js`, runs with an empty `DENO_DIR` after hiding `src/quarto.ts`, and asserts that the five outputs exist; the Linux leg still runs `validate-bundle`.
- [ ] `deno.lock` is unchanged, or the execution log says which step changed it and that the diff only adds entries.
- [ ] The execution log holds the real output of every step marked "measured".
- [ ] No new helper duplicates an existing one (`tests/utils.ts`, `tests/verify.ts`, `tests/unit/**/utils.ts`, `src/`); a helper needed by two new test files lives in one shared file.
- [ ] No code outside `src/deno_ral/` reaches `Deno` indirectly (through `globalThis`, `self` or `window`, by destructuring, or through an alias such as `const d = Deno`) to stay out of the ratchet count; a needed `Deno.` access is written as such and the baseline increase is accepted.
- [ ] Comments in `src/`, `tests/`, `tools/`, the scripts and the workflow state the current reason only: no plan or PR numbers, no description of what a later PR will change.

## Risks and rollback

- Required checks: the status check `test-bundle` becomes `Bundle Test (ubuntu-latest)`, `Bundle Test (macos-latest)` and `Bundle Test (windows-latest)`. Whether branch protection on `main` requires the old name cannot be read from the repository. The wrap-up lists it as pending in the PR description; changing branch protection is a maintainer action.
- The gate adds three OS jobs per PR, each a cold configure plus `prepare-dist` plus five renders. Their duration is measured in Task 6 Step 3. If it is too slow, an option for the maintainer is to run the Windows and macOS legs only on `push` to `main` and on PRs that touch `src/import_map.json`, `deno.lock`, `package/**` or `tools/**`; this plan does not apply it.
- The cold configure downloads every dependency on each run, so a registry or CDN outage fails the gate. It shows up as a download error in the configure step, not in a check; re-run the job.
- The mermaid render needs a browser on the runner. The hosted images are expected to provide one; Task 6 Step 4 has the fix if not.
- A frozen `deno_std.lock` makes `configure` fail where it used to rewrite the file. The message names the lockfile; `lock.sh` (or `download.bat --update-lock`) updates it.
- `tools/check-test-imports.ts` depends on the shape of `deno info --json` (`modules`, `dependencies[].code.specifier`, `redirects`). A Deno bump that changes it shows up as a failing or vacuous check: the `OK` line prints the number of remote modules, which must not be 0.
- `deno.jsonc` is hand-edited relative to `deno-meta.json` (`compilerOptions` exists only in `deno.jsonc`). Not changed here; whoever regenerates it keeps that block by hand (`dev-docs/update-deno_jsonc.md`).
- Rollback: revert the PR's commits. The scripts return to the unfrozen stdlib download, the single-OS `Bundle Test` returns, and the four inspect tests import the `std@0.93.0` URL again; `deno.lock` and the frozen `configure` from #15259 are unaffected.

## Decisions needed

None is open. Two decisions of the original plan still apply:

1. **What the lockfile covers, and how the tests stay inside it.** `deno.lock` pins the module graph of the six entrypoints and nothing else; the test runners keep `--no-lock`. Options were: (a) lock the test runs by making every test file a lockfile entrypoint and running the tests with `--lock deno.lock --frozen`; (b) keep `--no-lock` and enforce in CI that every remote module the tests reach is in the locked graph (`tools/check-test-imports.ts`), with `tests/test-deps.ts` as the entrypoint a test-only dependency is added to. Taken: **(b)**. It gives the same guarantee for the graph as it is today, costs two `deno info` calls per CI run instead of a lockfile that changes with every test file, and PR 31 replaces the test runner anyway. The check compares two unlocked graphs, so it does not detect a stale `deno.lock`; frozen `configure` does.
2. **No platform-specific relaxation of `--frozen` without evidence.** `vendor.cmd` runs `--frozen` like `vendor.sh`. Dropping `--frozen` on one OS would leave that OS without drift detection: vendoring would rewrite a stale `deno.lock` instead of failing. CI would still catch it one step later (the "Basic dev mode sanity check" of the `quarto-dev` action fails on a modified tracked file), but a local run has no such check. If Task 6 does not converge on one committed `deno.lock` for the three OSes, the options are: (a) pin the npm package whose platform dependencies differ so that one lockfile holds every platform's entries; (b) keep `--frozen=false` on the failing OS and make the sanity check fail explicitly when `configure` modifies `deno.lock`; (c) drop frozen enforcement on that OS. Recommendation: **(a)**, then (b) if (a) is impossible; (c) is not available. The maintainer decides on the evidence pasted in the PR description (the `git diff deno.lock` output per OS and the Deno version), and the PR records the decision under this heading.

Review items closed here: S9 (bundle self-containment never checked; the lockfile part closed with #15259), Phase 0 cross-cutting 1 (gate), 3 (superset cache: `deno-cache: "false"` for the gate), 4 (partly: the `deno.land` import of `tools/deno-esbuild-bundle.ts`; the rest is PR 07's last task).

## Execution log

### Step 0 (coordinator)

- Base: `upstream/main` at `f69092d2c`. Dependencies 02 and 00a are merged; #15259 is on `main`.
- Preflight (`quarto run tools/plan-preflight.ts dev-docs/runtime-migration/00b-lockfile-and-bundle-gate.md`): `0 blocking, 3 warning, 5 info; 132 citations (0 quotes same, 0 moved, 0 not found)`. The three warnings need no action: `tests/deno.lock` and `src/deno.lock` are git-ignored (`.gitignore:23-24`), and `tools/aarch64/deno` is the Apple Silicon path under `package/dist/bin/`.
- "Already on main" commands rerun on this base: `deno.lock`, `vendor.cmd` and `vendor.sh` are tracked; `QUARTO_UPDATE_DENO_LOCK`, `--frozen`, `"lock": false` and `lockPath` each have hits; the `update-lock.sh` / `QUARTO_DENO_LOCK_MODE` / `QUARTO_DENO_LOCK_OPTIONS` grep prints nothing.
- Drift since `9230683`: only #15490 touched files the plan names: `tools/runtime-boundary-baseline.json`, `tests/run-parallel-tests.sh` and the two test runners, which still pass `--no-lock` as the plan assumes; `tests.stdImportFiles` is still 176, as the acceptance criteria expect.
- `OPEN-DECISIONS.md`: no row names PR 00b as a correction (plan 00b has its corrections folded in); the row at line 111 is PR 07's. General rows read: the `verbatimModuleSyntax` row applies (type-only imports in the new tool code need `type`; run `quarto run --dev tools/codemod-import-type.ts --check` on the changed `.ts` files before each commit).
- Code-block audit: the plan defines no helper that exists in `tests/utils.ts`, `tests/verify.ts`, `tests/unit/**/utils.ts` or `src/`; no `Deno.*` access and no PR-naming comment in a code block; the only `sed` is a read-only inspection command; each `deno fmt` names files the task creates, and the plan (Task 3, line 756) forbids formatting the four inspect tests; every `git add` names paths.
- Site list: the four `tests/smoke/inspect/*.test.ts` are the only importers of `assert_object_match` among `tests/`, `src/`, `tools/` and `package/` besides string mentions in `tools/check-runtime-boundary.ts` and its test; `tests/asserts.ts` exports `assertObjectMatch`. `git grep -n -e '--lock-write' -- package/scripts` finds `package/scripts/deno_std/lock.sh:3`, the line Task 1 fixes.
- Windows (REVIEW-2026-10-21-windows.md): W17 (`IF ERRORLEVEL 1 EXIT /B 1`, `download.bat` path) is in the plan text (line 214, 225); W03 does not apply, since the plan creates no shell script; W35 (CRLF `deno.lock` under `--frozen`) is measured clean here: `configure.cmd` ran frozen on Windows with `core.autocrlf=true` and `git status --short deno.lock` is empty.
- Gate: G1 no open plan defect for 00b (the earlier one is folded into the plan text); G2 only same; G3 verbatim code and tests for the judgement areas, no open decision without a recommendation; G4 no design-needing amendment; G5 Chris runs the Windows check and the three-OS reading of Task 6; G6 Deno `2.9.8` as the plan states; G7 past outcome to name for the reviewer: a whole-file `deno fmt` reverted in PR 22.
- Corrections to the plan: none. No README or `HANDOFF.md` edit (`AGENTS.md`, decided 2026-12-10).

### Task 1: The `quarto run` stdlib lockfile

- Step 1 changed `download.sh`, `download.bat`, `lock.sh` and `configure.cmd` exactly as planned. `git diff --check -- package/scripts/deno_std/download.sh package/scripts/deno_std/download.bat package/scripts/deno_std/lock.sh configure.cmd` printed nothing, and `git grep -n -e '--lock-write' -- package/scripts` found no match.
- Step 2 (Windows, measured): removed `src/resources/deno_std/cache`, set `QUARTO_DENO` to the bundled Deno, then ran `cmd /c package\scripts\deno_std\download.bat`. The cache was rebuilt from the pinned JSR packages; trimmed output:
  ```text
  + jsr:@std/yaml 0.224.3
  + jsr:@std/yaml 1.0.5
  exit=0
  ```
  `git status --short src/resources/deno_std/` printed nothing. The version-3 `deno_std.lock` did not need rewriting under `--frozen`, so Step 3 was skipped as directed.
- Outstanding steps: Tasks 2–5, then the maintainer-gated three-OS CI work in Task 6.
- Deviations: none.

### Task 2: The external-specifier scan and the bundler script

- Steps 1–3 wrote the planned test and implementation. The characterisation run failed at module load, before any behaviour test ran, as expected:
  ```text
  TS2307 [ERROR]: Cannot find module '.../tools/check-bundle-externals.ts'.
  error: Type checking failed.
  ```
- Step 4 ran `run-tests.ps1 --agent unit/tools/check-bundle-externals.test.ts`: `ok | 3 passed | 0 failed (136ms)`. Formatting the two new files reported `Checked 2 files`; `git diff --shortstat` before and after was `1 file changed, 18 insertions(+), 2 deletions(-)` (the pre-existing `tests/.Renviron` change; the two new files were untracked). The test then passed again: `ok | 3 passed | 0 failed (157ms)`. After the Step 6 allow-list additions, the same test reported `ok | 3 passed | 0 failed (497ms)`, and `deno fmt --check` reported `Checked 2 files`, `exit=0`.
- Step 5 (Windows, measured) removed only the four planned `deno.land` lines and ran `quarto-bld.cmd prepare-dist --set-version ...`: `exit=0`; `package/pkg-working/bin/quarto.js` exists, and `git status --short deno.lock` printed nothing.
- Step 6 (measured) first stopped when the dev launcher requested reconfiguration. After the maintainer decision recorded below, the unfiltered scan reported three non-runtime matches outside Step 6's HTML-string case (a JSDoc comment and two strip-regexes), allow-listed as maintainer decision:
  ```text
  57834: http://${host}:${port}/json/version
  183948: https:\/\/code\.jquery\.com\/jquery\-.*
  183949: https:\/\/cdn\.datatables\.net\/.*\.mjs
  ```
  They are a Puppeteer JSDoc URL and two dashboard regular expressions, not imports Deno executes; `kAllowedExternalSpecifiers` records those sources and reasons. The planned command then printed:
  ```text
  OK: no external module specifiers in package/pkg-working/bin/quarto.js
  exit=0
  ```
- `git diff --check -- tools/deno-esbuild-bundle.ts dev-docs/runtime-migration/00b-lockfile-and-bundle-gate.md` printed no whitespace error. `git grep -n 'deno\.land' -- tools/deno-esbuild-bundle.ts` found no match.
- Outstanding steps: Tasks 3–5, then the maintainer-gated three-OS CI work in Task 6.
- Deviations: maintainer decision: reconfigure the dev build after `prepare-dist`, then resume the stopped Step 6 bundle scan; maintainer decision: codemod-import-type check skipped: the OPEN-DECISIONS verbatimModuleSyntax row applies only after PR 02b, which is not merged; plan line 1139 applied it in error. Step 6 allowlist extended to a JSDoc comment and two regular expressions, none executed by Deno (maintainer decision).

### Task 3: The test-import check

- Step 1 wrote the planned contract test. Its characterisation run failed at module load, before any behaviour test ran, as expected:
  ```text
  TS2307 [ERROR]: Cannot find module '.../tools/check-test-imports.ts'.
  error: Type checking failed.
  ```
- Step 2 wrote the planned check. `run-tests.ps1 --agent unit/tools/check-test-imports.test.ts` reported `ok | 3 passed | 0 failed (1s)`. Formatting only the two new files reported `Checked 2 files`; `git diff --shortstat` before and after was `2 files changed, 21 insertions(+), 5 deletions(-)` (the accepted pre-existing drift; the new files were untracked). The test then reported `ok | 3 passed | 0 failed (3s)`.
- Step 3 (measured) ran `package/dist/bin/quarto run --dev tools/check-test-imports.ts`. After first-run dependency downloads, the complete diagnostic output was:
  ```text
  ::error::https://deno.land/std@0.217.0/assert/_constants.ts is imported by tests but not pinned by deno.lock
    imported by https://deno.land/std@0.217.0/assert/assert_equals.ts
  ::error::https://deno.land/std@0.217.0/assert/_diff.ts is imported by tests but not pinned by deno.lock
    imported by https://deno.land/std@0.217.0/assert/assert_equals.ts
  ::error::https://deno.land/std@0.217.0/assert/_format.ts is imported by tests but not pinned by deno.lock
    imported by https://deno.land/std@0.217.0/assert/assert_equals.ts
  ::error::https://deno.land/std@0.217.0/assert/assert_equals.ts is imported by tests but not pinned by deno.lock
    imported by https://deno.land/std@0.217.0/assert/assert_object_match.ts
  ::error::https://deno.land/std@0.217.0/assert/assert_object_match.ts is imported by tests but not pinned by deno.lock
    imported by tests/smoke/inspect/inspect-code-cells.test.ts
    imported by tests/smoke/inspect/inspect-extensions.test.ts
    imported by tests/smoke/inspect/inspect-include.test.ts
    imported by tests/smoke/inspect/inspect-recursive-include.test.ts
  ::error::https://deno.land/std@0.217.0/assert/equal.ts is imported by tests but not pinned by deno.lock
    imported by https://deno.land/std@0.217.0/assert/assert_equals.ts
  ::error::https://deno.land/std@0.217.0/fmt/colors.ts is imported by tests but not pinned by deno.lock
    imported by https://deno.land/std@0.217.0/assert/_diff.ts
    imported by https://deno.land/std@0.217.0/assert/assert_equals.ts
  ::error::npm:/pdfjs-dist@4.9.155 is imported by tests but not pinned by deno.lock
    imported by tests/verify-pdf-metadata.ts
    imported by tests/verify-pdf-text-position.ts
  Fix: import the module from an in-tree seam (tests/asserts.ts, src/) or add it to tests/test-deps.ts, then update deno.lock (QUARTO_UPDATE_DENO_LOCK=1 with configure, see dev-docs/add-typescript-dependency.md).
  exit=1
  ```
  The std 0.217 chain starts only at the four inspect imports. The additional `pdfjs-dist` finding starts at the two PDF verification helpers, so Step 4 applied the plan's other-test branch.
- Step 4 changed only the four planned import lines and added `pdfjs-dist` to `tests/test-deps.ts`, with a comment naming `pdf-metadata.test.ts` and `pdf-text-position.test.ts`. `QUARTO_UPDATE_DENO_LOCK=1` with `configure.cmd` printed `exit=0`; `git diff --numstat -- deno.lock` reported `78  0  deno.lock` (additions only).
- Step 5 reran the check and the four inspect files:
  ```text
  OK: every remote module the tests reach is in the locked graph (732 remote modules, 371 test files)
  exit=0
  ok | 5 passed | 0 failed (24s)
  ```
  `package/dist/bin/quarto run --dev tools/check-runtime-boundary.ts --update-baseline` reported every count unchanged except `tests` std-import files, `173 (baseline 176)`, and wrote the baseline. Its diff changes only `tests.stdImportFiles` from 176 to 173.
- Step 6 appended the planned probe to `inspect-cleanup.test.ts`; the check printed:
  ```text
  ::error::https://deno.land/std@0.224.0/assert/assert_exists.ts is imported by tests but not pinned by deno.lock
    imported by tests/smoke/inspect/inspect-cleanup.test.ts
  Fix: import the module from an in-tree seam (tests/asserts.ts, src/) or add it to tests/test-deps.ts, then update deno.lock (QUARTO_UPDATE_DENO_LOCK=1 with configure, see dev-docs/add-typescript-dependency.md).
  exit=1
  ```
  After `git restore tests/smoke/inspect/inspect-cleanup.test.ts`, `git status --short tests/smoke/inspect/inspect-cleanup.test.ts` printed nothing. `git diff --check` on all Task 3 files printed no whitespace error.
- Outstanding steps: Tasks 4–5, then the maintainer-gated three-OS CI work in Task 6.
- Deviations: Step 3 also found `npm:/pdfjs-dist@4.9.155` outside the locked graph, so Step 4 added it to `tests/test-deps.ts` and `deno.lock` under the plan's other-test branch; maintainer decision: accept the pre-existing `src/resources/formats/html/esbuild-analysis-cache.json` drift in working-tree checks and never stage it; maintainer decision: codemod-import-type check skipped because PR 02b is not merged (carried forward from Task 2).

### Task 4: The CI cache input and the three-OS bundle gate

- Steps 1–3 added the `deno-cache` input and its two cache-step conditions, replaced `test-bundle.yml` with the planned three-OS gate, and appended the cache documentation.
- Step 4 ran `git diff --check -- .github/workflows dev-docs/ci-deno-caching.md`: no whitespace error. `git diff --stat -- .github/workflows/actions/quarto-dev/action.yml` reported:
  ```text
   .github/workflows/actions/quarto-dev/action.yml | 8 ++++++++
   1 file changed, 8 insertions(+)
  ```
  The action diff contains only the `inputs:` block and two `if:` lines.
- Step 5 (Windows, measured) ran the bundle body in a subshell with `RUNNER_OS=Windows` and an empty `DENO_DIR` under `package/pkg-working/gate-tmp`. All six commands succeeded and all five `test -f` checks passed; trimmed group output:
  ```text
  ::group::check: quarto check
  [NotebookContext]: Starting Cleanup
  ::endgroup::
  ::group::html: quarto render tests/docs/callouts.qmd --to html
  Output created: callouts.html
  ::endgroup::
  ::group::website: quarto render tests/docs/website-image-base
  Output created: _site\index.html
  ::endgroup::
  ::group::ojs: quarto render tests/docs/ojs/test-ojs.qmd --to html
  Output created: test-ojs.html
  ::endgroup::
  ::group::mermaid: quarto render tests/docs/smoke-all/2026/02/12/mermaid-typst.qmd --to typst
  Output created: mermaid-typst.pdf
  ::endgroup::
  ::group::manuscript: quarto render tests/docs/manuscript/base
  Output created: _manuscript\index.html
  ::endgroup::
  gate_exit=0
  ```
  After restoring `src/quarto.ts`, `git status --short src/quarto.ts src/quarto1.ts` printed nothing. The dry-run clean listed only the render outputs; the forced clean removed them.
- Reviewer HIGH-1 follow-up added the dev-configuration save/restore steps around the unchanged transcribed build steps. On Windows, the configuration was copied aside and the Windows build-step body reran:
  ```text
  Cleaning config
  exit=0
  package/dist/config is absent after prepare-dist
  ```
  With the configuration removed by `prepare-dist`, `quarto.cmd run --dev tools/check-test-imports.ts` produced the required reconfiguration failure:
  ```text
  ERROR: Quarto requires reconfiguration to install Deno version v2.9.8. Please run `./configure.cmd` command.
  exit=1
  ```
  After the saved configuration was restored, both `quarto run --dev` check steps passed:
  ```text
  OK: no external module specifiers in package/pkg-working/bin/quarto.js
  exit=0
  OK: every remote module the tests reach is in the locked graph (732 remote modules, 371 test files)
  exit=0
  ```
  `git diff --check -- .github/workflows` reported no whitespace error.
- Outstanding steps: Task 5, then the maintainer-gated three-OS CI work in Task 6.
- Deviations: maintainer decision: verify the post-build reconfiguration failure and recovery on Windows; save/restore of package/dist/config around prepare-dist added (maintainer decision, reviewer HIGH-1).

### Task 5: The dependency guide

- Step 1 replaced everything before `## The Deno lockfile` with the planned dependency workflow and CI-check documentation; that heading and the rest of the guide are unchanged.
- Step 2 ran `git grep -n -e 'FIXME' -e 'update-lock.sh' -e 'QUARTO_DENO_LOCK' -- dev-docs/add-typescript-dependency.md dev-docs/ci-deno-caching.md`: no matching lines (`exit=1`, the expected no-match result). `git diff --check -- dev-docs/add-typescript-dependency.md` printed nothing. No code files changed, so no formatting or import-type codemod applied.
- Outstanding steps: Task 6 Steps 1–2 are maintainer push and draft-PR steps; Steps 3–6 read and, if needed, fix the three-OS results after that; Step 7 is the maintainer ready step after wrap-up.
- Deviations: maintainer decision: treat the Task 4 checkbox check as a known false failure because its awk stops at `## Configuring without the cache` inside Step 3's code block; all six Task 4 boxes are ticked.

### Wrap-up

- Local review of the branch found three inaccuracies, fixed in one commit:
  - `download.bat` fell back to `package\dist\bin\tools\deno` when `QUARTO_DENO` is unset. `configure.cmd` installs `tools\x86_64\deno.exe`, so the standalone `download.bat --update-lock` that the guide documents failed with exit 1. It now falls back to the installed path.
  - The guide now says that `prepare-dist` deletes `package/dist/config` before the local bundle scan, and that building the release bundle (not running it) is what fails on a stale `deno.lock`.
  - The step-0 drift and gate lines above were corrected.
- Stale `deno_std.lock`, measured on a scratch copy with one `packages.jsr` entry removed: `deno cache --frozen`, the command `download.bat` runs, exits 1 and leaves the lock unchanged; `--frozen=false` exits 0 and repairs it.
- After merging `upstream/main` (which carries this plan's Task 3 correction from #15505), `unlockedImports()` checks the code and the declaration target of each dependency, as Step 2 now shows. A new unit case with both targets set failed before the change (actual `[]`, expected the unpinned `.d.ts`) and passes after it. The three unit files report `ok | 57 passed | 0 failed`. `check-test-imports` reports `OK: ... (732 remote modules, 372 test files)`, the same count of remote modules as before: today's graphs have no dependency whose declaration target differs from its code target.

### Task 6: CI on three OSes

- Round 1, head `12856f380` (run 48815855663): `Bundle Test` green on ubuntu-latest, macos-latest and windows-latest.
- Round 2, head `41f83eec6` (run 48818784057, two attempts): ubuntu-latest and macos-latest green; windows-latest failed both times at the mermaid render with `ERROR: Timed out waiting for headless Chrome on port 9222 (The signal has been aborted)`, while Chrome reported `DevTools listening on ws://127.0.0.1:9222/...`. Nothing between the two heads touches the Windows Chrome path; the runner image moved from `windows-2025-vs2026` 20261129.326 to 20261207.335, which updates the system Chrome from 158.0.8127.89 to 158.0.8127.108. The Windows smoke buckets of the same PR pass on the same image: `test-smokes.yml` installs `chrome-headless-shell` first, while `Bundle Test` fell back to the system Chrome.
- Step 4, round 2: no rule matches exactly. A browser was found, but the system Chrome never became ready. The fix is the remedy of the rule "A render fails because no browser is found (the mermaid leg)": the workflow now runs `quarto install chrome-headless-shell --no-prompt` before "Run the bundle from an empty DENO_DIR". `detectBrowser()` (`src/core/puppeteer.ts`) prefers that install over the system Chrome. The system-Chrome readiness timeout itself is tracked outside this PR.
- Round 3, head `083d1dfeb` (run 48829127948): `Bundle Test` success on the three OSes. Job durations from `startedAt`/`completedAt`: ubuntu-latest 2m47s, macos-latest 5m01s, windows-latest 5m35s. In each `bundle-logs-<os>` artifact, `mermaid.log` shows `[CHROMIUM] Using Chrome Headless Shell installed by Quarto`.
- Step 3 on `083d1dfeb`: every job that uses the `quarto-dev` action passed it (39 of the 40 smoke-bucket jobs, the two feature-format jobs, Performance Check `test-bundle`, the three `Test quarto-latexmk` jobs, `runtime-boundary`, and the three `Bundle Test` legs). The job logs sampled on ubuntu, windows and macOS show the "Basic dev mode sanity check" ending with `conclusion=success`. One exception: smoke bucket 12 on ubuntu-latest (run 48829127924) failed at "Install R from rproj.lock" (`rig add 4.6`, a download error from cdn.posit.co) before the `quarto-dev` step, so it is unrelated to this branch. That job needs a rerun.
- Final head `52cb908e2` (plan log only): all 54 PR checks green, smoke bucket 12 on ubuntu-latest included. Every job that uses the `quarto-dev` action passed it, and the sampled logs show the sanity check ending with `conclusion=success`. `Bundle Test` run 49274321195: ubuntu-latest 2m44s, macos-latest 4m29s, windows-latest 3m24s, and each `mermaid.log` shows Chrome Headless Shell installed by Quarto. Step 7 done on 2026-12-14; merged as #15509 (`adcd28293`).
