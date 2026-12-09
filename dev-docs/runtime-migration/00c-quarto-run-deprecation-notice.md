# PR 00c: One-time notice that `.ts`/`.js` scripts will move from Deno to Node

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When `quarto run`, a project `pre-render`/`post-render` step or an `ipynb-filters` entry runs a `.ts` or `.js` script on Deno, Quarto prints, once per process, a warning that Quarto 1.12 runs such scripts on Node and links the migration page; `QUARTO_RUN_DENO_NOTICE=0` silences it.
**Phase:** 0. **Depends on:** 02 (landing order; this PR adds no `Deno.*` and keeps the ratchet unchanged). **Unblocks:** PR 35 (the notice text and the migration page name are the contract PR 35 fulfils); must ship in the 1.11 stable release (review decision 2).
**Branch:** `rt/00c-quarto-run-deprecation-notice`.
**Suggested executor:** Sonnet. One small module, one call site, a fixture project and two tests, all specified below.
**Size:** S (10 files: 1 new module, 1 call site, 1 unit test, 1 smoke test, 4 fixture files, the test runners, the changelog).
**Ships on:** Deno; the existing test suite must stay green.

## Spec

### Context

`REVIEW-2026-10-15.md` decision 2: 1.11 ships on Deno with a deprecation notice for `quarto run`; 1.12 ships on Node, where PR 35 runs `.ts`/`.js`/`.mjs`/`.mts` scripts with Node's type stripping, a `Deno` global shim for the common calls and `stdlib/*` modules, and `quarto install deno` as the escape hatch. Users wrote scripts against `Deno.*` and `stdlib/*` for years (`docs/projects/scripts.html#deno-scripts` on quarto.org). The notice gives them one stable release of warning. What is supported on Node, for which releases, with which author action, fallback and retirement is the supported migration surface matrix in PR 35 (Spec, "Supported migration surface"; this notice concerns its rows 4–6, scripts); the notice text below and the page it names say nothing the matrix does not.

Where `.ts`/`.js` scripts run today (verified): every caller goes through `handlerForScript` (`src/core/run/run.ts:16`), and `denoRunHandler` (`src/core/run/deno.ts:17-76`) is the handler for `.js`/`.ts`. Its callers are `quarto run <script>` (`src/command/run/run.ts:34-41`, reached from `src/quarto.ts:136-139`), project `pre-render`/`post-render` scripts (`src/command/render/project.ts:963-990`, extension-provided scripts included) and `ipynb-filters` (`src/core/jupyter/jupyter-filters.ts:64`). `quarto run --dev <script>` (repository tooling under `tools/`, `options.dev === true`) is internal and gets no notice.

Behaviour:

- Once per Quarto process: a project with both a `pre-render` and a `post-render` `.ts` script prints the notice once.
- Printed with `warning()` (three one-line calls, `llm-docs/error-messages.md`), so `--quiet` and `QUARTO_LOG_LEVEL` above `WARNING` hide it like any warning.
- `QUARTO_RUN_DENO_NOTICE=0` or `false` (any case, surrounding spaces ignored) disables it; unset, empty or any other value shows it.
- The text names the migration page `https://quarto.org/docs/projects/scripts-deno-to-node.html`. The page itself is created in `quarto-dev/quarto-web` (`docs/projects/scripts-deno-to-node.qmd`) before 1.11 ships; see the docs list in Task 4. Its 1.11 content is the notice's promise (scripts move to Node in 1.12, Deno stays available); its 1.12 content is rows 4–6 of PR 35's matrix with the "not available on Node" table, the version rule and the governing-lockfile table, filled in by PR 35 Task 7 (PR 34's `docs-updates.md` carries the row).

The test runners set `QUARTO_RUN_DENO_NOTICE=0` so the many fixtures with `.ts` project scripts (`tests/docs/project/prepost/*`, `tests/docs/websites/drafts/drafts-preprocessor`, `tests/docs/search/issue-10285`) do not trip `noErrorsOrWarnings` verifiers; the new smoke test sets it back to `1` for its own subprocesses.

### Scope

In: `src/core/run/deno-notice.ts`, one call in `src/core/run/deno.ts`, unit and smoke tests with a fixture project, `QUARTO_RUN_DENO_NOTICE=0` in `tests/run-tests.sh`, `tests/run-tests.ps1` and `tests/run-parallel-tests.sh`, a changelog entry, the quarto-web docs list in the PR description.

Out: any change to how scripts run (PR 35); a notice for `.py`, `.R`, `.lua` scripts (unchanged by the migration); a persisted "shown once per user" marker (see Decisions).

### Interfaces

`src/core/run/deno-notice.ts` (new):

```ts
/** Environment variable that disables the notice when set to "0" or "false". */
export const kRunDenoNoticeEnv = "QUARTO_RUN_DENO_NOTICE";

/** quarto.org page explaining how to move scripts from Deno to Node (created in quarto-web). */
export const kRunDenoMigrationUrl = "https://quarto.org/docs/projects/scripts-deno-to-node.html";

/** False for "0" and "false" (case-insensitive, trimmed); true otherwise, including undefined and "". */
export function denoRunNoticeEnabled(value: string | undefined): boolean;

/** The three lines of the notice for `script` (as given by the caller). */
export function denoRunNoticeLines(script: string): string[];

/** Returns a function that logs the notice through `log` the first time it is called with the notice
 * enabled (per `readEnv`), and does nothing on later calls. */
export function makeDenoRunNotice(
  readEnv: () => string | undefined,
  log: (line: string) => void,
): (script: string) => void;

/** The process-wide instance: reads QUARTO_RUN_DENO_NOTICE, logs with warning(). */
export const showDenoRunNotice: (script: string) => void;
```

Notice text (exact):

```
WARNING: Script 'pre.ts' runs on Deno. Starting with Quarto 1.12, TypeScript and JavaScript scripts run on Node instead.
WARNING: Scripts that use the Deno API (Deno.*) or 'stdlib/*' imports may need changes; see https://quarto.org/docs/projects/scripts-deno-to-node.html
WARNING: Set QUARTO_RUN_DENO_NOTICE=0 to hide this notice.
```

### Files

- Create: `src/core/run/deno-notice.ts`
- Modify: `src/core/run/deno.ts:21-35` (call `showDenoRunNotice(script)` unless `options?.dev`)
- Test: `tests/unit/run/deno-notice.test.ts` (new)
- Test: `tests/smoke/run/run-deno-notice.test.ts` (new)
- Create: `tests/docs/project/prepost/deno-notice/_quarto.yml`, `index.qmd`, `pre.ts`, `post.ts`
- Modify: `tests/run-tests.sh:70`, `tests/run-tests.ps1:60`, `tests/run-parallel-tests.sh:3`
- Modify: `news/changelog-1.11.md` (`## Commands`, new `### \`run\`` after `### \`check\``)
- Modify: `dev-docs/runtime-migration/README.md` (PR 00c row status)

### Acceptance criteria

- `quarto render tests/docs/project/prepost/deno-notice` with `QUARTO_RUN_DENO_NOTICE=1` prints the first notice line exactly once (the project has a pre-render and a post-render `.ts` script) and succeeds.
- The same render with `QUARTO_RUN_DENO_NOTICE=0` prints no notice line.
- `quarto run tests/docs/project/prepost/deno-notice/pre.ts` prints the notice once; `quarto run --dev tools/check-runtime-boundary.ts` prints none.
- `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent unit/run/deno-notice.test.ts $(find smoke/run -name '*.test.ts') smoke/project/project-prepost.test.ts` → all passed (`$(find smoke/run/ -name '*.test.ts')` includes the new `run-deno-notice.test.ts`).
- `quarto run --dev tools/check-runtime-boundary.ts` → `OK` with unchanged counts (the new module uses `getenv` from `src/core/env.ts`, not `Deno.env`; the new tests and fixtures add no `Deno.` occurrence to a counted scope).

## Plan

### Task 1: The notice module

**Files:**
- Create: `src/core/run/deno-notice.ts`
- Test: `tests/unit/run/deno-notice.test.ts`

- [x] **Step 1: Write the failing test**

Create `tests/unit/run/deno-notice.test.ts`:

```ts
/*
 * deno-notice.test.ts
 *
 * The one-time notice printed when a .ts/.js script runs on Deno
 * (src/core/run/deno-notice.ts).
 *
 * Copyright (C) 2026 Posit Software, PBC
 */

import { unitTest } from "../../test.ts";
import { assert, assertEquals, assertStringIncludes } from "../../asserts.ts";
import {
  denoRunNoticeEnabled,
  denoRunNoticeLines,
  kRunDenoMigrationUrl,
  kRunDenoNoticeEnv,
  makeDenoRunNotice,
} from "../../../src/core/run/deno-notice.ts";

// deno-lint-ignore require-await
unitTest("deno-notice - enabled unless 0 or false", async () => {
  assert(denoRunNoticeEnabled(undefined));
  assert(denoRunNoticeEnabled(""));
  assert(denoRunNoticeEnabled("1"));
  assert(denoRunNoticeEnabled("yes"));
  assert(!denoRunNoticeEnabled("0"));
  assert(!denoRunNoticeEnabled("false"));
  assert(!denoRunNoticeEnabled(" FALSE "));
});

// deno-lint-ignore require-await
unitTest("deno-notice - text names the script, Node, the page and the switch", async () => {
  const lines = denoRunNoticeLines("pre.ts");
  assertEquals(lines.length, 3);
  assertEquals(
    lines[0],
    "Script 'pre.ts' runs on Deno. Starting with Quarto 1.12, TypeScript and JavaScript scripts run on Node instead.",
  );
  assertStringIncludes(lines[1], kRunDenoMigrationUrl);
  assertEquals(lines[2], `Set ${kRunDenoNoticeEnv}=0 to hide this notice.`);
  assertEquals(kRunDenoMigrationUrl, "https://quarto.org/docs/projects/scripts-deno-to-node.html");
});

// deno-lint-ignore require-await
unitTest("deno-notice - logs once per instance, never when disabled", async () => {
  const logged: string[] = [];
  const notice = makeDenoRunNotice(() => undefined, (l) => logged.push(l));
  notice("pre.ts");
  notice("post.ts");
  assertEquals(logged.length, 3);
  assertStringIncludes(logged[0], "'pre.ts'");

  const silent: string[] = [];
  const disabled = makeDenoRunNotice(() => "0", (l) => silent.push(l));
  disabled("pre.ts");
  assertEquals(silent, []);
});
```

- [x] **Step 2: Run it and see it fail**

Run: `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent unit/run/deno-notice.test.ts`
Expected: FAIL at type-check time, `Module not found ".../src/core/run/deno-notice.ts"`.

- [x] **Step 3: Implement**

Create `src/core/run/deno-notice.ts`:

```ts
/*
 * deno-notice.ts
 *
 * One-time notice that TypeScript and JavaScript scripts run by `quarto run`,
 * project pre-render/post-render steps and ipynb-filters run on Deno today and
 * on Node from Quarto 1.12 (dev-docs/runtime-migration/00c-quarto-run-deprecation-notice.md).
 *
 * Copyright (C) 2026 Posit Software, PBC
 */

import { warning } from "../../deno_ral/log.ts";
import { getenv } from "../env.ts";

export const kRunDenoNoticeEnv = "QUARTO_RUN_DENO_NOTICE";

export const kRunDenoMigrationUrl =
  "https://quarto.org/docs/projects/scripts-deno-to-node.html";

export function denoRunNoticeEnabled(value: string | undefined): boolean {
  if (value === undefined) {
    return true;
  }
  const normalized = value.trim().toLowerCase();
  return normalized !== "0" && normalized !== "false";
}

export function denoRunNoticeLines(script: string): string[] {
  return [
    `Script '${script}' runs on Deno. Starting with Quarto 1.12, TypeScript and JavaScript scripts run on Node instead.`,
    `Scripts that use the Deno API (Deno.*) or 'stdlib/*' imports may need changes; see ${kRunDenoMigrationUrl}`,
    `Set ${kRunDenoNoticeEnv}=0 to hide this notice.`,
  ];
}

export function makeDenoRunNotice(
  readEnv: () => string | undefined,
  log: (line: string) => void,
): (script: string) => void {
  let shown = false;
  return (script: string) => {
    if (shown || !denoRunNoticeEnabled(readEnv())) {
      return;
    }
    shown = true;
    for (const line of denoRunNoticeLines(script)) {
      log(line);
    }
  };
}

export const showDenoRunNotice = makeDenoRunNotice(
  () => {
    const value = getenv(kRunDenoNoticeEnv, "");
    return value === "" ? undefined : value;
  },
  (line) => warning(line),
);
```

- [x] **Step 4: Run the test**

Run: `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent unit/run/deno-notice.test.ts`
Expected: `3 passed`.

- [x] **Step 5: Commit**

```bash
git add src/core/run/deno-notice.ts tests/unit/run/deno-notice.test.ts
git commit -m "Add the notice that .ts/.js scripts will run on Node in Quarto 1.12"
```

### Task 2: Show it from the Deno run handler

**Files:**
- Modify: `src/core/run/deno.ts`
- Create: `tests/docs/project/prepost/deno-notice/_quarto.yml`, `index.qmd`, `pre.ts`, `post.ts`
- Test: `tests/smoke/run/run-deno-notice.test.ts`

- [x] **Step 1: Create the fixture project**

`tests/docs/project/prepost/deno-notice/_quarto.yml`:
```yaml
project:
  type: default
  output-dir: _output
  pre-render: pre.ts
  post-render: post.ts
```
`tests/docs/project/prepost/deno-notice/index.qmd`:
```markdown
---
title: "deno-notice"
---

The pre-render and post-render scripts are TypeScript, run on Deno.
```
`tests/docs/project/prepost/deno-notice/pre.ts`:
```ts
console.log("deno-notice pre-render");
```
`tests/docs/project/prepost/deno-notice/post.ts`:
```ts
console.log("deno-notice post-render");
```

- [x] **Step 2: Write the failing smoke test**

Create `tests/smoke/run/run-deno-notice.test.ts`:

```ts
/*
 * run-deno-notice.test.ts
 *
 * .ts scripts run on Deno print a one-time notice about the move to Node in
 * Quarto 1.12; QUARTO_RUN_DENO_NOTICE=0 hides it. The test runners set it to 0
 * for the whole suite, so these tests set it explicitly for their subprocess.
 *
 * Copyright (C) 2026 Posit Software, PBC
 */

import { join } from "../../../src/deno_ral/path.ts";
import { existsSync, safeRemoveSync } from "../../../src/deno_ral/fs.ts";
import { execProcess } from "../../../src/core/process.ts";
import { assert, assertEquals } from "../../asserts.ts";
import { docs, quartoDevCmd } from "../../utils.ts";
import { quartoSpawnEnvOptions } from "../../quarto-cmd.ts";
import { unitTest } from "../../test.ts";

const projectDir = docs("project/prepost/deno-notice");
const kNoticeRe = /runs on Deno\. Starting with Quarto 1\.12/g;

async function quarto(args: string[], notice: string) {
  const result = await execProcess(
    {
      cmd: quartoDevCmd(),
      args,
      ...quartoSpawnEnvOptions({
        QUARTO_RUN_DENO_NOTICE: notice,
        QUARTO_LOG_LEVEL: "INFO",
      }),
    },
    undefined,
    undefined,
    undefined,
    true,
  );
  const output = (result.stdout ?? "") + (result.stderr ?? "");
  return { success: result.success, output, count: (output.match(kNoticeRe) ?? []).length };
}

const cleanup = () => {
  for (const dir of ["_output", ".quarto"]) {
    const path = join(projectDir, dir);
    if (existsSync(path)) {
      safeRemoveSync(path, { recursive: true });
    }
  }
  return Promise.resolve();
};

unitTest("run-deno-notice - pre and post .ts scripts print the notice once", async () => {
  const { success, output, count } = await quarto(["render", projectDir], "1");
  assert(success, output);
  assert(output.includes("deno-notice pre-render"), output);
  assert(output.includes("deno-notice post-render"), output);
  assertEquals(count, 1, output);
}, { teardown: cleanup });

unitTest("run-deno-notice - QUARTO_RUN_DENO_NOTICE=0 hides it", async () => {
  const { success, output, count } = await quarto(["render", projectDir], "0");
  assert(success, output);
  assertEquals(count, 0, output);
}, { teardown: cleanup });

unitTest("run-deno-notice - quarto run prints it", async () => {
  const { success, output, count } = await quarto(["run", join(projectDir, "pre.ts")], "1");
  assert(success, output);
  assertEquals(count, 1, output);
});
```

- [x] **Step 3: Run it and see it fail**

Run: `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent smoke/run/run-deno-notice.test.ts`
Expected: the first and third tests FAIL with `Values are not equal` (`0` actual, `1` expected); the second passes.

- [x] **Step 4: Call the notice from the handler**

In `src/core/run/deno.ts` add the import after line 15 (`import { quartoConfig } from "../quarto.ts";`):
```ts
import { showDenoRunNotice } from "./deno-notice.ts";
```
and replace lines 27-28
```ts
    // add deno std library (one time initialize cache on demand)
    const denoDir = initDenoCache();
```
with
```ts
    // user scripts (not repository tooling run with --dev) move to Node in 1.12
    if (!options?.dev) {
      showDenoRunNotice(script);
    }

    // add deno std library (one time initialize cache on demand)
    const denoDir = initDenoCache();
```

- [x] **Step 5: Run the tests**

Run: `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent smoke/run/run-deno-notice.test.ts unit/run/deno-notice.test.ts`
Expected: `6 passed`.

- [x] **Step 6: Commit**

```bash
git add src/core/run/deno.ts tests/smoke/run/run-deno-notice.test.ts tests/docs/project/prepost/deno-notice
git commit -m "Print the Deno-to-Node notice when a .ts/.js script runs

Covers quarto run, project pre-render/post-render and ipynb-filters
(all go through denoRunHandler); quarto run --dev is excluded."
```

### Task 3: Keep the suite quiet

**Files:**
- Modify: `tests/run-tests.sh:70`, `tests/run-tests.ps1:60`, `tests/run-parallel-tests.sh:3`

- [x] **Step 1: Set the switch in the runners**

In `tests/run-tests.sh` after line 70 (`export QUARTO_DEBUG=true`) add:
```bash
# fixtures run .ts project scripts; the Deno-to-Node notice (PR 00c) would trip
# noErrorsOrWarnings verifiers. smoke/run/run-deno-notice.test.ts re-enables it.
export QUARTO_RUN_DENO_NOTICE=0
```
In `tests/run-tests.ps1` after line 60 (`$Env:QUARTO_DEBUG = "true"`) add:
```powershell
# fixtures run .ts project scripts; the Deno-to-Node notice (PR 00c) would trip
# noErrorsOrWarnings verifiers. smoke/run/run-deno-notice.test.ts re-enables it.
$Env:QUARTO_RUN_DENO_NOTICE = "0"
```
In `tests/run-parallel-tests.sh` replace `quarto run run-parallel-tests.ts $*` with:
```bash
QUARTO_RUN_DENO_NOTICE=0 quarto run run-parallel-tests.ts $*
```

- [x] **Step 2: Run the suites that run .ts project scripts**

Run: `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent $(find smoke/run -name '*.test.ts') smoke/project/project-prepost.test.ts smoke/website/drafts.test.ts $(find smoke/search -name '*.test.ts')`
Expected: all passed, and `run-deno-notice.test.ts` still passes (its overlay sets the variable to `1` and `0` explicitly).

- [x] **Step 3: Commit**

```bash
git add tests/run-tests.sh tests/run-tests.ps1 tests/run-parallel-tests.sh
git commit -m "Silence the Deno-to-Node script notice in the test runners"
```

### Task 4: Changelog, docs list, status

**Files:**
- Modify: `news/changelog-1.11.md`
- Modify: `dev-docs/runtime-migration/README.md`

- [x] **Step 1: Open the PR as a draft and get its number**

Run: `git push -u origin rt/00c-quarto-run-deprecation-notice && gh pr create --draft --fill && gh pr view --json number -q .number`
Expected: the PR number (for example `15102`).

- [x] **Step 2: Add the changelog entry**

In `news/changelog-1.11.md`, under `## Commands`, after the `### \`check\`` entries, add:
```markdown
### `run`

- ([#15102](https://github.com/quarto-dev/quarto-cli/pull/15102)): `quarto run`, project `pre-render`/`post-render` scripts and `ipynb-filters` now print a one-time warning when they run a TypeScript or JavaScript script on Deno: starting with Quarto 1.12 these scripts run on Node, and scripts that use the `Deno` API or `stdlib/*` imports may need changes (see <https://quarto.org/docs/projects/scripts-deno-to-node.html>). Set `QUARTO_RUN_DENO_NOTICE=0` to hide the warning.
```
(with the PR number from Step 1).

- [x] **Step 3: Put the documentation list in the PR description**

Add to the PR description (these are `quarto-dev/quarto-web` changes, tracked there, required before 1.11 ships):
```markdown
Documentation (quarto-web):
- New page `docs/projects/scripts-deno-to-node.qmd` (URL https://quarto.org/docs/projects/scripts-deno-to-node.html), structured on rows 4–6 of the supported migration surface matrix (plan 35, Spec: plain scripts, `stdlib/*` scripts, Deno-native scripts; per row the supported releases, the author action, the fallback and the retirement): what changes in 1.12 (Node runs .ts/.js/.mjs/.mts scripts, TypeScript compiled per file by esbuild), the Deno API calls the compatibility shim covers, `stdlib/*` support and its "not available on Node" table, the version rule for `npm:`/`jsr:` imports, `quarto install deno` to keep running on Deno, and `QUARTO_RUN_DENO_NOTICE=0`. Engines are not on this page: rows 2–3 of the matrix go to `docs/extensions/engine.qmd#migrating-from-deno` (PR 36).
- `docs/projects/scripts.qmd`, section "Deno Scripts": a callout linking the new page.
- `docs/advanced/environment-vars.qmd` (or the page listing Quarto's environment variables): `QUARTO_RUN_DENO_NOTICE`.
```

- [x] **Step 4: Set the PR 00c row to `in progress` and commit**

```bash
git add news/changelog-1.11.md dev-docs/runtime-migration/README.md
git commit -m "Changelog: Deno-to-Node notice for .ts/.js scripts"
git push
```

## Verification

- `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent unit/run/deno-notice.test.ts $(find smoke/run -name '*.test.ts')` → all passed.
- `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent smoke/project/project-prepost.test.ts smoke/website/drafts.test.ts` → passed (suite-wide silence works).
- By hand: `package/dist/bin/quarto run tests/docs/project/prepost/deno-notice/pre.ts` prints the three `WARNING:` lines and `deno-notice pre-render`; with `QUARTO_RUN_DENO_NOTICE=0` only the script output.
- `package/dist/bin/quarto run --dev tools/check-runtime-boundary.ts` → `OK`, counts unchanged, and no notice.

## Review checklist

- [x] The notice is printed from `denoRunHandler.run` only, before the script starts, and never for `options.dev`.
- [x] Once per process: `makeDenoRunNotice` keeps the flag in its closure; `showDenoRunNotice` is the only process-wide instance.
- [x] Three `warning()` calls, each one line, none starting with `\n` (`llm-docs/error-messages.md`).
- [x] `0`/`false` disable it; nothing else does.
- [x] No `Deno.` in the new module, tests or fixtures (`getenv` from `src/core/env.ts`).
- [x] The URL is exactly `https://quarto.org/docs/projects/scripts-deno-to-node.html` in the code, the test, the changelog and the docs list.
- [x] The three test runners set `QUARTO_RUN_DENO_NOTICE=0`.

## Risks and rollback

- Users who run project scripts on every render see the warning on every render. Intended: it is a deprecation with a switch. If feedback says it is too noisy, Decision 1's alternative is a small follow-up.
- A downstream tool that parses Quarto's stderr strictly could see new lines. Warnings already go there; the switch covers it.
- The migration page must exist when 1.11 ships; until then the URL 404s. The PR description's docs list is the tracker; the release checklist owner checks it.
- Rollback: revert the commits; no data or configuration is written.

## Decisions needed

1. **Once per process vs. once per user.** This plan prints once per Quarto process. A persisted marker (for example a file in `quartoDataDir()`) would show it once per user, but would be shared across Quarto versions installed side by side (review S7) and is easy to miss in CI logs. Recommendation: once per process (this plan), with `QUARTO_RUN_DENO_NOTICE=0` for users who have read it.

## Execution log

### Step 0 (coordinator, 2026-12-09, `main` at `9230683b1`)

Dependencies: PR 02 merged (#15135). No `Plan defect:`/`Plan gap:` item names this plan. Rows of `OPEN-DECISIONS.md` that apply: release correction (1.12 → 1.13), changelog placement, maintainer actions, status steps, pushes, push remote, and the two PR 00c rows added by this step (directory staging, code comments). Windows review: readiness "Conventions" (W01, W02), no plan edit.

Citations, classified against `main`:

| Plan citation | Now | Class |
|---|---|---|
| `src/core/run/run.ts:16` `handlerForScript` | `:16` | same |
| `src/core/run/deno.ts:17-76` `denoRunHandler` | `:22-80` | moved (PR 14 added the `env` import at `:20`) |
| `src/core/run/deno.ts:15` import anchor `quartoConfig` | `:19` | moved; add the `deno-notice.ts` import after it |
| `src/core/run/deno.ts:27-28` replaced block | `:32-33`, text identical | moved |
| `src/command/run/run.ts:34-41` | `:34-43` (`env`, `dev` passed to `handler.run`) | moved |
| `src/quarto.ts:136-139` run passthrough | `:138-140` | moved |
| `src/command/render/project.ts:963-990` pre/post-render | `:970-1000` | moved |
| `src/core/jupyter/jupyter-filters.ts:64` | `:64` | same |
| `tests/run-tests.sh:70` `export QUARTO_DEBUG=true` | `:70` | same |
| `tests/run-tests.ps1:60` `$Env:QUARTO_DEBUG = "true"` | `:60` | same |
| `tests/run-parallel-tests.sh:3` | `:3` | same |
| `news/changelog-1.11.md` | `news/changelog-1.12.md` (`QUARTO_VERSION=1.12`) | changed (rows above) |

APIs the code blocks use, checked on `main`: `getenv(name, default)` (`src/core/env.ts:10`), `warning` (`src/deno_ral/log.ts:14`), `execProcess(options, stdin, mergeOutput, stderrFilter, respectStreams, timeout)` with stdout and stderr piped and returned (`src/core/process.ts:63`), `quartoDevCmd` (`tests/utils.ts:274`), `docs` (`tests/utils.ts:257`), `quartoSpawnEnvOptions` (`tests/quarto-cmd.ts:92`), `existsSync` and `safeRemoveSync` (`src/deno_ral/fs.ts`), `unitTest(name, fn, context)` with `teardown` (`tests/test.ts:281`). `QUARTO_RUN_DENO_NOTICE` is not in `tests/binary-mode-strip-env.txt`, so the runners' value reaches binary-mode spawns. `runQuarto()` (`tests/quarto-cmd.ts:384`) is not a replacement for the smoke test's `quarto()` helper: in dev mode it renders in-process, so it captures no output and would share the once-per-process flag across tests.

Code-block audit: no indirect `Deno` access, no `Deno.*` call in a `src` block, no mechanical rewrite, no formatting step. The README comment rule and the staging rule are the two PR 00c rows above.

Corrected instructions (the plan text above stays unchanged; follow these where they differ):

- Release (row "PR 00c, Phase 1 plans, …"): every "1.12" that names the Node release becomes "1.13": the notice's first line in Interfaces, the unit test's expected line, `denoRunNoticeLines`, the smoke test's `kNoticeRe` (`/runs on Deno\. Starting with Quarto 1\.13/g`), the header comments of `deno-notice.ts` and `run-deno-notice.test.ts`, the `deno.ts` comment (`move to Node in 1.13`), the Task 1 commit message and the changelog text. "Before 1.11 ships" in the Task 4 Step 3 docs list becomes "before 1.12 ships".
- Changelog (row "PRs 00c, 06 and 07, changelog placement"): the entry goes in `news/changelog-1.12.md`, under `## Commands`, in a new `### \`quarto run\`` subsection after `### \`quarto render\``.
- Task 4 (maintainer-actions, status, push and push-remote rows): Step 1 is the maintainer's (push to `upstream`, open the draft PR); the executor stops before it. Step 2 runs in the next session with the PR number. Step 4 skips the README edit (this step set the row to `in progress`), stages `news/changelog-1.12.md` only, and does not push.
- Task 1 Step 2 fails at module load (the module does not exist yet): a characterisation start, not a behaviour test. Task 2 Step 3 is the failing behaviour test.

### Task 1: The notice module

- Steps 1–2: added `tests/unit/run/deno-notice.test.ts` with the step-0 version correction, then ran the Windows PowerShell runner with the worktree's `package/dist/bin` first on `PATH`, `QUARTO_TESTS_NO_CONFIG=true`, and `--agent unit/run/deno-notice.test.ts`.
  The expected characterisation start exited 1 at module load, before any behaviour test ran: `TS2307 [ERROR]: Cannot find module '.../src/core/run/deno-notice.ts'.`, followed by two `TS7006` errors for the callbacks whose contextual types were unavailable, `Found 3 errors.`, and `error: Type checking failed.`
  This is the planned missing-module failure, not a failing behaviour test.
- Steps 3–4: added `src/core/run/deno-notice.ts` with the step-0 version and header-comment corrections. The same test command exited 0 with `ok | 3 passed | 0 failed (167ms)`.
- Formatting: with both new files marked intent-to-add, `git diff --shortstat -- src/core/run/deno-notice.ts tests/unit/run/deno-notice.test.ts` printed `2 files changed, 114 insertions(+)` before formatting.
  `package/dist/bin/tools/x86_64/deno.exe fmt src/core/run/deno-notice.ts tests/unit/run/deno-notice.test.ts` printed `Checked 2 files`; the shortstat afterward was `2 files changed, 123 insertions(+)` because the formatter reflowed long lines in the new test.
  The post-format test run exited 0 with `ok | 3 passed | 0 failed (196ms)`; `git diff --check` passed. The reuse search found no pre-existing definitions of the new module's exports.
- Deviations: used the Windows PowerShell runner and `.exe` formatter as required; applied the step-0 corrections and ran the planned test again after formatting. No implementation changes beyond the planned code and its formatting.
- Outstanding: none in Task 1. Tasks 2–4 remain unticked for later sessions; no maintainer-reserved step occurs in Task 1.

### Task 2: Show it from the Deno run handler

- Steps 1–3: created the four-file fixture project and `tests/smoke/run/run-deno-notice.test.ts` with the step-0 version correction, then ran the Windows PowerShell runner with the worktree's `package/dist/bin` first on `PATH`, `QUARTO_TESTS_NO_CONFIG=true`, and `--agent smoke/run/run-deno-notice.test.ts`.
  The planned failing behaviour test exited 1: the pre/post-render and `quarto run` cases each reported `Values are not equal` with actual `0` and expected `1`, while the opt-out case passed; the tally was `FAILED | 1 passed | 2 failed (35s)`.
- Steps 4–5: imported `showDenoRunNotice` in `src/core/run/deno.ts` and called it for non-`--dev` scripts before Deno cache initialization. The runner with `--agent smoke/run/run-deno-notice.test.ts unit/run/deno-notice.test.ts` exited 0 with `ok | 6 passed | 0 failed (23s)`.
- Formatting: with the new TypeScript files marked intent-to-add, `git diff --shortstat` over the four changed code files printed `4 files changed, 77 insertions(+)` before formatting.
  `package/dist/bin/tools/x86_64/deno.exe fmt src/core/run/deno.ts tests/smoke/run/run-deno-notice.test.ts tests/docs/project/prepost/deno-notice/pre.ts tests/docs/project/prepost/deno-notice/post.ts` printed `Checked 4 files`; the shortstat afterward was `4 files changed, 91 insertions(+)` because the formatter reflowed the new smoke test. No existing lines outside the planned handler change were reformatted.
  The post-format test run exited 0 with `ok | 6 passed | 0 failed (47s)`; `git diff --check` passed.
- Boundary check: `package/dist/bin/quarto.cmd run --dev tools/check-runtime-boundary.ts` exited 1 with `src 87 (baseline 85), tests 776 (baseline 775)`. The increases are caused by the prose `Deno.` in the notice strings, which stay verbatim by maintainer decision. Baseline acceptance is a maintainer step before merge; `--update-baseline` was not run.
- Deviations: test file reflowed by deno fmt: wrapped calls, trailing commas.
- Outstanding: none in Task 2. Tasks 3–4 remain unticked for later sessions; Task 4's maintainer-reserved PR and documentation steps remain untouched.

### Task 3: Keep the suite quiet

- Step 1: set `QUARTO_RUN_DENO_NOTICE=0` in `tests/run-tests.sh`, `tests/run-tests.ps1` and `tests/run-parallel-tests.sh`, with the step-0 comment correction (no `(PR 00c)`).
- Step 2: ran the Windows PowerShell runner with the worktree's `package/dist/bin` first on `PATH`, `QUARTO_TESTS_NO_CONFIG=true`, and `--agent smoke/run/command-passthrough.test.ts smoke/run/run-deno-notice.test.ts smoke/run/run-script.test.ts smoke/run/stdlib-run-version.test.ts smoke/project/project-prepost.test.ts smoke/website/drafts.test.ts smoke/search/check-search-index.test.ts`.
  The command exited 0 with `ok | 24 passed | 0 failed | 1 ignored (5m16s)`; `run-deno-notice.test.ts` still passed with its explicit per-subprocess setting.
- Review: `git diff --check` passed. No formatter was run; the edits are limited to the planned lines in the three runner scripts.
- Deviations: used the Windows PowerShell runner and expanded both `find` substitutions to explicit test-file lists as required.
- Deviations: maintainer decision: commit the fixture's generated .gitignore (extra commit after Task 3)
- Outstanding: none in Task 3. Task 4 remains unticked; its maintainer-reserved PR and documentation steps remain untouched.

### Review follow-up (Tasks 2–3)

- Maintainer decision: the smoke test reuses existing helpers. `quartoDevBinCmd()` (`tests/quarto-cmd.ts`) replaces `quartoDevCmd()`: in dev mode it names this checkout's `package/dist/bin/quarto.cmd` instead of resolving `quarto.cmd` through `PATH`; both return `QUARTO_TEST_BIN` in binary mode. `removeIfExists()` (`src/core/path.ts`) replaces the inline `existsSync`/`safeRemoveSync` teardown.
- Maintainer decision: `.vscode/launch.json` "Run Quarto test" sets `QUARTO_RUN_DENO_NOTICE=0`, as the runners do, since it launches `deno test` directly.
- `--agent smoke/run/run-deno-notice.test.ts unit/run/deno-notice.test.ts` with the dev bin first on `PATH`: `ok | 6 passed | 0 failed (30s)`. `--agent smoke/run/run-deno-notice.test.ts` with `PATH` resolving `quarto.cmd` to another checkout's build: `ok | 3 passed | 0 failed (37s)`. `deno fmt --check` on the test: `Checked 1 file`.
- Deviations: the two decisions above; `.vscode/launch.json` is not in the plan's file list.

### Review follow-up: Quarto's own scripts

- Finding: Typst output runs the bundled `src/resources/scripts/juice.ts` through `quarto run` (without `--dev`) once per raw HTML table (`src/resources/filters/normalize/astpipeline.lua:67-69`), so a document with no user scripts printed the notice once per table. The Spec's caller list missed this Lua caller.
- Maintainer decision: no notice for scripts under `resourcePath()`. `src/core/run/deno.ts` checks `isSubdir(resourcePath(), script)` (`src/deno_ral/fs.ts`) next to the `--dev` check. New smoke test "Quarto's own scripts do not print it" renders `tests/docs/run/deno-notice-internal/raw-html-table.qmd` (Typst, one raw HTML table) with the notice enabled.
- RED: `--agent smoke/run/run-deno-notice.test.ts` gave `FAILED | 3 passed | 1 failed (43s)`: the new test failed on `assertEquals(count, 0)`, with `WARN: Script '...\src\resources\scripts\juice.ts' runs on Deno. ...` in its output.
- GREEN: `--agent smoke/run/run-deno-notice.test.ts unit/run/deno-notice.test.ts` gave `ok | 7 passed | 0 failed (51s)`. `deno fmt --check` on both changed files: `Checked 2 files`. Boundary: `src 87 (baseline 85)`, `tests 776 (baseline 775)`, unchanged since Task 2.
- Deviations: the `--dev`-only guard of Task 2 Step 4 also skips Quarto's own scripts; a fixture and a fourth smoke test beyond the plan.
- Follow-up from review: project `pre-render`/`post-render` scripts and `ipynb-filters` pass the script relative to `options.cwd` (`src/command/render/project.ts:995-999`, `src/core/jupyter/jupyter-filters.ts:64-66`), so the check resolved `pre.ts` against the CLI's working directory, and a render run from inside the resources directory hid the notice for the user's own hooks. The check now resolves the script against `options.cwd`. New smoke test "project scripts print it when quarto runs from Quarto's resources" renders the fixture project from `src/resources`. RED: `FAILED | 4 passed | 1 failed (1m2s)`, count `0` actual vs `1` expected. GREEN: `ok | 8 passed | 0 failed (42s)` with the unit test. Boundary unchanged (`src 87`, `tests 776`). The `deno.ts` comment now states the current rule instead of the future runtime switch.
- Follow-up from review: in binary mode (`QUARTO_TEST_BIN`) that test started Quarto from the checkout's `src/resources`, outside the installed binary's share directory, so it could not catch the bug there. It now takes the directory from the launcher under test (`quarto --paths`, second line). With the `deno.ts` fix reverted: `FAILED | 4 passed | 1 failed (1m13s)`, count `0` vs `1`; restored: `ok | 8 passed | 0 failed (48s)` with the unit test. Dev mode only; binary mode not run here.
- Follow-up from review: the `quarto run` smoke case now also asserts that stdout is only the script's output (`deno-notice pre-render`), so a notice moved onto stdout would fail it; callers such as `ipynb-filters` and `juice.ts` read the script's stdout. The behaviour was already right (by hand: the notice is on stderr, stdout holds only the script line), so this guard passes on the current code: `ok | 8 passed | 0 failed (1m1s)` with the unit test.

### Task 4: Changelog, docs list, status

- Step 2: added the changelog entry as a new `### \`quarto run\`` section under `## Commands` in `news/changelog-1.12.md`, after the `### \`quarto render\`` section and before `## Extensions`, linking PR 15490. The entry keeps the plan's substance (one-time warning for `quarto run`, project `pre-render`/`post-render` scripts and `ipynb-filters`; `Deno` API and `stdlib/*` changes; the migration page; `QUARTO_RUN_DENO_NOTICE=0`) and adds a clause that Quarto's own bundled scripts never show it, which matches the `isSubdir(resourcePath(), ...)` check in `src/core/run/deno.ts`.
- Deviations: the changelog file is `news/changelog-1.12.md`, not `changelog-1.11.md` (the plan's file is stale); the entry says "starting with Quarto 1.13", matching `src/core/run/deno-notice.ts`, not 1.12; the PR number is 15490, not the example `15102`.
- Skipped: Step 1, because the PR is already open; Step 3, because the documentation list is already in the PR description; Step 4's README edit, because the PR 00c row is already `in progress`.
- Follow-up from review: the notice and the changelog said scripts "run on Node instead" from 1.13, but plan 35 makes Node the default and keeps `QUARTO_RUN_RUNTIME=deno` / `script-runtime: deno` (Spec matrix row 4, no end date). Both now say "run on Node by default". RED: unit test with the new expected line `FAILED | 2 passed | 1 failed (191ms)` on the old text; GREEN: `ok | 8 passed | 0 failed (55s)` with `smoke/run/run-deno-notice.test.ts`. Boundary unchanged (`OK`).
- Step 4: committed as `4ad4722f1`, ticked at wrap-up.

### Wrap-up (coordinator, 2026-12-09, at `32a28734e`)

- Branch: `daca18fe3` (step 0), one commit per plan commit step (`492abb19b`, `4a3232099`, `31c1880d0`, `4ad4722f1`), the fixture `.gitignore` decision (`f20ccef7a`, `92400a2ed`), review follow-ups (`9a1be4ef4`, `9eb5e23fc`, `52422ce21`, `a4c11e5d4`, `29baaf643`, `32a28734e`) and the baseline acceptance (`07d4ab5c5`). No commits on `upstream/main` since the branch point.
- Reruns: `--agent unit/run/deno-notice.test.ts smoke/run/run-deno-notice.test.ts` gave `ok | 8 passed | 0 failed (1m8s)`, and the runner log has 0 `runs on Deno` lines. `quarto run --dev tools/check-runtime-boundary.ts` gave `OK: no count exceeds the baseline.` with `src 87 (baseline 87)` and `tests 776 (baseline 776)`. `smoke/project/project-prepost.test.ts`, `smoke/website/drafts.test.ts` and `smoke/search/check-search-index.test.ts` last ran locally at `9a1be4ef4` (`27 passed`). The `deno.ts` guard changed after that, and it runs for every `.js`/`.ts` project script the Deno handler runs, so the PR's CI runs are the check for these suites.
- Review checklist: ticked. The `Deno.` item holds for calls only. Three prose strings stay, as decided after Task 1 (`deno-notice.ts:29-30`, `deno-notice.test.ts:39`). The guard in `deno.ts` also skips scripts under `resourcePath()`, a review decision beyond the first item.
- Verification and the Interfaces text say `WARNING:`. Quarto's logger prints `WARN:` (`src/core/log.ts`), and the PR description quotes `WARN:`. The changelog does not quote the prefix.
- The Context says PR 35 runs scripts "with Node's type stripping". PR 35 compiles each file with esbuild instead, because type stripping does not elide type-only imports (`35-user-scripts-compat.md`, "Verified facts"). Neither the code nor the PR description repeats the claim.
- Findings for other plans, recorded in `OPEN-DECISIONS.md`: PR 25 (the counter counts `Deno.` inside strings) and PR 35 Task 4 Step 5 (what removing this notice involves).
