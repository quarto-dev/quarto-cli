# PR HL: Test harness leak repair and Deno test sanitizers on by default

> **For agentic workers:** execute this plan task by task as `AGENTS.md` says; any agent tool will do (superpowers:subagent-driven-development and superpowers:executing-plans are two options, neither is required).
> Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the test harness leave no timer and no open file behind, then turn Deno's three test sanitizers on by default, so that "no sanitizer failures" in later plans is a real check.
**Phase:** 1 (standalone PR, decided 2026-11-17).
**Depends on:** PR 02 (ratchet, `tests/asserts.ts`). Uses `exec`/`execPath` of `src/deno_ral/process.ts` (PR 08, merged).
**Unblocks:** PR 15, 16, 23, 31.
**Branch:** `rt/HL-test-harness-leak-repair`.
**Suggested executor:** Sonnet. The two fixes are a few lines each; the judgement is in Task 4's triage, which has written rules.
**Size:** S (8 files before triage: 2 modified, 3 created, 3 direct `Deno.test` callers; Task 4 may add opt-outs in a few more).
**Ships on:** Deno; the existing test suite must stay green on Linux, macOS and Windows.

## Ready to launch

Prepared 2026-12-16 on `main` 05a0dc9 (Deno v2.9.8 from `configuration`), in a Linux container without the dev build: Deno 2.9.8 was run alone, so the checks that need the harness are under "Not verified".

- Dependencies merged: PR 02 (README row `merged`), PR 08 (#15435, for `exec`/`execPath`). No open choice gates this plan; its own "Decisions needed" 1 (rule D) is asked only if Task 4 meets that case.
- `OPEN-DECISIONS.md`: applicable rows folded as of 05a0dc9. 2 rows folded and retired: "PR HL Task 4 Step 2, rule D's row" (into Task 4 Step 2 rule D, the acceptance criteria and the review checklist) and "PR HL Task 4 Step 1, leaks without a trace" (into Task 4 Step 1). Left in place for the other plans: "PRs 15, 16, 23 and 31, sanitizer checks" (rule D edits it; it asks nothing else of this plan), "PR 20b, … `destroy()` and order", "PR 23 Task 1, `registerTest` sanitizer defaults", "PR 31, two statements about Deno". "Any plan" rows: preflight (done); `--allow-import` (already in both `deno check` commands); ratchet replacement keys (not applicable: the plan adds none); "after PR 02b" (not applicable while PR 02b is unmerged, and no code block has a type-only import; if PR 02b merges first, run `quarto run --dev tools/codemod-import-type.ts --check` on the changed files before each commit). "Phase 1 plans, …, release correction": not applicable, the plan names no Quarto version and has no changelog entry.
- Preflight: 0 blocking, 0 warnings, 4 info: the three files Task 1 creates, and `tests/harness.ts`, which PR 23 creates and this plan only names as out of scope. 9 rows listed, all accounted for in the line above.
- Verified against `main`:
  - `tests/test.ts`: `unitTest`'s `verify` holds the `limit`/`setTimeout`/`Promise.race` lines exactly as Task 2 Step 1 replaces them (`:297-311`); `AssertionError` is already imported; the three `test.context.sanitize?.…` reads have no default (`:542-544`) and feed `sanitizeExit`, `sanitizeOps`, `sanitizeResources` of the one `Deno.test(args)` call; `mergeTestContexts` merges the three with `??`.
  - `src/core/log.ts`: `LogFileHandler extends FileHandler` builds and sets up the inner `this.logger`, overrides `flush`, `format` and `log`, not `destroy`; it is constructed in one place (`initializeLogger`) and `cleanupLogger` awaits `handler.destroy()` on the registered handlers.
  - `@std/log`: `src/import_map.json` pins 0.224.0 (what the tests and `deno check` load); `src/dev_import_map.json` maps `log/file-handler` to the vendored 0.224.7 (what the dev build runs). `FileHandler.setup()` and `destroy()` open and close the file the same way in both.
  - Direct `Deno.test` callers under `tests/` (outside `tests/docs`): the three the plan names, in the forms Task 3 Step 2 describes. `tests/run-tests-agent-flag.test.sh` writes a throwaway `Deno.test` file to a temp directory for a reporter check; it is not a caller to edit.
  - The only `sanitize` option in `tests/` is `install.test.ts` (`resources: false`). The three `timeout` values (300000, 180000, 240000) are as the Context says.
  - Task 1's child arguments are those of `runFixture` in `tests/unit/harness-failure-reporting.test.ts` plus `--trace-leaks`; `exec`/`execPath` (`src/deno_ral/process.ts`), `stripAnsi` (`src/tools/github.ts`), `fromFileUrl` (`src/deno_ral/path.ts`) and `tests/test-conf.json` exist with the shapes the block uses.
  - `tests/run-tests.sh` passes `${QUARTO_DENO_EXTRA_OPTIONS}` to `deno test`; `tests/run-tests.ps1:241` reads the PowerShell variable `$QUARTO_DENO_EXTRA_OPTIONS` (Task 4 Step 1).
  - Every test file named in Task 2 Step 4, Task 3 Step 3 and Verification exists, `tests/docs/minimal.qmd` included.
  - Baseline (`tools/runtime-boundary-baseline.json`, after #15518): `src` 86 / 7, `tests` 776 / 173.
  - `deno fmt --check`: `tests/test.ts` is clean on `main`; `src/core/log.ts` is not (two `formatter:` lines), so Task 2 Step 5 formats nothing in it.
- Code blocks tried (Deno 2.9.8, Linux, scratch worktree discarded):
  - Sanitizer behaviour, with bare `Deno.test` files: a test with no sanitizer option passes with a leaked `setInterval`; the same leak fails with all three flags on, with `sanitizeResources` alone and with `sanitizeOps` alone, each with a trace under `--trace-leaks`.
  - File leak, with a class shaped like `LogFileHandler` on `@std/log` 0.224.0 and on 0.224.7: destroying the outer handler alone reports "A file was opened during the test, but not closed during the test" with no trace; with Task 2 Step 2's `destroy()` override the test passes. The override type-checks against both versions.
  - Task 2 Step 1's block, copied into a standalone function: it type-checks, leaves no timer when the body resolves or rejects, and still rejects with the unchanged message when the limit passes.
  - Tasks 1 to 3 Step 1 applied to the tree: `tools/check-runtime-boundary.ts` reports no change in any scope (`src` 86 / 7, `tests` 776 / 173); the three new files contain no `Deno.`; `deno fmt --check` passes on the edited `tests/test.ts` and on the three new files.
- Maintainer steps: Task 3 Step 6 (push), Task 3 Step 7 (draft PR), Task 4 Step 4 (push), Task 4 Step 5 (macOS run), Task 4 Step 7 (push), Task 4 Step 8 (`gh pr ready`).
- Tests to run, in order: `unit/harness-leaks.test.ts` (red after Task 1, 1 of 2 after Task 2, green after Task 3); `unit/harness-failure-reporting.test.ts` and `smoke/logging/log-level-and-formats.test.ts` (Task 2 Step 4, before and after); every `unit/**/*.test.ts`, then the six smoke files of Task 3 Step 3.
- Not verified (the container cannot download from `deno.land` or `cdn.skypack.dev`, so nothing that loads `tests/test.ts` or `src/quarto.ts` ran):
  - `deno check` of the three new files and of `quarto.ts` with the changes. Task 1 Step 2 and Task 2 Step 4 run them; the executor fixes a type error in the block and records it in the Execution log.
  - `unit/harness-leaks.test.ts` through the harness, so the two leaks of the real `unitTest` and `LogFileHandler` were not re-observed here (they were on Windows on 2026-12-10, see Context). Task 1 Step 2 is that measurement.
  - The Task 2 Step 4 results on `main`, the tally of Task 3 Step 3 and the number of tests that fail once the default is on: executor, then CI.
  - Leak reports on macOS: maintainer (Task 4 Step 5).

## Spec

### Context

`OPEN-DECISIONS.md` (row "PRs 15, 16, 23 and 31, sanitizer checks") records that Deno 2.9 turns test sanitizers off by default, that `tests/test.ts` does not turn them on, and that turning them on fails every test because the harness leaks a timer and an open file.
`configuration` pins `DENO=v2.9.8`.
Plans 15 and 16 have review items that rely on the sanitizers ("no Deno resource-sanitizer failures", "no sanitizer opt-outs"); PR 23 must carry the three flags through `tests/harness.ts`; PR 31's "Leak guarantees" map them onto Node.

Verified by reading the code (`main` at `9230683`, read again on `05a0dc9`):

- Timer. In `tests/test.ts`, `unitTest` builds `const limit = context?.timeout ?? 120000;` and a `setTimeout(..., limit)` inside `new Promise`, then `await Promise.race([ver(), timeout]);`. The timer id is never kept and never cleared. `timeout` comes from `TestContext.timeout` ("For unitTest, the time the test body may run; defaults to 120000"), set to 300000 by `tests/smoke/jupyter/daemon.test.ts`, 180000 by `tests/smoke/preview/preview-reload.test.ts` and 240000 by `preview-project-reload.test.ts`.
- Sanitizer flags. `test()` reads `test.context.sanitize?.resources`, `?.ops`, `?.exit` and passes them as `sanitizeResources`, `sanitizeOps`, `sanitizeExit` of the `Deno.TestDefinition`; they are `undefined` unless a test sets them. The only test that sets one is `tests/smoke/extensions/install.test.ts` (`sanitize: { resources: false }`). `mergeTestContexts` merges the three with `??`.
- Log file, by reading (to be proved in Task 1). `LogFileHandler` in `src/core/log.ts` `extends FileHandler` and its constructor also runs `this.logger = new FileHandler(levelName, options); this.logger.setup();`. It overrides `flush`, `format` and `log`, not `destroy`. `@std/log` 0.224.0 (`src/import_map.json`; the dev build's vendored 0.224.7 does the same) `FileHandler.setup()` is `this._file = Deno.openSync(...)` plus `addEventListener("unload", ...)`, and `destroy()` is `this.flush(); this._file?.close(); this._file = undefined; removeEventListener(...)`. `cleanupLogger()` calls `handler.destroy()` on the registered handlers only, so the inner `this.logger` file stays open until the process ends. The harness creates one per test: `initializeLogger({ log: logTarget, ... })` in `test()`.
- `flushLoggers(handlers)` runs after `cleanupLogOnce()` in `test()`. `FileHandler.flush()` starts with `if (this._pointer > 0 && this._file)`, so flushing a destroyed handler is a no-op; no reordering is needed.
- Direct `Deno.test` callers that bypass the harness: `tests/smoke/create/create.test.ts` (`Deno.test(name, async (t) => ...)`), `tests/smoke/logging/log-level-and-formats.test.ts` and `tests/integration/playwright-tests.test.ts` (object form). Outside `tests/`: `tools/codemod/codemod-deno-ral.test.ts` and two files under `src/resources/extension-subtrees/julia-engine/tests/`.
- Ratchet. `countText` in `tools/check-runtime-boundary.ts` counts every `Deno.` in a file's text, comments included; the `tests` scope excludes only `tests/docs` and `tests/asserts.ts`. Committed baseline after #15518: `tests` 776 `Deno.*` calls, 173 std-import files; `src` 86 and 7.
- CI. `.github/workflows/test-smokes-parallel.yml` runs on every pull request that touches `tests/` or `src/`; `test-smokes.yml` defaults to `["ubuntu-latest", "windows-latest"]`. macOS has no per-PR job.

Measured on Windows on 2026-12-10 (Deno 2.9.8, `main` at `9230683`, Task 1's clean fixture run with Task 1's child arguments and the environment `run-tests` sets):

- `sanitize: { resources: true, ops: true, exit: true }` turns the sanitizers on; a test without `sanitize` passes (default off).
- The report names two leaks: "A file was opened during the test, but not closed during the test" with no stack trace even under `--trace-leaks`, and "A timer was started in this test, but never completed" with a trace through `verify` in `tests/test.ts`.
- Overriding `LogFileHandler.prototype.destroy` as Task 2 step 2 does removes the file leak and leaves the timer: the file is the inner handler's.
- A leaked timer fails a `Deno.test` when either `sanitizeResources` or `sanitizeOps` is on; only both off lets it pass.

Measured on Linux on 2026-12-16 (Deno 2.9.8, bare `Deno.test` files, not the harness): the default is off; a leaked timer fails with either flag and has a trace under `--trace-leaks`; an inner `FileHandler` left open is reported as a file leak with no trace, and the `destroy()` override of Task 2 removes it.

Not verified (each is a measuring step): the harness's own leak reports on Linux and macOS; how many existing tests fail once the default is on.

### Scope

In: the `unitTest` timer; `LogFileHandler.destroy()`; sanitizers on by default in `test()` with the per-test `sanitize` opt-out unchanged; explicit flags on the three direct `Deno.test` callers under `tests/`; triage of the tests that then fail.

Out:
- `tests/harness.ts` and converting the direct callers to it (PR 23); anything on Node (PR 31).
- `tools/codemod/codemod-deno-ral.test.ts` (not run by `run-tests`) and the julia-engine subtree (maintained upstream).
- Fixing a leak whose origin is in `src/` other than `LogFileHandler` (Task 4 records it and opts out).
- Replacing `FileHandler` (PR 20b) and the `Deno.consoleSize()` edit in `src/core/log.ts` (PR 19).
- Changelog: no user-visible change (tests, plus an internal handle closed at logger cleanup).

Ordering: land before PR 20b, which replaces the `FileHandler` import in `src/core/log.ts`; 20b then keeps the `destroy()` override. PR 19 edits another function of the same file (`Deno.consoleSize()`); whichever lands second rebases, with no semantic conflict.

### Interfaces

No signature changes. Behaviour changes:

- `unitTest`: the timeout timer is cleared when the body settles.
- `LogFileHandler.destroy()` (new override): destroys the inner handler, then the outer one.
- `test()`: `sanitize.resources`, `.ops`, `.exit` left `undefined` now mean `true`; `false` still opts out.

### Files

- Modify: `tests/test.ts` (`unitTest`, `test()`), `src/core/log.ts` (`LogFileHandler`).
- Create: `tests/unit/harness-leaks.test.ts`, `tests/unit/harness-leaks-clean-fixture.ts`, `tests/unit/harness-leaks-leaky-fixture.ts`.
- Modify: `tests/smoke/create/create.test.ts`, `tests/smoke/logging/log-level-and-formats.test.ts`, `tests/integration/playwright-tests.test.ts` (explicit flags).
- Task 4: test files that need a fix or an opt-out.

### Acceptance criteria

- `unit/harness-leaks.test.ts` passes: 2 passed, 0 failed.
- `rg -n 'sanitize(Resources|Ops|Exit)' tests/test.ts` shows the three `?? true` defaults (under Task 4 rule D: `exit` `?? true`, `resources` and `ops` as rule D states, with the `OPEN-DECISIONS.md` row edited as rule D says).
- Every sanitizer opt-out in `tests/` has a comment naming the surviving resource and a row in the Execution log. The existing `install.test.ts` opt-out follows the exception in Task 4.
- The pull request's `test-smokes-parallel.yml` run is green on Linux and Windows; the macOS run of Task 4 is recorded.
- Ratchet: no count rises (expected delta 0 in every scope).

## Plan

Commands are written for POSIX; on Windows (PowerShell 7) use `$env:QUARTO_TESTS_NO_CONFIG="true"; .\run-tests.ps1 --agent <files>` from `tests`, `package\dist\bin\tools\x86_64\deno.exe` and `package\dist\bin\quarto.cmd` (Apple Silicon: `package/dist/bin/tools/aarch64/deno`).
Keep captured output inside the worktree's Execution log, never in a temp directory.
Stage by path; never `git add -A`.
Do not write `Deno.` in any new file, comments included: the ratchet counts it.

### Task 1: Prove the two leaks (red test)

**Files:** the three new files.

- [x] **Step 1: Write the fixtures and the test**

`tests/unit/harness-leaks-clean-fixture.ts`:

```ts
/*
 * harness-leaks-clean-fixture.ts
 *
 * Fixture for harness-leaks.test.ts: every test here must pass. The name does
 * not match *.test.ts, so normal test discovery skips it.
 *
 * Copyright (C) 2026 Posit Software, PBC
 */
import { unitTest } from "../test.ts";

// deno-lint-ignore require-await
unitTest("fixture clean, sanitizers requested", async () => {}, {
  sanitize: { resources: true, ops: true, exit: true },
});

// deno-lint-ignore require-await
unitTest("fixture clean, no sanitize option", async () => {});

// Last in the file, so the interval cannot be attributed to another test.
// Either sanitizer catches this timer leak, so the fixture opts out of both.
// deno-lint-ignore require-await
unitTest("fixture leaks a timer, opted out", async () => {
  setInterval(() => {}, 1000);
}, { sanitize: { resources: false, ops: false } });
```

`tests/unit/harness-leaks-leaky-fixture.ts` (same header, its sentence reading "the test here must fail"):

```ts
import { unitTest } from "../test.ts";

// deno-lint-ignore require-await
unitTest("fixture leaks a timer", async () => {
  setInterval(() => {}, 1000);
});
```

`tests/unit/harness-leaks.test.ts`:

```ts
/*
 * harness-leaks.test.ts
 *
 * Runs each fixture in a child process. Checks that clean tests pass,
 * leaking a timer fails a test by default, and opting out of both timer
 * checks lets that test pass.
 *
 * Copyright (C) 2026 Posit Software, PBC
 */
import { unitTest } from "../test.ts";
import { assertEquals } from "../asserts.ts";
import { dirname, fromFileUrl, join } from "../../src/deno_ral/path.ts";
import { exec, execPath } from "../../src/deno_ral/process.ts";
import { stripAnsi } from "../../src/tools/github.ts";

async function runLeakFixture(fixture: string) {
  const tests = dirname(dirname(fromFileUrl(import.meta.url)));
  const out = await exec(execPath(), {
    args: [
      "test",
      "--config",
      "test-conf.json",
      "--no-lock",
      "--allow-all",
      "--unstable-kv",
      "--unstable-ffi",
      "--no-check",
      "--trace-leaks",
      "--v8-flags=--enable-experimental-regexp-engine",
      `--importmap=${join(dirname(tests), "src", "import_map.json")}`,
      fixture,
    ],
    cwd: tests,
    // An empty GITHUB_ACTIONS keeps the fixture out of the step summary.
    env: { NO_COLOR: "1", GITHUB_ACTIONS: "" },
  });
  const decoder = new TextDecoder();
  return {
    code: out.code,
    output: stripAnsi(decoder.decode(out.stdout) + decoder.decode(out.stderr)),
  };
}

unitTest(
  "harness-leaks - clean tests pass with sanitizers on; an opted-out leak passes",
  async () => {
    const run = await runLeakFixture("unit/harness-leaks-clean-fixture.ts");
    assertEquals(run.code, 0, run.output);
  },
);

unitTest(
  "harness-leaks - a leaked timer fails a test that sets no sanitize option",
  async () => {
    const run = await runLeakFixture("unit/harness-leaks-leaky-fixture.ts");
    assertEquals(run.code, 1, run.output);
  },
);
```

(`runFixture` in `tests/unit/harness-failure-reporting.test.ts` is not reused: it is private to that file, forces the GitHub Actions environment and reads a step summary.)

- [x] **Step 2: Run it and read the leak report**

Run: `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh unit/harness-leaks.test.ts` (no `--agent`: the report is the evidence).
Expected: both harness tests fail. In the first, the child output shows two leaks from `fixture clean, sanitizers requested`. In the second, the leaky child fixture exits `0`, but the harness test expects `1` because it checks that sanitizers are on by default. Copy the leak report verbatim into the Execution log, then check it against this table:

| Reported | Expected trace | Fix |
|---|---|---|
| a timer started and not completed | a frame in `tests/test.ts` inside `unitTest` | Task 2 step 1 |
| a file opened and not closed | none: Deno 2.9.8 prints no trace for it (measured on Windows and Linux, see Context) | Task 2 step 2 |

Fallbacks, in this order:
1. The child rejects `--trace-leaks`: remove that argument, rerun, and identify the file leak in Task 2 by applying step 2 alone and rerunning.
2. `fixture clean, sanitizers requested` passes: the flags do not turn the sanitizers on. Run `deno test --help`, look for a sanitizer option, record it, and stop: write a row in `OPEN-DECISIONS.md` naming PR HL. Do not continue.
3. The file leak is still reported after Task 2 step 2 (Task 2 step 3), or a file trace names a place other than the `LogFileHandler` constructor: fix the place the trace names if it is in `tests/test.ts`, `tests/quarto-cmd.ts` or `src/core/log.ts` and the fix is a close in an existing cleanup path; otherwise stop with an `OPEN-DECISIONS.md` row quoting the leak report and any trace. Skip Task 2 step 2 if the inner handler is not the source.
4. More than two leaks are reported: treat each extra one by rule 3.

- [x] **Step 3: Commit (red)**

```bash
git add tests/unit/harness-leaks.test.ts tests/unit/harness-leaks-clean-fixture.ts tests/unit/harness-leaks-leaky-fixture.ts dev-docs/runtime-migration/HL-test-harness-leak-repair.md
git commit -m "tests: fixture proving the harness leaks a timer and a log file under sanitizers"
```

### Task 2: Clear the timer, close the inner log handle

**Files:** `tests/test.ts`, `src/core/log.ts`.

- [x] **Step 1: `unitTest`** Replace the body of the `verify` function with:

```ts
          const limit = context?.timeout ?? 120000;
          let timer: ReturnType<typeof setTimeout> | undefined;
          const timeout = new Promise<never>((_resolve, reject) => {
            timer = setTimeout(
              () =>
                reject(
                  new AssertionError(
                    `timed out after ${
                      limit / 1000
                    } s. Something may be wrong with verify function in the test '${name}'.`,
                  ),
                ),
              limit,
            );
          });
          try {
            await Promise.race([ver(), timeout]);
          } finally {
            clearTimeout(timer);
          }
```

- [x] **Step 2: `LogFileHandler`** Add after its `flush()` override:

```ts
  override destroy(): void {
    this.logger.destroy();
    super.destroy();
  }
```

- [x] **Step 3: Run** `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh unit/harness-leaks.test.ts`. Expected: the first harness test passes. The second still fails: its child exits `0`, but the test expects `1`. If the first still fails, read the report and apply Task 1's fallback 3.
- [x] **Step 4: Check the callers** `./run-tests.sh --agent unit/harness-failure-reporting.test.ts smoke/logging/log-level-and-formats.test.ts` → same result as on `main` (record both). `cd src && ../package/dist/bin/tools/x86_64/deno check --allow-import --unstable-kv --import-map=import_map.json quarto.ts` → exit 0.
- [x] **Step 5: Format and commit** Run `package/dist/bin/tools/x86_64/deno fmt --check tests/test.ts src/core/log.ts` first; format a file only if it was clean on `main` (otherwise format nothing in it and say so in the log). On `05a0dc9`, `tests/test.ts` is clean and `src/core/log.ts` is not (two `formatter:` lines that this task does not touch): expect to format `tests/test.ts` only. Then `package/dist/bin/tools/x86_64/deno fmt tests/unit/harness-leaks.test.ts tests/unit/harness-leaks-clean-fixture.ts tests/unit/harness-leaks-leaky-fixture.ts`.

```bash
git add tests/test.ts src/core/log.ts tests/unit/harness-leaks.test.ts tests/unit/harness-leaks-clean-fixture.ts tests/unit/harness-leaks-leaky-fixture.ts dev-docs/runtime-migration/HL-test-harness-leak-repair.md
git commit -m "tests: clear the unitTest timeout timer; close LogFileHandler's inner file on destroy"
```

### Task 3: Sanitizers on by default

**Files:** `tests/test.ts`, the three direct callers.

- [x] **Step 1: `test()`** Change the three reads to `test.context.sanitize?.resources ?? true`, `?.ops ?? true`, `?.exit ?? true`.
- [x] **Step 2: Direct callers** In `log-level-and-formats.test.ts` and `playwright-tests.test.ts`, add `sanitizeResources: true, sanitizeOps: true, sanitizeExit: true` to the definition object. In `create.test.ts`, change `Deno.test(name, async (t) => {...})` to the object form `{ name, sanitizeResources: true, sanitizeOps: true, sanitizeExit: true, fn: async (t) => {...} }`. The number of `Deno.` occurrences stays the same in each file.
- [x] **Step 3: Run** `./run-tests.sh unit/harness-leaks.test.ts` → `ok | 2 passed | 0 failed`. Then every unit test file (POSIX: `./run-tests.sh --agent $(find unit -name '*.test.ts')`; PowerShell: `$files = @(Get-ChildItem unit -Recurse -Filter *.test.ts | Resolve-Path -Relative)`, then `& .\run-tests.ps1 --agent $files`; an inline pipeline in the `run-tests.ps1` call is split at `|` by the script's own argument parsing and falls back to the full suite) and `smoke/create/create.test.ts smoke/logging/log-level-and-formats.test.ts smoke/extensions/install.test.ts smoke/preview/preview-reload.test.ts smoke/preview/preview-project-reload.test.ts smoke/jupyter/daemon.test.ts`. Record the tally and every failing test with its leak report. Do not fix anything in this step.
- [x] **Step 4: Ratchet** `package/dist/bin/quarto run --dev tools/check-runtime-boundary.ts` → passes with the committed baseline (`tests` 776 / 173, `src` 86 / 7, or the values on the `main` the branch was cut from). A rise means a new file or edit wrote `Deno.`: remove it, do not accept the increase.
- [x] **Step 5: Commit** `git add tests/test.ts tests/smoke/create/create.test.ts tests/smoke/logging/log-level-and-formats.test.ts tests/integration/playwright-tests.test.ts dev-docs/runtime-migration/HL-test-harness-leak-repair.md` and `git commit -m "tests: enable the Deno test sanitizers by default"`.
- [x] **Step 6 (maintainer): Push** `git push upstream rt/HL-test-harness-leak-repair`.
- [x] **Step 7 (maintainer): Open the draft PR** `gh pr create --draft --base main --title "tests: harness leak repair, sanitizers on by default"`. The pull request starts `test-smokes-parallel.yml` on Linux and Windows; no `gh workflow run` is needed.

### Task 4: Triage on the three OSes (at most two rounds)

**Files:** the failing test files; `tests/test.ts` only under rule D.

- [x] **Step 1: List the failures** From Task 3 step 3 and the pull request's run, build a table in the Execution log: test file, OS, reported resource or op, first trace frame outside Deno and `@std`. Group rows with the same resource and frame into clusters. Read the leak reports from the job logs (`gh api repos/quarto-dev/quarto-cli/actions/jobs/<job-id>/logs`), not the step summary: Deno reports a leak after the harness's `fn` has returned, outside the code that writes summary rows (inferred from where the report points: the `Deno.test` call in `tests/test.ts`).
  The CI runs do not pass `--trace-leaks`, and a file leak has no trace even with it (Context). For a report without a frame, rerun that test file locally with the flag: `QUARTO_DENO_EXTRA_OPTIONS=--trace-leaks ./run-tests.sh <file>` on POSIX; on Windows set the PowerShell variable `$QUARTO_DENO_EXTRA_OPTIONS = "--trace-leaks"` in the session that runs `.\run-tests.ps1 <file>` (the script reads that variable, not `$env:QUARTO_DENO_EXTRA_OPTIONS`). If it still has no frame, record the origin as `unknown` and cluster by the reported resource or op, listing the test files of each cluster; such a cluster of at most 10 files goes under rule C, a larger one under rule D.
- [x] **Step 2: Decide per cluster**
  - A. Frame in the harness (`tests/test.ts`, `tests/quarto-cmd.ts`, `tests/utils.ts`, `tests/verify.ts`): fix it there; never opt out.
  - B. Frame in a test file, and the fix is closing or awaiting what the test itself opened (a `close()`, an awaited status, a `clearTimeout`): fix the test.
  - C. Anything else in at most 10 test files (a leak inside `src/` reached in-process, a third-party library, an OS-specific handle): add `sanitize: { resources: false }` or `{ ops: false }` (only the flag that fails; a leaked timer fails both, so it takes `{ resources: false, ops: false }`) with a comment stating the resource and why the test cannot close it, and a row in the Execution log. `sanitize: { exit: false }` needs the call site of the exit in its comment.
  - D. If one `src/` leak cluster (or one cluster of unknown origin, Step 1) affects more than 10 test files, stop and ask the maintainer to make the choice in "Decisions needed". If the maintainer chooses rule D, do not add per-file opt-outs. In `test()`, default `resources` and `ops` to `test.type !== "smoke"` instead of `true` (an explicit `sanitize` still wins, `exit` stays `true`), state the cluster in a comment there, and edit the `OPEN-DECISIONS.md` row "PRs 15, 16, 23 and 31, sanitizer checks" (do not add a row: the lookup command of that file would not find one whose first column starts with `HL`, and PRs 15 and 16 would still read the three `?? true` defaults there). In that row: add the cluster table; state the defaults `tests/test.ts` then has (`exit` `?? true`; `resources` and `ops` `test.type !== "smoke"`); say that unit tests, which PRs 15, 16 and 31 rely on, keep all three sanitizers; say what replaces the `?? true` check of PR 23's `registerTest`, which has no test type to carry this default; and add `HL` to the first column after the numbers ("PRs 15, 16, 23, 31 and HL, sanitizer checks").
  - The two preview tests (`OPEN-DECISIONS.md`, row "PRs 15, 16, 23 and 31, sanitizer checks"): both close their WebSocket and await `stopPreview` in a `finally`. If either fails, name the resource that survives that cleanup in the log before choosing B or C.
  - Keep the existing `resources: false` in `install.test.ts`. If a rerun without the flag identifies the resource, name it in a comment and log the result. If no rerun was made, record `not re-measured`. If the rerun did not identify the resource, record that result instead.
- [x] **Step 3: Run the touched files, format them, commit** `git add <each touched file> dev-docs/runtime-migration/HL-test-harness-leak-repair.md` and `git commit -m "tests: fix or opt out the tests that leak under sanitizers"`.
- [x] **Step 4 (maintainer): Push** `git push upstream rt/HL-test-harness-leak-repair`.
- [ ] **Step 5 (maintainer): macOS run** On macOS, run Task 3 step 3's commands and paste the tally and any leak report into the PR.
- [ ] **Step 6: Second round** Repeat steps 1 to 3 once for what the new run and the macOS run report. A failure left after this round gets rule C or D; a test is never skipped or ignored to get green.
- [ ] **Step 7 (maintainer): Push** the second-round commit, if there is one.
- [ ] **Step 8 (maintainer): Mark ready** `gh pr ready` after the wrap-up session.

## Verification

- `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent unit/harness-leaks.test.ts unit/harness-failure-reporting.test.ts` → all pass.
- Task 3 step 3's commands → no failure.
- `package/dist/bin/quarto run --dev tools/check-runtime-boundary.ts` → no count above the baseline.
- `cd src && ../package/dist/bin/tools/x86_64/deno check --allow-import --unstable-kv --import-map=import_map.json quarto.ts` → exit 0.
- `package/dist/bin/quarto render tests/docs/minimal.qmd --log hl-check.log` → exit 0 and a non-empty `hl-check.log`; delete both outputs afterwards.
- The pull request's `test-smokes-parallel.yml` run is green.
- The whole-branch checks of `AGENTS.md` "Coordinator: step 0, wrap-up, closeout".

## Review checklist

- [ ] The timer is cleared in a `finally`, whatever `limit` is; the timeout message is unchanged.
- [ ] `LogFileHandler.destroy()` destroys the inner handler first; nothing else in `src/core/log.ts` changed.
- [ ] `false` still opts out for each of the three flags, through `mergeTestContexts` too.
- [ ] Every opt-out names its resource in a comment and in the Execution log, except as specified for `install.test.ts` in Task 4. No opt-out was added for a harness leak. Rule D, if used, has edited the `OPEN-DECISIONS.md` row "PRs 15, 16, 23 and 31, sanitizer checks" as Task 4 says.
- [ ] The Execution log quotes the leak report of Task 1 step 2.
- [ ] No new helper duplicates an existing one (`tests/utils.ts`, `tests/verify.ts`, `tests/unit/**/utils.ts`, `src/`); a helper needed by two new test files lives in one shared file.
- [ ] No code outside `src/deno_ral/` reaches `Deno` indirectly (through `globalThis`, `self` or `window`, by destructuring, or through an alias such as `const d = Deno`) to stay out of the ratchet count; a needed `Deno.` access is written as such and the baseline increase is accepted.
- [ ] Comments in `src/` and `tests/` state the current reason only: no plan or PR numbers ("until PR 25"), no description of what a later PR will change.

## Risks and rollback

- Many smoke tests leak through in-process Quarto: rule D bounds the work; unit tests, which PRs 15, 16 and 31 rely on, keep the sanitizers.
- `destroy()` now closes a second handle at logger cleanup in the CLI: a write after cleanup to the log file is dropped by `flush()`'s `this._file` guard, as it already is for the outer handler. The manual render in Verification covers `--log`.
- A sanitizer failure that appears on one OS only: CI on that OS is the evidence (`AGENTS.md` "Rules for every executor session").
- Rollback: revert the Task 3 commit to turn the default off again; the Task 2 fixes are independent and can stay.

## Decisions needed

1. If a single leak cluster (in `src/`, or of unknown origin) affects more than 10 test files, the maintainer chooses whether to apply rule D or fix the leak in this PR. Recommendation: apply rule D and record the leak for a follow-up. Fixing it here is outside this plan's scope, and four plans are waiting on this PR.

## Execution log

### Task 1: Prove the two leaks (red test)

- Step 1 created the two fixtures and the harness test exactly as planned.
- Step 2, Windows PowerShell equivalent of `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh unit/harness-leaks.test.ts` (without `--agent`):

  ```text
  running 2 tests from ./unit/harness-leaks.test.ts
  [unit] > harness-leaks - clean tests pass with sanitizers on; an opted-out leak passes ... FAILED (4s)
  [unit] > harness-leaks - a leaked timer fails a test that sets no sanitize option ... FAILED (4s)
  ```

  Clean-fixture child output and leak report (the worktree prefix in file URLs is elided):

  ```text
  running 3 tests from ./unit/harness-leaks-clean-fixture.ts
  [unit] > fixture clean, sanitizers requested ... FAILED (151ms)
  [unit] > fixture clean, no sanitize option ... ok (3ms)
  [unit] > fixture leaks a timer, opted out ... ok (5ms)

  error: Leaks detected:
    - A file was opened during the test, but not closed during the test. Close the file handle by calling `file.close()`.
    - A timer was started in this test, but never completed. This is often caused by not calling `clearTimeout`. The operation was started here:
      at Timeout.<computed> (ext:deno_node/internal/timers.mjs:4:1214)
      at new Timeout (ext:deno_node/internal/timers.mjs:4:430)
      at setTimeout (ext:deno_node/timers.ts:1:979)
      at file:///<worktree>/tests/test.ts:299:13
      at new Promise (<anonymous>)
      at Object.verify (file:///<worktree>/tests/test.ts:298:27)
      at fn (file:///<worktree>/tests/test.ts:651:27)
      at async innerWrapped (ext:cli/40_test.js:300:5)
      at async exitSanitizer (ext:cli/40_test.js:201:27)
      at async outerWrapped (ext:cli/40_test.js:239:22)

  FAILED | 2 passed | 1 failed (201ms)
  error: Test failed
  ```

  Leaky-fixture child output and outer tally:

  ```text
  running 1 test from ./unit/harness-leaks-leaky-fixture.ts
  [unit] > fixture leaks a timer ... ok (132ms)
  ok | 1 passed | 0 failed (153ms)

  FAILED | 0 passed | 2 failed (8s)
  error: Test failed
  ```

  Both harness tests failed as expected. The clean child reported exactly the planned file leak with no file trace and timer leak with a trace through `verify` in `tests/test.ts`; the leaky child exited 0 because the default sanitizers are off.
- Outstanding: Tasks 2 to 4, including the maintainer-only push, draft-PR, macOS and ready steps.
- Deviations: none.

### Task 2: Clear the timer, close the inner log handle

- Steps 1 and 2 added the planned `finally` timer cleanup and `LogFileHandler.destroy()` override, with the timeout message unchanged.
- Step 3, Windows PowerShell equivalent of `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh unit/harness-leaks.test.ts` (without `--agent`):

  ```text
  [unit] > harness-leaks - clean tests pass with sanitizers on; an opted-out leak passes ... ok (2s)
  [unit] > harness-leaks - a leaked timer fails a test that sets no sanitize option ... FAILED (2s)
  FAILED | 1 passed | 1 failed (5s)
  error: Test failed
  ```

  This is the expected intermediate result. The clean child no longer reported either leak. The leaky child still exited 0 (`ok | 1 passed | 0 failed`), so the second harness test failed only because sanitizers are not yet on by default.
- Step 4, before the code changes, `./run-tests.sh --agent unit/harness-failure-reporting.test.ts smoke/logging/log-level-and-formats.test.ts`:

  ```text
  ok | 31 passed | 0 failed (1m40s)
  ```

  After the code changes, the same command:

  ```text
  ok | 31 passed | 0 failed (2m9s)
  ```

  `cd src && ../package/dist/bin/tools/x86_64/deno check --allow-import --unstable-kv --import-map=import_map.json quarto.ts` exited 0:

  ```text
  Check quarto.ts
  ```
- Step 5, the initial `deno fmt --check tests/test.ts src/core/log.ts` reported the two pre-existing `formatter:` lines in `src/core/log.ts` and a line-ending difference in `tests/test.ts`. Only `tests/test.ts` was formatted; `src/core/log.ts` was otherwise left untouched. The three Task 1 fixture files were also checked by the formatter (`Checked 3 files`). `git diff --shortstat` before and after formatting was unchanged:

  ```text
  2 files changed, 13 insertions(+), 3 deletions(-)
  2 files changed, 13 insertions(+), 3 deletions(-)
  ```
- Outstanding: Tasks 3 and 4, including the maintainer-only push, draft-PR, macOS and ready steps.
- Deviations: none.

### Task 3: Sanitizers on by default

- Steps 1 and 2 enabled all three sanitizers by default in `test()` and set the three flags explicitly on the direct callers. The object-form conversion in `create.test.ts` did not change its number of `Deno.` occurrences.
- Step 3, the Windows equivalent of `./run-tests.sh unit/harness-leaks.test.ts`:

  ```text
  [unit] > harness-leaks - clean tests pass with sanitizers on; an opted-out leak passes ... ok (3s)
  [unit] > harness-leaks - a leaked timer fails a test that sets no sanitize option ... ok (1s)
  ok | 2 passed | 0 failed (5s)
  ```

  Every unit test file was then run with:

  ```powershell
  $files = @(Get-ChildItem unit -Recurse -Filter *.test.ts | Resolve-Path -Relative)
  & .\run-tests.ps1 --agent $files
  ```

  ```text
  FAILED | 1171 passed | 19 failed | 17 ignored (8m58s)
  error: Test failed
  ```

  The 19 failures, left untouched for Task 4, were:

  - `unit/axe-scan-cell.test.ts`:
    - `scanCell - a rejected CDP send fails the cell closed, not the scan`: `A timer was started in this test, but never completed.`
    - `scanCell - an abandoned cell stops sending instead of running on`: `3 timers were started in this test, but never completed.`
    - `scanCell - a page that redirects during settle fails closed, unscanned`: `A timer was started in this test, but never completed.`
  - `unit/chrome-launch-flags.test.ts`, `chrome-launch-flags - headless mode and required flags`: `A fetch response body was created during the test, but not consumed during the test.`
  - Each of the following 14 tests reported `"database" was created during the test, but not cleaned up during the test.`:
    - `unit/preview-brand-cache.test.ts`: `projectResolveBrand - single-file: _brand.yml added mid-session is detected (t7b1)`.
    - `unit/preview-brand-cache.test.ts`: `projectResolveBrand - single-file: _brand.yml removed mid-session is detected (t7b1)`.
    - `unit/preview-compatibility.test.ts`: `previewRenderRequestIsCompatible - detects format change in frontmatter on first request (#14533)`.
    - `unit/preview-compatibility.test.ts`: `previewRenderRequestIsCompatible - unchanged frontmatter stays compatible`.
    - `unit/preview-compatibility.test.ts`: `previewRenderRequestIsCompatible - detects format change in reverse direction (typst → html)`.
    - `unit/preview-compatibility.test.ts`: `previewRenderRequestIsCompatible - defers cache invalidation while a render is in flight`.
    - `unit/preview-compatibility.test.ts`: `previewRenderRequestIsCompatible - version 1 short-circuits without consulting project`.
    - `unit/preview-compatibility.test.ts`: `previewRenderRequestIsCompatible - pinned request.format matches flags.to without invalidating cache`.
    - `unit/preview-compatibility.test.ts`: `previewRenderRequestIsCompatible - pinned request.format differing from flags.to returns false without invalidating cache`.
    - `unit/preview-compatibility.test.ts`: `previewRenderRequestIsCompatible - file path with spaces`.
    - `unit/preview-subdir-knitr-cwd.test.ts`: `preview of a knitr subdir doc from that subdir's cwd renders (#14683)`.
    - `unit/project/project-context-input-files.test.ts`: `projectContext for a file outside the inputs returns undefined`.
    - `unit/project/single-file-engine-resolution.test.ts`: `singleFileProjectContext resolves engine extensions without renderOptions`.
    - `unit/render-shared-output-dir.test.ts`: `render() with --output-dir succeeds when caller pre-passes a single-file context (#14489)`.
  - `unit/smoke-all-prerender-isolation.test.ts`, `smoke-all isolates a failing project pre-render instead of aborting the whole file`: the child `smoke-all.test.ts` run's `healthy-canary` render leaked a `"database"` resource. The parent's assertion at line 200 reported the child test as failed (actual `true`, expected `false`), hiding that leak report.

  The six smoke files were run together with `.\run-tests.ps1 --agent`:

  ```text
  ok | 49 passed (26 steps) | 0 failed | 0 ignored (13 steps) (4m4s)
  ```

- Step 4, `quarto run --dev tools/check-runtime-boundary.ts`:

  ```text
  scope         Deno.* calls            std-import files
  src           86 (baseline 86)        7 (baseline 7)
  tests         776 (baseline 776)      173 (baseline 173)
  OK: no count exceeds the baseline.
  ```

- Step 5 formatting ran only on the four changed code files (`Checked 4 files`). `git diff --shortstat` before and after formatting was:

  ```text
  4 files changed, 99 insertions(+), 87 deletions(-)
  4 files changed, 204 insertions(+), 180 deletions(-)
  ```

  Formatting outside the task's own lines was reverted. The retained diff was `4 files changed, 101 insertions(+), 87 deletions(-)`; the two additional inserted lines are the formatter's wrapping inside the converted `create.test.ts` object.
- Outstanding: Task 3 Steps 6 and 7 (maintainer-only push and draft PR), then Task 4, including its maintainer-only push, macOS and ready steps.
- Deviations: maintainer decision: continue. The first unit-test invocation stopped after PowerShell failed to parse its generated `Invoke-Expression` argument (missing closing parenthesis), fell back to running the whole suite, and produced no final tally. On the maintainer's decision, execution resumed at Step 3; the call-operator form recorded above passed the file array directly and completed the intended unit run. The formatter also touched pre-existing style outside the task's lines; those hunks were reverted as described in Step 5.

### Task 4: Triage on the three OSes (at most two rounds)

- Step 1 could not proceed because the required pull request CI run does not exist. Task 3 Steps 6 and 7 remain undone: `git ls-remote --heads upstream rt/HL-test-harness-leak-repair` returned no branch, and `gh pr view rt/HL-test-harness-leak-repair --repo quarto-dev/quarto-cli` reported:

  ```text
  no pull requests found for branch "rt/HL-test-harness-leak-repair"
  ```

  No CI smoke-all results are therefore available to add to the `"database"` group's distinct-file count. For the resumed Step 1, the maintainer has classified `unit/smoke-all-prerender-isolation.test.ts` in that group: its child `smoke-all.test.ts` run's `healthy-canary` render leaked the resource, and the parent's line-200 assertion hid the report. Include the CI smoke-all results in the group count; if it exceeds 10 test files, stop at rule D for the maintainer's decision. No Task 4 checkbox was ticked and no rule was selected.
- Resumed Step 1 on the maintainer's decision despite the unavailable PR CI. The local Windows evidence gives these clusters; `unknown` means the report still had no application frame with `--trace-leaks`:

  | Test file | OS | Reported resource or op | First trace frame outside Deno and `@std` |
  |---|---|---|---|
  | `unit/axe-scan-cell.test.ts` (three tests) | Windows | Timer | `src/core/async.ts:10` (`sleep`), reached from `src/command/call/axe/scan.ts` |
  | `unit/chrome-launch-flags.test.ts` | Windows | Fetch response body; **rule B** | `unknown` |
  | `unit/preview-brand-cache.test.ts` (two tests) | Windows | `"database"`; **rule B** (review follow-up) | `unknown` |
  | `unit/preview-compatibility.test.ts` (eight tests) | Windows | `"database"`; **rule B** (review follow-up) | `unknown` |
  | `unit/preview-subdir-knitr-cwd.test.ts` | Windows | `"database"` | `unknown` |
  | `unit/project/project-context-input-files.test.ts` | Windows | `"database"` | `unknown` |
  | `unit/project/single-file-engine-resolution.test.ts` | Windows | `"database"`; **rule B** (review follow-up) | `unknown` |
  | `unit/render-shared-output-dir.test.ts` | Windows | `"database"` | `unknown` |
  | `smoke/smoke-all.test.ts` (`healthy-canary`, through `unit/smoke-all-prerender-isolation.test.ts`) | Windows | `"database"` | not measured (the nested child runs without `--trace-leaks`) |

  The timer and response-body rerun used `$QUARTO_DENO_EXTRA_OPTIONS = "--trace-leaks"; .\run-tests.ps1 unit/axe-scan-cell.test.ts unit/chrome-launch-flags.test.ts` and ended `FAILED | 5 passed | 4 failed (9s)`. Its timer traces named the frame above; the response-body report had no frame. The seven `"database"` files were rerun together with the same option and ended `FAILED | 16 passed | 15 failed (32s)`; every direct `"database"` report still had no frame. The nested canary reports only a failed boolean assertion, so its trace status is not measured. The unknown-origin `"database"` cluster therefore has seven distinct test files locally, below rule D's threshold. CI may add more files when a PR run becomes available.
- Step 2 applied rule C to the timer and direct-unit `"database"` clusters, and rule B to Chrome. The three `scanCell` tests opt out of `resources` and `ops` for their internal sleep timers. The Chrome test's two test-owned fetch response bodies are now cancelled at the port poll and shutdown; its sanitizer opt-out was removed. The 14 direct unit failures opt out of `resources` for the `"database"` resource (11 of them later moved to rule B; see "Review follow-up" below). `smoke/smoke-all.test.ts` has no opt-out: it stays on the default so the PR CI run counts the `"database"` cluster across smoke-all documents. If the CI-inclusive count exceeds 10 test files, stop at rule D for the maintainer. Every remaining opt-out has a one-resource comment stating why the test cannot clear or close it. Rule D was not used. Neither preview test failed in Task 3's smoke run, so neither needed a B/C decision. The existing `install.test.ts` opt-out is kept; its rerun without the opt-out ended `FAILED | 15 passed | 2 failed`, identifying a fetch response body (`.claude/docs/task4-local-install-without-resources-optout.log`).
- Step 3 ran all touched test paths from `tests` with `QUARTO_TESTS_NO_CONFIG=true` and the development CLI on `PATH`:

  ```powershell
  .\run-tests.ps1 --agent unit/axe-scan-cell.test.ts unit/chrome-launch-flags.test.ts unit/preview-brand-cache.test.ts unit/preview-compatibility.test.ts unit/preview-subdir-knitr-cwd.test.ts unit/project/project-context-input-files.test.ts unit/project/single-file-engine-resolution.test.ts unit/render-shared-output-dir.test.ts unit/smoke-all-prerender-isolation.test.ts
  ```

  ```text
  ok | 40 passed | 0 failed (47s)
  ```

  Formatting ran on the nine changed code files (`Checked 9 files`), then on the final Chrome edit (`Checked 1 file`). `git diff --shortstat` before and after the nine-file formatting run was:

  ```text
  10 files changed, 74 insertions(+), 3 deletions(-)
  10 files changed, 257 insertions(+), 94 deletions(-)
  ```

  Formatting outside the task's own lines was reverted. After the final rule-C Chrome edit, the retained diff was `10 files changed, 73 insertions(+), 1 deletion(-)`.
- The round-1 fixes were rerun separately from `tests` with the prescribed self-contained Windows `pwsh` wrapper, development CLI on `PATH`, `QUARTO_TESTS_NO_CONFIG=true`, and these arguments:

  ```powershell
  .\run-tests.ps1 --agent unit/chrome-launch-flags.test.ts
  .\run-tests.ps1 --agent smoke/extensions/install.test.ts
  .\run-tests.ps1 --agent unit/preview-subdir-knitr-cwd.test.ts
  .\run-tests.ps1 --agent unit/smoke-all-prerender-isolation.test.ts
  ```

  ```text
  chrome-launch-flags:             ok | 1 passed | 0 failed (2s)
  install:                         ok | 17 passed | 0 failed (30s)
  preview-subdir-knitr-cwd:        ok | 2 passed | 0 failed (9s)
  smoke-all-prerender-isolation: FAILED | 0 passed | 1 failed (6s)
  ```

  The last command is the targeted smoke-all verification, not a full `smoke-all.test.ts` run: its child invocation targets only the four fixture documents, including `healthy-canary.qmd`. With the smoke-all opt-out removed, the parent still fails its line-200 `healthy-canary` assertion. That assertion reports only `actual true, expected false`: the child's leak diagnostic is not in its message, and the child runs without `--trace-leaks`. The CI cluster count therefore comes from `smoke/smoke-all.test.ts`'s own reports, not from this nested run.

  The three files with retained round-1 code edits were formatted (`Checked 3 files`); `smoke-all.test.ts` had no retained changed lines to format. The explicit-path `git diff --shortstat` before and after formatting was unchanged:

  ```text
  3 files changed, 7 insertions(+), 8 deletions(-)
  3 files changed, 7 insertions(+), 8 deletions(-)
  ```

  `package/dist/bin/quarto run --dev tools/check-runtime-boundary.ts` reported:

  ```text
  src       86 (baseline 86)    7 (baseline 7)
  tests    776 (baseline 776)  173 (baseline 173)
  OK: no count exceeds the baseline.
  ```
- Review follow-up: 11 of the 14 direct unit `"database"` failures came from a `singleFileProjectContext` the test creates and never closes; its `cleanup()` closes the KV handle (`src/project/types/single-file/single-file.ts`). `preview-brand-cache.test.ts` (two tests), `preview-compatibility.test.ts` (eight) and `single-file-engine-resolution.test.ts` (one) now call `project.cleanup()` and keep the resource sanitizer (rule B). With the opt-out removed and before the call, `single-file-engine-resolution` ended `FAILED | 0 passed | 1 failed` on the `"database"` leak; with the call, `.\run-tests.ps1 --agent unit/preview-compatibility.test.ts unit/preview-brand-cache.test.ts unit/project/single-file-engine-resolution.test.ts` passes these 11 tests. `render-shared-output-dir.test.ts` still leaked a `"database"` after `project.cleanup()`, from inside `render()`, so it keeps its opt-out; `preview-subdir-knitr-cwd.test.ts` and `project-context-input-files.test.ts` already call `cleanup()` and keep theirs. The unknown-origin `"database"` cluster is now three unit files plus the smoke-all canary. `unit/harness-leaks.test.ts` now also requires Deno's "An interval was started in this test, but never completed" message from the leaky child, since exit code 1 alone accepts a child that failed to load.
- Outstanding, in order: Task 3 Step 6 (push) and Step 7 (draft PR), both maintainer-only and uncompleted; then Task 4 Step 4 (push) and Step 5 (macOS run, whose tally goes into the draft PR); then Step 6 (second round), Step 7 (push) and Step 8 (ready). PR CI, Linux and macOS triage evidence remains pending.
- Deviations: maintainer decision: group smoke-all under database, correct the Task 3 log, and stop at rule D if the group exceeds 10 test files. Execution initially stopped at Step 1 because its required PR CI run was unavailable. maintainer decision: continue. On that decision, Steps 1 to 3 used the local Windows failures only; the CI-inclusive group count remains pending and rule D will be reconsidered if CI expands the cluster beyond 10 files. maintainer decision: stop and restart, apply the round-1 fixes using targeted tests, and squash Task 4 into one commit. The earlier smoke-all opt-out was reverted; no smoke-all opt-out remains. The targeted smoke-all isolation test remains red at `healthy-canary`, as recorded above, rather than restoring the opt-out.

- Second review follow-up: the unknown-origin `"database"` cluster had two causes, found by logging every `openKv` call and its `close()` during a smoke-all render of a one-heading `healthy-canary.qmd` (temporary probe in `src/deno_ral/kv.ts`, reverted). The render opened the single-file project cache (closed) and two Sass cache stores (`src/core/sass/cache.ts`): the session store under the session temp dir and the persistent store under the user cache dir. Both stay open for the life of the process, so the first HTML render in a test process was reported. Routing the persistent store to the render's temp context did not help: that temp context also lives for the whole process. Run directly with `.\run-tests.ps1 --agent <dir>/healthy-canary.qmd`, the canary ended `FAILED | 0 passed | 1 failed`, with no frame under `--trace-leaks`.
  - Rule A: the harness now calls a new `closeSassCaches()` after each test, in its cleanup phase; the next `sassCache()` call reopens the store, and the cleanup registered at open skips an instance that was already closed. With it, the same canary run ends `ok | 1 passed | 0 failed`, and `.\run-tests.ps1 --agent unit/smoke-all-prerender-isolation.test.ts unit/sass-cache.test.ts` ends `ok | 11 passed | 0 failed`. `unit/smoke-all-prerender-isolation.test.ts` now prints the child run's output when the canary assertion fails.
  - `projectContext()` returned `undefined` for a file outside the project inputs without cleaning up the context it had built, leaving its disk cache open. It now calls `result.cleanup()` first. With the opt-out removed, `unit/project/project-context-input-files.test.ts` ended `FAILED | 7 passed | 1 failed` on the `"database"` leak before the fix and `ok | 8 passed | 0 failed` after it.
  - `render-shared-output-dir.test.ts` now calls `project.cleanup()` (rule B). With both opt-outs removed, it and `preview-subdir-knitr-cwd.test.ts` end `ok | 3 passed | 0 failed`. No `"database"` opt-out remains.
  - Every unit test file: `FAILED | 1189 passed | 1 failed | 17 ignored (6m51s)`. The failure, `yaml-intelligence-unit-regression`, compares coloured text and came from the `NO_COLOR=1` the run set; without it, `.\run-tests.ps1 --agent unit/yaml-intelligence/yaml-intelligence.test.ts` ends `ok | 2 passed | 0 failed`. `deno check` of `src/quarto.ts` exits 0.

- Third review follow-up (Windows, 2026-12-18):
  - The 16 `project.cleanup()` calls that ran as the last statement of a test body, in `preview-compatibility.test.ts` (eight), `preview-brand-cache.test.ts` (two), `preview-initial-path.test.ts` (three), `project/file-information-cache.test.ts` (two) and `project/single-file-engine-resolution.test.ts` (one), now go through `withProjectCleanup()` (`src/project/project-shared.ts`), so they also run when an assertion fails. Files that already called `cleanup()` in a `finally` are unchanged. `.\run-tests.ps1 --agent` on the five files ends `ok | 34 passed | 0 failed (11s)`; `deno lint` and `deno check --allow-import` on them pass. With an assertion in `single-file-engine-resolution.test.ts` broken on purpose, the failure report was the same before and after the change (`FAILED | 0 passed | 1 failed`, the assertion only, no leak report), so this change is hygiene and fixes no observed leak.
  - Smoke-all pre-renders `render-project: true` fixtures while the module loads, before any test starts. In dev mode that render opens the Sass cache stores, and the first test's `closeSassCaches()` then closed them. `.\run-tests.ps1 --agent docs/smoke-all/website/llms-txt-shortcode/index.qmd` ended `FAILED | 0 passed | 1 failed` with `"database" was created before the test started, but was cleaned up during the test.` `smoke-all.test.ts` now calls `closeSassCaches()` in a `finally` after the pre-render loop; the same run ends `ok | 1 passed | 0 failed (1s)`, and `.\run-tests.ps1 --agent unit/smoke-all-prerender-isolation.test.ts` ends `ok | 1 passed | 0 failed (9s)`.
  - Declined review findings: a race when two calls open the same Sass cache path at once (no caller does: `compileSass` is awaited one call at a time in `src/command/render/pandoc-html.ts` and `src/format/reveal/format-reveal-theme.ts`); the store directory kept when `closeSassCaches()` runs before its temp context cleans up (the session store is under `temp.baseDir`, which `TempContext.cleanup()` removes); closing the stores while a timed-out pre-render still runs (that path rethrows and aborts the suite).
  - The full unit run above predates these two changes; it was not rerun.

- Chrome render cleanup (Windows, 2026-12-18):
  - `renderFiles`, `renderFile` (`src/command/render/render-files.ts`) and `renderSingleFileBook` (`src/project/types/book/book-render.ts`) called `fileLifetime.cleanup()` without `await`. The `render-file` lifetime that `renderFiles` and `renderSingleFileBook` clean up owns the Chrome process of the diagram and mermaid screenshots (`withCriClient`, `src/core/cri/cri.ts`), so Chrome and its DevTools WebSocket outlived the render and the test; `renderFile` cleans up its own `render-single-file` lifetime. All three now await it. `criClient().close` (`src/core/cri/cri.ts`) now gives the DevTools WebSocket close at most 2 s and kills Chrome in a `finally`, so a stalled WebSocket close no longer keeps Chrome alive. Waiting for Chrome's exit and its stderr to drain (`close` in `src/core/cri/launch.ts`) has no deadline. It also kills Chrome when `open()` never ran, and a second `open()` tries to close the previous connection (same 2 s limit) before reconnecting. `src/command/render/render-services.ts:38` also drops a cleanup promise (temp and notebook lifetimes); no test pointed at it, so it is unchanged.
  - `$QUARTO_DENO_EXTRA_OPTIONS="--filter=typst"; .\run-tests.ps1 --agent docs/smoke-all/2026/10/15/diagram-fig-alt.qmd` ended `FAILED | 0 passed | 1 failed` before the change, with the `"serverWebSocket"`, WebSocket receive, child process, child stderr, `op_read` and subprocess-wait leaks, and `ok | 1 passed | 0 failed` after it.
  - `.\run-tests.ps1 --agent` on `diagram-fig-alt.qmd`, `diagram-fig-alt-svg.qmd`, `diagram-fig-alt-escaping.qmd` (`docs/smoke-all/2026/10/15/`) and `docs/smoke-all/2025/11/14/mermaid-svg-docx.qmd`, all formats, ends `ok | 9 passed | 0 failed (38s)`. The `PermissionDenied (os error 10013)` from `findOpenPort(9222)` seen earlier in an unfiltered run did not occur.
  - `$QUARTO_DENO_EXTRA_OPTIONS="--filter=docusaurus-md"` on the `crossref/float/custom`, `crossref/float/figure`, `mermaid` and `raw-blocks/interpreted/html` documents of `dev-docs/feature-format-matrix/qmd-files/` ended `FAILED | 0 passed | 4 failed` before the change and `ok | 4 passed | 0 failed` after it.
  - Stalled close: a temporary unit test (deleted) replaced the deno-cri client's `close()` with a promise that never settles. With the change, `close()` returned in 2087 ms and Chrome's `/json/version` endpoint no longer answered; with the previous `cri.ts`, the test was still running when stopped at 120 s. No regression test was kept: it would need a fake deno-cri.
  - Not verified: Linux, macOS and Node; the book path at run time (no book test with a diagram was run); whether a test that does hit the 2 s timeout still reports the WebSocket, which closes only once Chrome is gone.

- Uncleared timers (Windows, 2026-12-18):
  - `withTimeout` in `execProcess` (`src/core/process.ts`) raced the child against a `setTimeout` it never cleared, twice per call, so `quarto editor-support crossref` left two 5 s timers armed. `scanCell` and `sendWithin` in `src/command/call/axe/scan.ts` raced work against `sleep()`, which cannot be cancelled, leaving the per-cell `--timeout` timer (30 s by default) or the 1 s recovery timer armed. `withTimeout` now clears its timer in a `finally`; `src/core/async.ts` gains `cancellableSleep` and `raceTimeout`, and the three `scan.ts` races use `raceTimeout`.
  - A fourth source appeared once the opt-outs were removed: an abandoned cell's own readiness-fallback and `--settle` sleeps (`scan.ts:552`) outlived `scanCell`. They now go through a `nap` that abandoning the cell wakes, so the run ends at its next send.
  - The three `sanitize: { resources: false, ops: false }` opt-outs in `tests/unit/axe-scan-cell.test.ts` are removed. New `tests/unit/exec-process-timeout.test.ts` runs `execProcess` with a 30 s timeout on a child that ends at once.
  - With `$QUARTO_DENO_EXTRA_OPTIONS = "--trace-leaks"`, `.\run-tests.ps1 unit/axe-scan-cell.test.ts` ended `FAILED | 5 passed | 3 failed` after removing the opt-outs and `ok | 9 passed | 0 failed (5s)` after the change (together with the new timeout test, which failed with the two `process.ts` timers before it). `docs/smoke-all/2023/10/17/issue-7259.qmd` and `docs/smoke-all/2023/10/18/7259b/index.qmd` ended `FAILED | 0 passed | 1 failed` with two timers each before, and `ok | 1 passed | 0 failed` after. `smoke/axe/axe-brand`, `axe-darkly`, `axe-matrix` and `axe-findings` `.test.ts`, run one at a time with `--agent`, each ended `ok | 1 passed | 0 failed`; `axe-exit-codes` (7 passed) and `axe-transport-failclosed` also pass.
  - Left out of this change, as the plan found: the manuscript and JATS tests (an open file, not a timer) and `12132.qmd` (the Julia timer and TCP leak, handled separately). The Julia tests were not run.
  - Not verified: Linux, macOS and Node.

- `execProcess` stdin write failure (Windows, 2026-12-18):
  - `await stdinWriter.write(window)` in `src/core/process.ts` rejected with a broken pipe when the child had already exited, and the outer `catch` rethrew before any reader was attached, leaving stdout and stderr open and replacing the child's status with the pipe error. The write loop is now caught like `stdin.close()` already is (#14445), logged at debug level, with `releaseLock()` in a `finally`; `execProcess` goes on to read the output and return the child's status.
  - Caller audit: 17 call sites in `src` and `tests` pass stdin (`preview-text`, `typst-gather` library and `cmd.ts`, `build-schema-file`, `bibliography` x3, `esbuild`, `crossref`, `system.pandoc`, the `run/{lua,deno,r,python}` handlers, `jupyter-kernel`, plus the unit and lua-unit tests). Each checks `result.success` or returns the result to a handler; none relied on the throw, so the A1 option was used, not A2. The audit missed one caller: `hasLevelOneHeadings()` (`src/core/lib/markdown-analysis/level-one-headings.ts`) sends Markdown to Pandoc on stdin and reads stdout without checking `result.success`, so a failed analysis reads as "no level-one headings". That was already the case for any input small enough to fit the pipe buffer; the change extends it to a Pandoc that exits before reading a larger input. It is left unchanged. (`quarto run` passes no stdin to its handlers, `src/command/run/run.ts:40`, so it does not exercise this path.)
  - New `tests/unit/exec-process-early-exit.test.ts` sends 1 MiB to a child that runs `exit 1` (`cmd /c` on Windows, `sh -c` elsewhere) and asserts `{ success: false, code: 1 }` with no throw. `.\run-tests.ps1 unit/exec-process-early-exit.test.ts` ended `FAILED | 0 passed | 1 failed` before the change (`os error 232`) and the seven `exec-process-*` and `windows-exec` unit files ended `ok | 22 passed | 0 failed (10s)` after it. `issue-7259.qmd`, which sends stdin through `execProcess`, still passes.
  - Not verified: the Ubuntu stdout/stderr leak itself (`exec-process-stdin.test.ts` returns early on Windows and no Linux environment was available), macOS and Node. The Chrome part of the original leak report is the Chrome render cleanup entry above.

- Fourth review follow-up (Windows, 2026-12-18):
  - The failing post-render smoke test (`tests/smoke/project/project-prepost.test.ts`) accepted any `ERROR` record, and `runScripts` throws an `Error` with no message (`src/command/render/project.ts`), so a pre-render failure also satisfied it. The fixture scripts now write `pre-render-ran.txt` and `post-render-ran.txt`, and the test checks both. `.\run-tests.ps1 --agent smoke/project/project-prepost.test.ts` ends `ok | 6 passed | 0 failed (21s)`; with `Deno.exit(1)` appended to `pre.ts` on purpose, it ended `FAILED | 5 passed | 1 failed` with `Path docs\project\prepost\failing-postrender\post-render-ran.txt doesn't exist`. The fixture scripts' `Deno.*` calls are under `tests/docs`, which the runtime boundary check excludes; `--against HEAD` reports no count changed.
  - `tests/unit/exec-process-early-exit.test.ts` now has the child print to stdout and stderr before exiting, and asserts both are captured: `ok | 1 passed | 0 failed`.
  - The comment in `closeClient` (`src/core/cri/cri.ts`) gave the wrong reason for attaching the catch before the race (`Promise.race` already handles a late rejection); it now says the catch keeps a late close failure in the debug log. The earlier entries in this log lost their tracker IDs, and the Chrome and `execProcess` entries were corrected (lifetime ownership, the unbounded wait for Chrome's exit, the missed `hasLevelOneHeadings()` caller).
  - Declined review findings: cancelling the 404 tag response that `extensionSource()` drops before trying the branch URL (no `quarto use template` test uses an `@branch` target; the `quarto add` smoke tests in `tests/smoke/extensions/install.test.ts` do, `quarto-ext/lightbox@cool`, and already opt every remote install out of the resource sanitizer for an unconsumed fetch body, an opt-out this PR leaves in place); a cleanup failure of the discarded original context in `renderProjectOwningContext` (needs a transient notebook that cannot be deleted); `execProcess` reporting success when the child exits 0 without reading all of its input (the child's exit status is its verdict, as for `stdin.close()`, #14445); `hasLevelOneHeadings()` ignoring `result.success` (pre-existing for inputs below the pipe buffer); a real-Chrome test of the axe settle wake-up; a replacement DevTools socket opened after a timed-out close (it ends when Chrome is killed in the same lifetime).
  - Declined as unsupported: with `QUARTO_CHROMIUM` set to a launcher script, killing the launcher leaves Chrome running and holding stderr, so the now-awaited `close()` can wait without limit. The documentation defines `QUARTO_CHROMIUM` as the path to a Chrome DevTools Protocol-compatible binary (quarto-web `docs/advanced/environment-vars.qmd`), not a script. Open: a synthetic `--output-dir` context whose extension contributes a pre-render script removes `.quarto` while the original context still holds its KV store; this existed before this PR.

- Project context and `use template` leaks, not logged when committed (Windows, 2026-12-18):
  - `44377be6b` closes the contexts that `quarto use brand` (`ensureBrandDirectory`) and `quarto check` (Markdown and Jupyter checks, `checkRender`) build. `7c2651ff4` makes `render()` close the context it built when `renderProject()` throws or returns a replacement (`renderProjectOwningContext`, `src/command/render/render-shared.ts`), and makes `renderProject()` close a replacement it built when it throws; it adds a unit test of the three ownership cases and the `prepost/failing-postrender` smoke case. `c40767e46` cancels the unread template response in `useTemplate` (`src/command/use/commands/template.ts`).
  - Measured: `.\run-tests.ps1 --agent smoke/project/project-prepost.test.ts` ends `ok | 6 passed | 0 failed (21s)` with sanitizers on (fourth review follow-up above).
  - Acceptance runs (Windows, 2026-12-18, at `6e7475596`, sanitizers on by default, no opt-out added by these commits): `pwsh -File run-tests.ps1 --agent unit/render-prerender-context-ownership.test.ts` ended `ok | 3 passed | 0 failed (7s)`. `pwsh -File run-tests.ps1 --agent smoke/use/brand.test.ts smoke/use/template.test.ts smoke/check/check.test.ts smoke/check/check-info-project.test.ts smoke/check/check-in-project.test.ts smoke/check/check-project-config-only.test.ts smoke/check/check-render-temp-in-project.test.ts smoke/check/check-versions-no-mismatch.test.ts smoke/website/drafts.test.ts` ended `ok | 41 passed | 0 failed | 1 ignored (1m26s)`; the ignored test is the symlink case of `check-info-project.test.ts` (`ignore: isWindows`). The jasa `--no-prompt` non-empty directory case is in `template.test.ts` and ran. Not run: Linux and macOS (the pull request's CI and Task 4 step 5).

- State at push (2026-12-18): branch `rt/HL-test-harness-leak-repair` at `342ccc86b` on `upstream`, draft PR #15538, the pull request's CI run in progress. Next, in order: (1) done: the local acceptance runs in the previous entry passed; (2) Task 4 step 5, the macOS run (maintainer); (3) Task 4 step 6, a second triage round on what the pull request's Linux and Windows CI and the macOS run report, read from the job logs as step 1 says; (4) Task 4 step 7, the maintainer pushes the second-round commit, if there is one, and its CI run is read before going on; (5) the wrap-up (Verification, review checklist, `AGENTS.md` whole-branch checks) and then `gh pr ready` (Task 4 step 8).
  - Two known failures fall into the second round, since step 6 allows only a fix or a rule C or D opt-out, never a skip:
    - The julia-engine leak (an unclosed TCP connection and the 10 s `isready` timer in the vendored `julia-engine.ts`) fails ten Julia tests, among them `docs/smoke-all/2025/02/21/12132.qmd`. The temporary per-test opt-out decided for them, whose comment names the upstream fix, has not been added: `12132.qmd` goes through the standard smoke-all registration (`tests/smoke/smoke-all.test.ts`) with no `sanitize` override, so resources and ops are sanitized (`tests/test.ts`). Pending until the julia-engine subtree with the fix is pulled.
    - The manuscript and JATS tests (`docs/manuscript/{ipynb-single,ipynb-full,qmd-single,qmd-full}` with `--to all`, `docs/jats/manuscript/index.ipynb` with `--to jats`) leak a plain open file on Ubuntu and Windows CI. Not investigated: the first step is to reproduce the leak locally on one of them. A file leak has no trace even under `--trace-leaks` (Context), so the origin is recorded as `unknown` unless reading the code finds the opening site, and the cluster is counted by test file as Task 4 step 1 says: the five failing cases come from two files, four in `tests/smoke/manuscript/render-manuscript.test.ts` and one in `tests/smoke/jats/render-manuscript.test.ts`, so rule C applies.
  - Out of this PR: the context lifetime in preview, serve and watch after a pre-render re-creation; the lookup-only `projectContext()` callers (install, binder, list, remove, serve); the synthetic `--output-dir` case from the fourth review follow-up.
