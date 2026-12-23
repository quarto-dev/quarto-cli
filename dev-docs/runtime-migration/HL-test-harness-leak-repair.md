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

## Spec

### Context

`OPEN-DECISIONS.md` (row "PRs 15, 16, 23 and 31, sanitizer checks") records that Deno 2.9 turns test sanitizers off by default, that `tests/test.ts` does not turn them on, and that turning them on fails every test because the harness leaks a timer and an open file.
`configuration` pins `DENO=v2.9.8`.
Plans 15 and 16 have review items that rely on the sanitizers ("no Deno resource-sanitizer failures", "no sanitizer opt-outs"); PR 23 must carry the three flags through `tests/harness.ts`; PR 31's "Leak guarantees" map them onto Node.

Verified by reading the code (`main` at `9230683`; nothing was run, no Deno was available):

- Timer. In `tests/test.ts`, `unitTest` builds `const limit = context?.timeout ?? 120000;` and a `setTimeout(..., limit)` inside `new Promise`, then `await Promise.race([ver(), timeout]);`. The timer id is never kept and never cleared. `timeout` comes from `TestContext.timeout` ("For unitTest, the time the test body may run; defaults to 120000"), set to 300000 by `tests/smoke/jupyter/daemon.test.ts`, 180000 by `tests/smoke/preview/preview-reload.test.ts` and 240000 by `preview-project-reload.test.ts`.
- Sanitizer flags. `test()` reads `test.context.sanitize?.resources`, `?.ops`, `?.exit` and passes them as `sanitizeResources`, `sanitizeOps`, `sanitizeExit` of the `Deno.TestDefinition`; they are `undefined` unless a test sets them. The only test that sets one is `tests/smoke/extensions/install.test.ts` (`sanitize: { resources: false }`). `mergeTestContexts` merges the three with `??`.
- Log file, by reading (to be proved in Task 1). `LogFileHandler` in `src/core/log.ts` `extends FileHandler` and its constructor also runs `this.logger = new FileHandler(levelName, options); this.logger.setup();`. It overrides `flush`, `format` and `log`, not `destroy`. `@std/log` 0.224.0 `FileHandler.setup()` is `this._file = Deno.openSync(...)` plus `addEventListener("unload", ...)`, and `destroy()` is `this.flush(); this._file?.close(); this._file = undefined; removeEventListener(...)`. `cleanupLogger()` calls `handler.destroy()` on the registered handlers only, so the inner `this.logger` file stays open until the process ends. The harness creates one per test: `initializeLogger({ log: logTarget, ... })` in `test()`.
- `flushLoggers(handlers)` runs after `cleanupLogOnce()` in `test()`. `FileHandler.flush()` starts with `if (this._pointer > 0 && this._file)`, so flushing a destroyed handler is a no-op; no reordering is needed.
- Direct `Deno.test` callers that bypass the harness: `tests/smoke/create/create.test.ts` (`Deno.test(name, async (t) => ...)`), `tests/smoke/logging/log-level-and-formats.test.ts` and `tests/integration/playwright-tests.test.ts` (object form). Outside `tests/`: `tools/codemod/codemod-deno-ral.test.ts` and two files under `src/resources/extension-subtrees/julia-engine/tests/`.
- Ratchet. `countText` in `tools/check-runtime-boundary.ts` counts every `Deno.` in a file's text, comments included; the `tests` scope excludes only `tests/docs` and `tests/asserts.ts`. Committed baseline after #15490: `tests` 776 `Deno.*` calls, 176 std-import files; `src` 87 and 8.
- CI. `.github/workflows/test-smokes-parallel.yml` runs on every pull request that touches `tests/` or `src/`; `test-smokes.yml` defaults to `["ubuntu-latest", "windows-latest"]`. macOS has no per-PR job.

Measured on Windows on 2026-12-10 (Deno 2.9.8, `main` at `9230683`, Task 1's clean fixture run with Task 1's child arguments and the environment `run-tests` sets):

- `sanitize: { resources: true, ops: true, exit: true }` turns the sanitizers on; a test without `sanitize` passes (default off).
- The report names two leaks: "A file was opened during the test, but not closed during the test" with no stack trace even under `--trace-leaks`, and "A timer was started in this test, but never completed" with a trace through `verify` in `tests/test.ts`.
- Overriding `LogFileHandler.prototype.destroy` as Task 2 step 2 does removes the file leak and leaves the timer: the file is the inner handler's.
- A leaked timer fails a `Deno.test` when either `sanitizeResources` or `sanitizeOps` is on; only both off lets it pass.

Not verified (each is a measuring step): the leak reports on Linux and macOS; how many existing tests fail once the default is on.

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
- `rg -n 'sanitize(Resources|Ops|Exit)' tests/test.ts` shows the three `?? true` defaults (under Task 4 rule D: `exit` `?? true`, `resources` and `ops` as rule D states, with its `OPEN-DECISIONS.md` row).
- Every sanitizer opt-out in `tests/` has a comment naming the surviving resource and a row in the Execution log. The existing `install.test.ts` opt-out follows the exception in Task 4.
- The pull request's `test-smokes-parallel.yml` run is green on Linux and Windows; the macOS run of Task 4 is recorded.
- Ratchet: no count rises (expected delta 0 in every scope).

## Plan

Commands are written for POSIX; on Windows (PowerShell 7) use `$env:QUARTO_TESTS_NO_CONFIG="true"; .\run-tests.ps1 --agent <files>` from `tests`, `package\dist\bin\tools\x86_64\deno.exe` and `package\dist\bin\quarto.cmd` (Apple Silicon: `tools/aarch64/deno`).
Keep captured output inside the worktree's Execution log, never in a temp directory.
Stage by path; never `git add -A`.
Do not write `Deno.` in any new file, comments included: the ratchet counts it.

### Task 1: Prove the two leaks (red test)

**Files:** the three new files.

- [ ] **Step 1: Write the fixtures and the test**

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

- [ ] **Step 2: Run it and read the leak report**

Run: `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh unit/harness-leaks.test.ts` (no `--agent`: the report is the evidence).
Expected: both harness tests fail. In the first, the child output shows two leaks from `fixture clean, sanitizers requested`. In the second, the leaky child fixture exits `0`, but the harness test expects `1` because it checks that sanitizers are on by default. Copy the leak report verbatim into the Execution log, then check it against this table:

| Reported | Expected trace | Fix |
|---|---|---|
| a timer started and not completed | a frame in `tests/test.ts` inside `unitTest` | Task 2 step 1 |
| a file opened and not closed | none: Deno 2.9.8 prints no trace for it (measured on Windows, see Context) | Task 2 step 2 |

Fallbacks, in this order:
1. The child rejects `--trace-leaks`: remove that argument, rerun, and identify the file leak in Task 2 by applying step 2 alone and rerunning.
2. `fixture clean, sanitizers requested` passes: the flags do not turn the sanitizers on. Run `deno test --help`, look for a sanitizer option, record it, and stop: write a row in `OPEN-DECISIONS.md` naming PR HL. Do not continue.
3. The file leak is still reported after Task 2 step 2 (Task 2 step 3), or a file trace names a place other than the `LogFileHandler` constructor: fix the place the trace names if it is in `tests/test.ts`, `tests/quarto-cmd.ts` or `src/core/log.ts` and the fix is a close in an existing cleanup path; otherwise stop with an `OPEN-DECISIONS.md` row quoting the leak report and any trace. Skip Task 2 step 2 if the inner handler is not the source.
4. More than two leaks are reported: treat each extra one by rule 3.

- [ ] **Step 3: Commit (red)**

```bash
git add tests/unit/harness-leaks.test.ts tests/unit/harness-leaks-clean-fixture.ts tests/unit/harness-leaks-leaky-fixture.ts dev-docs/runtime-migration/HL-test-harness-leak-repair.md
git commit -m "tests: fixture proving the harness leaks a timer and a log file under sanitizers"
```

### Task 2: Clear the timer, close the inner log handle

**Files:** `tests/test.ts`, `src/core/log.ts`.

- [ ] **Step 1: `unitTest`** Replace the body of the `verify` function with:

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

- [ ] **Step 2: `LogFileHandler`** Add after its `flush()` override:

```ts
  override destroy(): void {
    this.logger.destroy();
    super.destroy();
  }
```

- [ ] **Step 3: Run** `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh unit/harness-leaks.test.ts`. Expected: the first harness test passes. The second still fails: its child exits `0`, but the test expects `1`. If the first still fails, read the report and apply Task 1's fallback 3.
- [ ] **Step 4: Check the callers** `./run-tests.sh --agent unit/harness-failure-reporting.test.ts smoke/logging/log-level-and-formats.test.ts` → same result as on `main` (record both). `cd src && ../package/dist/bin/tools/x86_64/deno check --allow-import --unstable-kv --import-map=import_map.json quarto.ts` → exit 0.
- [ ] **Step 5: Format and commit** Run `package/dist/bin/tools/x86_64/deno fmt --check tests/test.ts src/core/log.ts` first; format a file only if it was clean on `main` (otherwise format nothing in it and say so in the log). Then `package/dist/bin/tools/x86_64/deno fmt tests/unit/harness-leaks.test.ts tests/unit/harness-leaks-clean-fixture.ts tests/unit/harness-leaks-leaky-fixture.ts`.

```bash
git add tests/test.ts src/core/log.ts tests/unit/harness-leaks.test.ts tests/unit/harness-leaks-clean-fixture.ts tests/unit/harness-leaks-leaky-fixture.ts dev-docs/runtime-migration/HL-test-harness-leak-repair.md
git commit -m "tests: clear the unitTest timeout timer; close LogFileHandler's inner file on destroy"
```

### Task 3: Sanitizers on by default

**Files:** `tests/test.ts`, the three direct callers.

- [ ] **Step 1: `test()`** Change the three reads to `test.context.sanitize?.resources ?? true`, `?.ops ?? true`, `?.exit ?? true`.
- [ ] **Step 2: Direct callers** In `log-level-and-formats.test.ts` and `playwright-tests.test.ts`, add `sanitizeResources: true, sanitizeOps: true, sanitizeExit: true` to the definition object. In `create.test.ts`, change `Deno.test(name, async (t) => {...})` to the object form `{ name, sanitizeResources: true, sanitizeOps: true, sanitizeExit: true, fn: async (t) => {...} }`. The number of `Deno.` occurrences stays the same in each file.
- [ ] **Step 3: Run** `./run-tests.sh unit/harness-leaks.test.ts` → `ok | 2 passed | 0 failed`. Then every unit test file (POSIX: `./run-tests.sh --agent $(find unit -name '*.test.ts')`; PowerShell: `.\run-tests.ps1 --agent (Get-ChildItem unit -Recurse -Filter *.test.ts | Resolve-Path -Relative)`) and `smoke/create/create.test.ts smoke/logging/log-level-and-formats.test.ts smoke/extensions/install.test.ts smoke/preview/preview-reload.test.ts smoke/preview/preview-project-reload.test.ts smoke/jupyter/daemon.test.ts`. Record the tally and every failing test with its leak report. Do not fix anything in this step.
- [ ] **Step 4: Ratchet** `package/dist/bin/quarto run --dev tools/check-runtime-boundary.ts` → passes with the committed baseline (`tests` 776 / 176, `src` 87 / 8, or the values on the `main` the branch was cut from). A rise means a new file or edit wrote `Deno.`: remove it, do not accept the increase.
- [ ] **Step 5: Commit** `git add tests/test.ts tests/smoke/create/create.test.ts tests/smoke/logging/log-level-and-formats.test.ts tests/integration/playwright-tests.test.ts dev-docs/runtime-migration/HL-test-harness-leak-repair.md` and `git commit -m "tests: enable the Deno test sanitizers by default"`.
- [ ] **Step 6 (maintainer): Push** `git push upstream rt/HL-test-harness-leak-repair`.
- [ ] **Step 7 (maintainer): Open the draft PR** `gh pr create --draft --base main --title "tests: harness leak repair, sanitizers on by default"`. The pull request starts `test-smokes-parallel.yml` on Linux and Windows; no `gh workflow run` is needed.

### Task 4: Triage on the three OSes (at most two rounds)

**Files:** the failing test files; `tests/test.ts` only under rule D.

- [ ] **Step 1: List the failures** From Task 3 step 3 and the pull request's run, build a table in the Execution log: test file, OS, reported resource or op, first trace frame outside Deno and `@std`. Group rows with the same resource and frame into clusters. Read the leak reports from the job logs (`gh api repos/quarto-dev/quarto-cli/actions/jobs/<job-id>/logs`), not the step summary: Deno reports a leak after the harness's `fn` has returned, outside the code that writes summary rows (inferred from where the report points: the `Deno.test` call in `tests/test.ts`).
- [ ] **Step 2: Decide per cluster**
  - A. Frame in the harness (`tests/test.ts`, `tests/quarto-cmd.ts`, `tests/utils.ts`, `tests/verify.ts`): fix it there; never opt out.
  - B. Frame in a test file, and the fix is closing or awaiting what the test itself opened (a `close()`, an awaited status, a `clearTimeout`): fix the test.
  - C. Anything else in at most 10 test files (a leak inside `src/` reached in-process, a third-party library, an OS-specific handle): add `sanitize: { resources: false }` or `{ ops: false }` (only the flag that fails; a leaked timer fails both, so it takes `{ resources: false, ops: false }`) with a comment stating the resource and why the test cannot close it, and a row in the Execution log. `sanitize: { exit: false }` needs the call site of the exit in its comment.
  - D. If one `src/` leak cluster affects more than 10 test files, stop and ask the maintainer to make the choice in "Decisions needed". If the maintainer chooses rule D, do not add per-file opt-outs. In `test()`, default `resources` and `ops` to `test.type !== "smoke"` instead of `true` (an explicit `sanitize` still wins, `exit` stays `true`), state the cluster in a comment there, and add an `OPEN-DECISIONS.md` row naming PRs HL, 23 and 31 with the cluster table: the row "PRs 15, 16, 23 and 31, sanitizer checks" expects three `?? true` defaults, and PR 23's `registerTest` has no test type to carry this default, so the row says what replaces that check.
  - The two preview tests (`OPEN-DECISIONS.md`, row "PRs 15, 16, 23 and 31, sanitizer checks"): both close their WebSocket and await `stopPreview` in a `finally`. If either fails, name the resource that survives that cleanup in the log before choosing B or C.
  - Keep the existing `resources: false` in `install.test.ts`. If a rerun without the flag identifies the resource, name it in a comment and log the result. If no rerun was made, record `not re-measured`. If the rerun did not identify the resource, record that result instead.
- [ ] **Step 3: Run the touched files, format them, commit** `git add <each touched file> dev-docs/runtime-migration/HL-test-harness-leak-repair.md` and `git commit -m "tests: fix or opt out the tests that leak under sanitizers"`.
- [ ] **Step 4 (maintainer): Push** `git push upstream rt/HL-test-harness-leak-repair`.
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
- The whole-branch checks of README "How to execute a plan".

## Review checklist

- [ ] The timer is cleared in a `finally`, whatever `limit` is; the timeout message is unchanged.
- [ ] `LogFileHandler.destroy()` destroys the inner handler first; nothing else in `src/core/log.ts` changed.
- [ ] `false` still opts out for each of the three flags, through `mergeTestContexts` too.
- [ ] Every opt-out names its resource in a comment and in the Execution log, except as specified for `install.test.ts` in Task 4. No opt-out was added for a harness leak. Rule D, if used, has its `OPEN-DECISIONS.md` row.
- [ ] The Execution log quotes the leak report of Task 1 step 2.
- [ ] No new helper duplicates an existing one (`tests/utils.ts`, `tests/verify.ts`, `tests/unit/**/utils.ts`, `src/`); a helper needed by two new test files lives in one shared file.
- [ ] No code outside `src/deno_ral/` reaches `Deno` indirectly (through `globalThis`, `self` or `window`, by destructuring, or through an alias such as `const d = Deno`) to stay out of the ratchet count; a needed `Deno.` access is written as such and the baseline increase is accepted.
- [ ] Comments in `src/` and `tests/` state the current reason only: no plan or PR numbers ("until PR 25"), no description of what a later PR will change.

## Risks and rollback

- Many smoke tests leak through in-process Quarto: rule D bounds the work; unit tests, which PRs 15, 16 and 31 rely on, keep the sanitizers.
- `destroy()` now closes a second handle at logger cleanup in the CLI: a write after cleanup to the log file is dropped by `flush()`'s `this._file` guard, as it already is for the outer handler. The manual render in Verification covers `--log`.
- A sanitizer failure that appears on one OS only: CI on that OS is the evidence (README "How to execute a plan").
- Rollback: revert the Task 3 commit to turn the default off again; the Task 2 fixes are independent and can stay.

## Decisions needed

1. If a single `src/` leak cluster affects more than 10 test files, the maintainer chooses whether to apply rule D or fix the leak in this PR. Recommendation: apply rule D and record the leak for a follow-up. Fixing it here is outside this plan's scope, and four plans are waiting on this PR.

## Execution log

## Preparation notes (2026-12-14, `main` adcd282, re-checked on f79a11b)

Not yet a "Ready to launch" section (`PREPARE-A-PLAN.md`); facts already verified (this section sits at the end of the plan so that the line numbers cited by `OPEN-DECISIONS.md` rows stay valid):

- Every Context fact holds on `main`: `unitTest` keeps no timer id (`tests/test.ts:281-316`), the three `sanitize?.` reads have no default (`:542-544`), `LogFileHandler` (`src/core/log.ts:207`) overrides `flush`, `format`, `log` and not `destroy`; `@std/log@0.224.0` `FileHandler.setup()` and `destroy()` are as quoted (read from jsr).
- Under Deno 2.9.8 on Linux, a `Deno.test` with no sanitizer option passes with a leaked `setInterval`, and the same test with the three sanitizers on fails with a trace under `--trace-leaks`: the Windows measurement of the Context holds on Linux too.
- Task 1's code block compiles against `main`: `exec(cmd, { args, cwd, env })` returns `{ code, stdout: Uint8Array, stderr }` (`src/deno_ral/process.ts`), `stripAnsi` is exported by `src/tools/github.ts`, `fromFileUrl` by `src/deno_ral/path.ts`; `tests/test-conf.json` exists and the child arguments match `tests/unit/harness-failure-reporting.test.ts`.
- Baseline on `main`: `tests` 776 / 173 (the Context says 176; the three-OS bundle gate of #15509 lowered it).
- Still to fold before launch: the two `OPEN-DECISIONS.md` PR HL rows (rule D's row edit; leaks without a trace).
