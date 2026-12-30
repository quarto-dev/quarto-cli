# PR 14b: Coverage first: preview reload (document and website), Jupyter daemon, inspect through a pipe, process-group and Windows tree kill

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the five automated tests that the riskiest Phase 1 and Phase 2 rewrites are gated on (preview server end to end for a single document and for a website project, Jupyter kernel daemon reuse, `quarto inspect` through a pipe, killing a process tree: through its group on POSIX, through `taskkill /T` on Windows), all passing on Deno on the three CI OSes before any of those rewrites starts.
**Phase:** 1, before PR 15. **Depends on:** PR 02 (`tests/asserts.ts`; the `tests` ratchet scope), PR 08 (`spawn`, `exec`, `killProcess`, `SpawnOptions.detached` in `src/deno_ral/process.ts`), PR 09 (`src/deno_ral/temp.ts`, `fs.ts` read/write/remove/stat). **Unblocks:** PR 15, PR 16, PR 17, PR 28, PR 29, PR 32 (the Node run of these suites).
**Branch:** `rt/14b-coverage-first`.
**Suggested executor:** Opus. Five end-to-end tests around child processes, sockets and timing; the hard part is making them deterministic (mtime granularity, bind races, zombies, Windows tree kills), not writing them.
**Size:** S. 5 new test files, 2 new test helper modules, 1 new fixture document, 1 rules file edited.
**Ships on:** Deno; the existing test suite must stay green. These tests are coverage, not features: every one passes on `main` once PRs 02, 08 and 09 are in, on Linux, macOS and Windows (the suite runs on `ubuntu-latest` and `windows-latest` per PR, `test-smokes.yml`).

## Spec

### Context

`REVIEW-2026-10-15.md` S4: PRs 15, 16, 17, 28 and 29 rewrite the preview server, the WebSocket reload channel, the file watchers, the Jupyter kernel TCP transport and process-tree handling, and each cited a test that does not exist. `.claude/rules/preview/overview.md` states that no automated test starts the preview server. Every Jupyter smoke test passes `--no-execute-daemon` (`tests/smoke/jupyter/cache.test.ts:22,26,64,68`, `issue-10097.test.ts:19`, `issue-11990.test.ts:23`, `issue-12374.test.ts:17`), and the default (`src/execute/jupyter/jupyter.ts:475-482`) is `isInteractiveSession() && !runningInCI()`, false in CI, so `connectToKernel`/`denoConnectToKernel` (`src/execute/jupyter/jupyter-kernel.ts:374-491`) run in no test. S6: Deno writes stdout synchronously, Node's pipes are asynchronous and `process.exit()` truncates them, so `quarto inspect | head`/`| jq` is a regression surface with no test. S8 and PR 28: the preview server's external-process stop (`src/preview/preview-server.ts:73-79`, `Deno.kill(-process.pid, "SIGTERM")`) and `tests/quarto-cmd.ts:206-330` (`killProcessTree`, whose comment says avoiding its race "would require process-group support") depend on process-group semantics that PR 28 reimplements on `node:child_process`.

Facts the tests rely on (verified on `main` at `b86f98d`):

- `quarto preview <file> --no-browser --port <p>` renders, prints `Browse at http://localhost:<p>/` through `info()` on stderr (`src/core/previewurl.ts:65`), then binds `Deno.serve` on `127.0.0.1:<p>` (`src/command/preview/preview.ts:288`; `host` defaults to `kLocalhost` = `127.0.0.1`, `src/core/port-consts.ts`). Any request with `Upgrade: websocket` on any path reaches `httpDevServer` (`src/core/http-devserver.ts:115-117`, `preview.ts:772-773`).
- On a source change the polling watcher (`src/core/watch.ts`, interval `max(200, files)` ms, mtime comparison) re-renders; the render broadcasts `render:start:<lastRenderTime>` and `render:stop:<success>` (`http-devserver.ts:77-84`), and the output-file watch then sends `reload` (`http-devserver.ts:182-187`, queued behind the render in `preview.ts:628-636`). `log:<json>` messages are interleaved.
- `SIGTERM` runs `abend` → `exitWithCleanup(1)` (`src/core/main.ts:33-37,79-81`). The POSIX launcher `package/scripts/common/quarto:203-209` runs Deno as a child without `exec`, so signalling only the launcher's pid would orphan Deno; the test signals the process group.
- `messageStartingKernel` prints `Starting <kernelspec> kernel...` only when a new kernel daemon is started (`jupyter-kernel.ts:417-420,493-495`); a render that reaches an existing daemon prints nothing of the kind. `--execute-daemon` consumes the next argument as seconds (`src/command/render/flags.ts:234-240`); `--no-execute-daemon` makes the render one-shot, and the one-shot path first sends `abort` to an existing daemon (`jupyter-kernel.ts:37,151-172`).
- `quarto inspect <dir>` writes its JSON with one `writeStdoutSync` call (`src/command/inspect/cmd.ts:62-66`; re-checked at `74b5e51ed`). That call is `writeAllSync` in `src/deno_ral/process.ts`, which loops on short writes and returns quietly on `BrokenPipe` (`process.ts:258`); `quarto inspect <dir> <file>` writes the same bytes (`outputJson + "\n"`) to a file.
- Deno 2.7.14's `Deno.Command` option `detached: true` calls `setsid()` in the child on POSIX and sets `DETACHED_PROCESS`/new group on Windows (`ext/process/lib.rs` at `v2.7.14`, lines 561-562 and 685-689), so PR 08's `SpawnOptions.detached` exists on Deno today and a process group can be created without any new runtime feature.
- The largest project under `tests/docs` by number of inputs is `tests/docs/smoke-all/typst/margin-layout` (86 `.qmd` files; `find tests/docs -name _quarto.yml` then counting inputs per directory). Its `.quarto/` is gitignored (`tests/docs/smoke-all/typst/margin-layout/.gitignore:1`).
- A website project previews through `src/project/serve/serve.ts`, not `preview.ts`: it renders the whole project, prints `Watching files for changes` then `Browse at http://localhost:<p>/` (`serve.ts:328,366-370`, the same `printBrowsePreviewMessage`), serves the output directory and answers WebSocket upgrades through `previewControlChannelRequestHandler` → `watcher.handle(req)` (`serve.ts:409-418,801`). A change to an input re-renders the project and `devServer.reloadClients(target)` sends `reload<target>` (`src/project/serve/watch.ts:272-335`, debounced 100 ms); `render:start`/`render:stop` come from the same `HttpDevServerRenderMonitor` as the single-document path (`http-devserver.ts:76-84`). The server writes its pid to `<project>/.quarto/preview/lock` and removes it on cleanup (`serve.ts:896-926`).
- The Windows launcher `package/scripts/windows/quarto.cmd:168-171` runs `deno.exe` as a child of `cmd.exe` (there is no `exec` in batch), so a kill addressed to the launcher's pid orphans Deno, exactly as on POSIX. `tests/quarto-cmd.ts:213-257` already ends test processes with `taskkill /PID <pid> /T /F`. `taskkill /T` walks the parent-pid tree at the moment it runs (it does not use process groups, so it works whether or not the root was spawned `detached`); it exits 128 when the pid does not exist. `tasklist /FI "PID eq <pid>" /NH /FO CSV` prints one CSV row for a live process and a localized "no tasks" line, no CSV row, otherwise; exit 0 in both cases. A child spawned `detached` on Windows has no console, so console programs it starts write nowhere (W06/W07 of `REVIEW-2026-10-21-windows.md`, measured): the Windows cases spawn without `detached`. `SIGTERM` listeners never fire on Windows (PR 08, `onSignal`), so Quarto's `abend` → `exitWithCleanup(1)` path cannot be driven from a test there.
- PR 08's `killProcess(pid, signal)` runs `taskkill /PID <-pid> /T /F` for a negative pid on Windows (the tree rooted at `-pid`) and `Deno.kill` otherwise; `preview-server.ts` stops the external preview server with `killProcess(-pid)` on every OS. PR 28 keeps that contract on `node:child_process` (`nodeSpawnSync("taskkill", ...)`), which is why the Windows case below is PR 28's Windows gate.

#### Windows coverage (review R10, triage A5)

The first draft ignored five of the six tests on Windows and PRs 28 and 34 still cited the suite as Windows evidence. This version runs the preview tests (document and website) and a Windows process-tree test on Windows, and states what has no Windows equivalent:

| POSIX assertion | Windows | Mechanism |
|---|---|---|
| The grandchild is in the group the detached child leads (`ps -o pgid=`) | no equivalent: Windows process groups are not observable from `tasklist`; the tree kill is asserted instead | n/a |
| `killProcess(-pid, "SIGKILL")` ends the group; the grandchild is gone (`ps -o stat=`) | `killProcess(-pid)` runs `taskkill /PID <pid> /T /F` on a non-detached runtime child (`deno eval`) and its `ping` grandchild; the grandchild is gone (`tasklist /FI "PID eq"`) | different mechanism, same test file, `process-group.test.ts` |
| Without `detached` the child stays in the caller's group | no equivalent (same reason as the first row) | n/a |
| `SIGTERM` to the preview's group → `abend` → exit 1, port released | `killProcess(-pid)` ends the `cmd.exe` + `deno.exe` tree with `taskkill /F`; exit is non-zero, port released. The graceful `abend` path is POSIX-only coverage | different mechanism, same test, `preview-reload.test.ts` and `preview-project-reload.test.ts` |
| `quarto inspect \| head -c 1` exits 0 without EPIPE; `\| wc -c` sees every byte | no CLI equivalent in this PR (needs `bash`, `head`, `wc`); PR 28 covers closed stdout/stderr on Windows at the process-layer level | n/a |

The Jupyter daemon test and both preview tests are the same code on every OS.

### Scope

In:
- `tests/process-helpers.ts`: `waitFor`, `collectText`, `processGroupOf` (POSIX), `isProcessGone` (`ps` on POSIX, `tasklist` on Windows).
- `tests/smoke/preview/preview-helpers.ts`: `startPreview`, `connectWebSocket`, `closeWebSocket`, `stopPreview` (shared by the two preview tests).
- `tests/unit/process-group.test.ts` (3 tests: two POSIX group tests, one Windows tree-kill test).
- `tests/smoke/preview/preview-reload.test.ts` (1 test, every OS).
- `tests/smoke/preview/preview-project-reload.test.ts` (1 test, every OS: a generated two-page website).
- `tests/smoke/jupyter/daemon.test.ts` (1 test, every OS) and its fixture `tests/docs/jupyter/daemon/daemon.qmd`.
- `tests/smoke/inspect/inspect-pipe.test.ts` (2 tests, POSIX: the largest `tests/docs` project, and a generated project whose output is over 1 MiB so the pipe is guaranteed to fill).
- `.claude/rules/preview/overview.md`: the "Verifying a preview change" paragraph names the two preview tests.

Out:
- Windows for the pipe tests and the two POSIX process-group tests (`ignore: isWindows`, reasons in each file and in the table above): no `bash`/`head`/`wc`, and no observable process groups. Everything else runs on Windows.
- Browser-side reload (Playwright), `quarto preview` inside RStudio or VS Code, an external `serve:` command in a project (manual: `/quarto-preview-test` skill).
- Any change under `src/`.
- Changelog: tests and an agent rule only, no user-visible change.

### Interfaces

No `src/` interface changes. `tests/process-helpers.ts` (new):

```ts
/** Polls `predicate` every 100 ms; rejects with `describe()` in the message after `timeoutMs`. */
export function waitFor(
  predicate: () => boolean | Promise<boolean>,
  timeoutMs: number,
  describe: () => string,
): Promise<void>;
/** Appends the decoded text of `stream` to `sink` until the stream ends. */
export function collectText(stream: ReadableStream<Uint8Array> | null, sink: string[]): Promise<void>;
/** POSIX only: process group id of `pid` (`ps -o pgid=`), undefined when the process is gone. */
export function processGroupOf(pid: number): Promise<number | undefined>;
/** True when `pid` no longer exists or is a zombie: `ps -o stat=` on POSIX,
 *  `tasklist /FI "PID eq <pid>" /NH /FO CSV` on Windows. */
export function isProcessGone(pid: number): Promise<boolean>;
```

`tests/smoke/preview/preview-helpers.ts` (new, shared by the two preview tests):

```ts
export interface PreviewRun {
  child: ChildProcess;
  port: number;
  /** stderr and stdout so far, for failure messages. */
  log: () => string;
  /** Resolves when both pipes have closed. */
  collected: Promise<void>;
}
/** Spawns `quarto preview <args> --no-browser --port <free port>` in `cwd`
 *  (detached on POSIX only) and waits for "Browse at" on stderr (60 s). */
export function startPreview(cwd: string, args: string[]): Promise<PreviewRun>;
/** Connects a WebSocket client to the preview server, retrying until it accepts. */
export function connectWebSocket(url: string, timeoutMs: number): Promise<WebSocket>;
export function closeWebSocket(ws: WebSocket): Promise<void>;
/** Ends the preview: killProcess(-pid, "SIGTERM") (POSIX: the group; Windows:
 *  taskkill /T on the cmd.exe + deno.exe tree), waits for the exit status and
 *  asserts it is not success and that the port is released within 10 s. A
 *  kill error other than "no such process" ends the direct child and is
 *  rethrown, so a broken stop fails the test instead of hanging it. */
export function stopPreview(run: PreviewRun): Promise<void>;
```

Assumptions (stated so the executor can check them first): PR 08 landed `spawn(cmd, { args, cwd, env, clearEnv, stdin, stdout, stderr, detached })` returning `ChildProcess` (`pid`, `stdout`, `stderr`, `status: Promise<ExitStatus>`), `exec(...)` returning `ExecOutput`, `killProcess(pid, signal)` with a negative pid addressing a process group on POSIX and running `taskkill /PID <-pid> /T /F` on Windows; PR 09 landed `makeTempDirSync` in `src/deno_ral/temp.ts` and `writeTextFileSync`, `readTextFileSync`, `removeSync`, `statSync`, `mkdirSync`, `existsSync` in `src/deno_ral/fs.ts`; PR 02 landed `tests/asserts.ts` exporting at least `assert` and `assertEquals`. Check with `grep -n 'detached\|taskkill\|export function killProcess' src/deno_ral/process.ts` and `ls tests/asserts.ts src/deno_ral/temp.ts`. If `detached` or the `taskkill` branch is missing, PR 08 is incomplete: this PR's Scope excludes `src/`, so the addition is a separate fix PR on PR 08's code (`rt/08-fix-detached`, reviewed by PR 08's reviewer) that lands before this PR; add them there (`detached: options.detached` passed to `new Deno.Command`; the Windows branch of `killProcess` as PR 08's Interfaces describe it) as a fix-up commit on PR 08's code before starting.

### Files

- Create: `tests/process-helpers.ts`
- Create: `tests/unit/process-group.test.ts`
- Create: `tests/smoke/preview/preview-helpers.ts`
- Create: `tests/smoke/preview/preview-reload.test.ts`
- Create: `tests/smoke/preview/preview-project-reload.test.ts`
- Create: `tests/smoke/jupyter/daemon.test.ts`
- Create: `tests/docs/jupyter/daemon/daemon.qmd`
- Create: `tests/smoke/inspect/inspect-pipe.test.ts`
- Modify: `.claude/rules/preview/overview.md` (section "Verifying a preview change")

### Acceptance criteria

- `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent unit/process-group.test.ts smoke/preview/preview-reload.test.ts smoke/preview/preview-project-reload.test.ts smoke/jupyter/daemon.test.ts smoke/inspect/inspect-pipe.test.ts` prints `ok | 7 passed | 0 failed | 1 ignored` on Linux and macOS (the Windows tree-kill case is ignored there), and `ok | 4 passed | 0 failed | 4 ignored` on Windows (the two POSIX group cases and the two pipe cases are ignored there). Both preview tests, the daemon test and the Windows tree-kill test pass on Windows CI: this is the Windows evidence PRs 28 and 34 cite.
- Each test fails when the behaviour it covers is broken (Task 7 proves it once per test by a temporary local break, not committed; the Windows break runs on a Windows machine or in a CI run from a scratch branch).
- `grep -n 'Deno\.' tests/process-helpers.ts tests/unit/process-group.test.ts tests/smoke/preview/preview-helpers.ts tests/smoke/preview/preview-reload.test.ts tests/smoke/preview/preview-project-reload.test.ts tests/smoke/jupyter/daemon.test.ts tests/smoke/inspect/inspect-pipe.test.ts` prints nothing; `quarto run --dev tools/check-runtime-boundary.ts` passes without `--accept-increase`.
- The suite run in CI (`test-smokes-parallel.yml`) is green on the three OSes with the new files included, and the Windows job's log shows the four Windows cases as passed, not ignored.

## Plan

### Task 1: Shared helpers

**Files:**
- Create: `tests/process-helpers.ts`

- [x] **Step 1: Write the module**

```ts
/*
 * process-helpers.ts
 *
 * Copyright (C) 2026 Posit Software, PBC
 *
 * Helpers for tests that drive long-running child processes (quarto
 * preview, process groups and trees). Built only on src/deno_ral/process.ts,
 * so the tests do not depend on the runtime.
 */

import { isWindows } from "../src/deno_ral/platform.ts";
import { exec } from "../src/deno_ral/process.ts";

export async function waitFor(
  predicate: () => boolean | Promise<boolean>,
  timeoutMs: number,
  describe: () => string,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await predicate())) {
    if (Date.now() > deadline) {
      throw new Error(`timed out after ${timeoutMs} ms: ${describe()}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

export async function collectText(
  stream: ReadableStream<Uint8Array> | null,
  sink: string[],
): Promise<void> {
  if (!stream) {
    return;
  }
  const decoder = new TextDecoder();
  for await (const chunk of stream) {
    sink.push(decoder.decode(chunk, { stream: true }));
  }
  sink.push(decoder.decode());
}

// POSIX only: Windows process groups are not observable from tasklist.
export async function processGroupOf(
  pid: number,
): Promise<number | undefined> {
  const out = await exec("ps", { args: ["-o", "pgid=", "-p", String(pid)] });
  const text = new TextDecoder().decode(out.stdout).trim();
  return out.success && text !== "" ? Number(text) : undefined;
}

export async function isProcessGone(pid: number): Promise<boolean> {
  if (isWindows) {
    // One CSV row per live process; otherwise an "INFO: No tasks are
    // running ..." line. Both exit 0, so look at the output.
    const out = await exec("tasklist", {
      args: ["/FI", `PID eq ${pid}`, "/NH", "/FO", "CSV"],
    });
    const text = new TextDecoder().decode(out.stdout);
    return !text.includes(`","${pid}",`);
  }
  const out = await exec("ps", { args: ["-o", "stat=", "-p", String(pid)] });
  const stat = new TextDecoder().decode(out.stdout).trim();
  // `ps -p` exits 1 when the pid does not exist; a zombie ("Z") is dead
  // but not yet reaped by its new parent.
  return !out.success || stat === "" || stat.startsWith("Z");
}
```

- [x] **Step 2: Type-check it**

Run: `cd tests && ../package/dist/bin/tools/x86_64/deno check --unstable-kv --import-map=../src/import_map.json process-helpers.ts` (on Apple Silicon the directory is `aarch64`)
Expected: `Check file:///.../tests/process-helpers.ts`, exit 0.

- [x] **Step 3: Commit**

```bash
git add tests/process-helpers.ts
git commit -m "tests: add process-helpers (waitFor, collectText, process group probes)"
```

### Task 2: Process-group kill

**Files:**
- Create: `tests/unit/process-group.test.ts`

- [x] **Step 1: Write the test**

```ts
/*
 * process-group.test.ts
 *
 * Copyright (C) 2026 Posit Software, PBC
 *
 * A child started with `detached: true` leads a new process group and
 * killProcess(-pid) reaches its descendants. quarto preview stops external
 * preview servers this way (src/preview/preview-server.ts).
 *
 * POSIX (two cases): group membership through `ps -o pgid=`, group kill.
 * Windows (one case): there are no observable process groups, so the case
 * asserts the mechanism Quarto uses there, killProcess(-pid) running
 * `taskkill /PID <pid> /T /F` on the tree of a non-detached runtime child,
 * and checks the grandchild is gone through `tasklist`. The "without
 * detached" case has no Windows equivalent.
 */

import { assert, assertEquals } from "../asserts.ts";
import { unitTest } from "../test.ts";
import { isWindows } from "../../src/deno_ral/platform.ts";
import {
  ChildProcess,
  execPath,
  killProcess,
  pid,
  spawn,
} from "../../src/deno_ral/process.ts";
import {
  isProcessGone,
  processGroupOf,
  waitFor,
} from "../process-helpers.ts";

// `sh` starts `sleep 30` in the background, prints its pid, and waits for it.
const kScript = "sleep 30 & echo $!; wait";

interface Tree {
  child: ChildProcess;
  grandchild: number;
  drained: Promise<void>;
}

async function startTree(detached: boolean): Promise<Tree> {
  const child = spawn("sh", {
    args: ["-c", kScript],
    stdin: "null",
    stdout: "piped",
    stderr: "null",
    detached,
  });
  const reader = child.stdout!.getReader();
  const decoder = new TextDecoder();
  let text = "";
  while (!text.includes("\n")) {
    const { value, done } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
  }
  const grandchild = Number(text.trim().split("\n")[0]);
  assert(
    Number.isInteger(grandchild) && grandchild > 0,
    `no grandchild pid in ${JSON.stringify(text)}`,
  );
  // Keep reading: `sleep` inherited the pipe, which closes when it dies.
  const drained = (async () => {
    while (!(await reader.read()).done) {
      // discard
    }
    reader.releaseLock();
  })();
  return { child, grandchild, drained };
}

async function stopTree(tree: Tree): Promise<void> {
  for (const pid of [tree.grandchild, tree.child.pid]) {
    // A pid already gone may have been reused by an unrelated process.
    if (await isProcessGone(pid)) continue;
    try {
      killProcess(pid, "SIGKILL");
    } catch {
      // gone between the check and the kill
    }
  }
  await tree.child.status;
  await tree.drained;
}

unitTest(
  "process group - killProcess(-pid) on a detached child kills its grandchild",
  async () => {
    const tree = await startTree(true);
    try {
      assertEquals(
        await processGroupOf(tree.grandchild),
        tree.child.pid,
        "the grandchild should be in the group the detached child leads",
      );
      killProcess(-tree.child.pid, "SIGKILL");
      const status = await tree.child.status;
      assertEquals(status.success, false);
      assertEquals(status.signal, "SIGKILL");
      await waitFor(
        () => isProcessGone(tree.grandchild),
        5000,
        () => `grandchild ${tree.grandchild} survived the group kill`,
      );
    } finally {
      await stopTree(tree);
    }
  },
  { ignore: isWindows },
);

unitTest(
  "process group - without detached the child stays in the caller's group",
  async () => {
    const tree = await startTree(false);
    try {
      const group = await processGroupOf(tree.child.pid);
      assert(group !== undefined, "child vanished");
      assert(
        group !== tree.child.pid,
        `child ${tree.child.pid} unexpectedly leads its own group`,
      );
      assertEquals(group, await processGroupOf(pid()), "caller's group");
      assertEquals(await processGroupOf(tree.grandchild), group);
    } finally {
      await stopTree(tree);
    }
  },
  { ignore: isWindows },
);

// Windows: a runtime child starts `ping -n 31 127.0.0.1` (a 30 s sleep that
// needs no console), prints the grandchild's pid and stays alive while it
// runs. Not detached: a detached child has no console, so its output would
// not reach the pipe, and taskkill /T walks parent pids without a group.
const kWindowsChild =
  'import("node:child_process").then(({ spawn }) => { const c = spawn("ping", ["-n", "31", "127.0.0.1"], { stdio: "ignore", windowsHide: true }); console.log(c.pid); });';

async function startWindowsTree(): Promise<Tree> {
  const child = spawn(execPath(), {
    args: ["eval", kWindowsChild],
    stdin: "null",
    stdout: "piped",
    stderr: "null",
  });
  const reader = child.stdout!.getReader();
  const decoder = new TextDecoder();
  let text = "";
  while (!text.includes("\n")) {
    const { value, done } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
  }
  const grandchild = Number(text.trim().split(/\r?\n/)[0]);
  assert(
    Number.isInteger(grandchild) && grandchild > 0,
    `no grandchild pid in ${JSON.stringify(text)}`,
  );
  const drained = (async () => {
    while (!(await reader.read()).done) {
      // discard
    }
    reader.releaseLock();
  })();
  return { child, grandchild, drained };
}

unitTest(
  "process tree - killProcess(-pid) on Windows ends the child and its grandchild (taskkill /T)",
  async () => {
    const tree = await startWindowsTree();
    try {
      assert(!(await isProcessGone(tree.grandchild)), "grandchild not running");
      // taskkill /PID <pid> /T /F: the tree rooted at the child. It walks
      // parent pids, so it needs no detached spawn, as in preview-server.ts.
      killProcess(-tree.child.pid, "SIGTERM");
      const status = await tree.child.status;
      assertEquals(status.success, false, "taskkill /F should end the child");
      await waitFor(
        () => isProcessGone(tree.grandchild),
        5000,
        () => `grandchild ${tree.grandchild} survived taskkill /T`,
      );
    } finally {
      await stopTree(tree);
    }
  },
  { ignore: !isWindows },
);
```

- [x] **Step 2: Run it**

Run: `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent unit/process-group.test.ts`
Expected: `..` then `ok | 2 passed | 0 failed | 1 ignored` (Linux, macOS); `ok | 1 passed | 0 failed | 2 ignored` on Windows. This passes immediately: it is coverage of PR 08's behaviour, not a new feature. If the first test fails with `the grandchild should be in the group`, PR 08's `spawn` does not forward `detached` to `Deno.Command`; if the Windows case fails inside `killProcess` with a `Deno.kill` error, PR 08's `killProcess` has no `taskkill` branch; fix either in `src/deno_ral/process.ts` as described under Interfaces. A Windows executor runs the Windows case; Chris runs the two POSIX cases in WSL (decided 2026-12-01) and the output goes into the execution log.

- [x] **Step 3: Commit**

```bash
git add tests/unit/process-group.test.ts
git commit -m "tests: cover process-group kill (POSIX) and taskkill /T tree kill (Windows) through killProcess(-pid)"
```

### Task 3: Preview server end to end (single document)

**Files:**
- Create: `tests/smoke/preview/preview-helpers.ts`
- Create: `tests/smoke/preview/preview-reload.test.ts`

- [x] **Step 1: Write the helpers**

```ts
/*
 * preview-helpers.ts
 *
 * Copyright (C) 2026 Posit Software, PBC
 *
 * Start, observe and stop `quarto preview` from a test, on every OS. The
 * preview is stopped with killProcess(-pid): on POSIX it is spawned detached
 * and that signals its process group (the launcher script does not exec the
 * runtime); on Windows it runs taskkill /T on the cmd.exe + deno.exe tree.
 */

import { assert } from "../../asserts.ts";
import { quartoDevBinCmd, quartoSpawnEnvOptions } from "../../quarto-cmd.ts";
import { collectText, waitFor } from "../../process-helpers.ts";
import { findOpenPort, waitForPort } from "../../../src/core/port.ts";
import { isNoSuchProcess } from "../../../src/deno_ral/errors.ts";
import { isWindows } from "../../../src/deno_ral/platform.ts";
import {
  ChildProcess,
  killProcess,
  spawn,
} from "../../../src/deno_ral/process.ts";

export const kHost = "127.0.0.1";

export interface PreviewRun {
  child: ChildProcess;
  port: number;
  log: () => string;
  collected: Promise<void>;
}

export async function startPreview(
  cwd: string,
  args: string[],
): Promise<PreviewRun> {
  const port = findOpenPort();
  // quartoDevBinCmd() names this checkout's launcher by path, not through
  // PATH, which may resolve to another checkout's build.
  const child = spawn(quartoDevBinCmd(), {
    args: ["preview", ...args, "--no-browser", "--port", String(port)],
    cwd,
    stdin: "null",
    stdout: "piped",
    stderr: "piped",
    // POSIX: lead a group so killProcess(-pid) reaches the runtime behind the launcher.
    // Windows: taskkill /T walks parent pids and needs no detached; a detached cmd.exe
    // has no console, so deno.exe's output would not reach these pipes.
    detached: !isWindows,
    ...quartoSpawnEnvOptions(),
  });
  const out: string[] = [];
  const err: string[] = [];
  const collected = Promise.all([
    collectText(child.stdout, out),
    collectText(child.stderr, err),
  ]).then(() => undefined);
  const log = () => `stderr:\n${err.join("")}\nstdout:\n${out.join("")}`;
  try {
    // Below unitTest's 120 s limit, so a timeout still stops the preview.
    await waitFor(() => err.join("").includes("Browse at"), 90000, log);
  } catch (e) {
    await stopPreview({ child, port, log, collected }, false);
    throw e;
  }
  return { child, port, log, collected };
}

// "Browse at" is printed just before the server binds; retry until it accepts.
export async function connectWebSocket(
  url: string,
  timeoutMs: number,
): Promise<WebSocket> {
  const deadline = Date.now() + timeoutMs;
  while (true) {
    try {
      return await new Promise<WebSocket>((resolve, reject) => {
        const ws = new WebSocket(url);
        ws.onopen = () => resolve(ws);
        ws.onerror = () => reject(new Error(`cannot connect to ${url}`));
      });
    } catch (e) {
      if (Date.now() > deadline) throw e;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
}

export function closeWebSocket(ws: WebSocket): Promise<void> {
  if (ws.readyState === WebSocket.CLOSED) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, 5000);
    ws.onclose = () => {
      clearTimeout(timer);
      resolve();
    };
    ws.close();
  });
}

/** Stops the preview and, when `check` is true, asserts it exited non-zero
 *  and released its port. POSIX: SIGTERM to the group runs Quarto's abend
 *  path (exit 1). Windows: taskkill /F ends cmd.exe and deno.exe without a
 *  signal; the exit code is taskkill's TerminateProcess code (1), and the
 *  graceful path has no Windows equivalent. */
export async function stopPreview(
  run: PreviewRun,
  check = true,
): Promise<void> {
  try {
    killProcess(-run.child.pid, "SIGTERM");
  } catch (e) {
    if (!isNoSuchProcess(e)) {
      // The stop itself failed: end the direct child so nothing waits on
      // it, then report the failure instead of hanging on its status.
      try {
        run.child.kill("SIGKILL");
      } catch {
        // already gone
      }
      throw e;
    }
  }
  const status = await run.child.status;
  await run.collected;
  if (check) {
    assert(!status.success, `preview exited 0 after being stopped\n${run.log()}`);
    assert(
      await waitForPort({ port: run.port, hostname: kHost }, 10000),
      `port ${run.port} still bound 10 s after the stop\n${run.log()}`,
    );
  }
}
```

- [x] **Step 2: Write the test**

```ts
/*
 * preview-reload.test.ts
 *
 * Copyright (C) 2026 Posit Software, PBC
 *
 * End-to-end coverage for `quarto preview` of a single document: the server
 * starts on the requested port, a WebSocket client connects, editing the
 * source triggers render:start / render:stop:true / reload, and stopping
 * the process group (POSIX: SIGTERM) or tree (Windows: taskkill /T) ends the
 * server and frees the port. Covers the port helpers, the HTTP and WebSocket
 * dev server and the polling watcher. Runs on every OS.
 */

import { assert } from "../../asserts.ts";
import { unitTest } from "../../test.ts";
import { withTempDir } from "../../utils.ts";
import { waitFor } from "../../process-helpers.ts";
import {
  closeWebSocket,
  connectWebSocket,
  kHost,
  startPreview,
  stopPreview,
} from "./preview-helpers.ts";
import { join } from "../../../src/deno_ral/path.ts";
import { writeTextFileSync } from "../../../src/deno_ral/fs.ts";

const kDoc = "---\ntitle: Preview reload\n---\n\nFirst version.\n";

unitTest(
  "preview - editing the document re-renders and sends reload over the WebSocket",
  () =>
    withTempDir(async (dir) => {
      const doc = join(dir, "doc.qmd");
      writeTextFileSync(doc, kDoc);
      const run = await startPreview(dir, ["doc.qmd"]);
      const messages: string[] = [];
      const shown = () =>
        `messages: ${JSON.stringify(messages.map((m) => m.slice(0, 60)))}\n${run.log()}`;
      let ws: WebSocket | undefined;
      try {
        ws = await connectWebSocket(`ws://${kHost}:${run.port}/`, 10000);
        ws.onmessage = (ev) => messages.push(String(ev.data));

        // The polling watcher compares mtimes; step past 1 s granularity.
        await new Promise((resolve) => setTimeout(resolve, 1100));
        writeTextFileSync(doc, kDoc + "\nSecond version.\n");

        await waitFor(
          () => messages.some((m) => m.startsWith("reload")),
          30000,
          shown,
        );
        const start = messages.findIndex((m) => m.startsWith("render:start:"));
        const stop = messages.indexOf("render:stop:true");
        const reload = messages.findIndex((m) => m.startsWith("reload"));
        assert(start >= 0, `no render:start before reload\n${shown()}`);
        assert(stop > start, `no render:stop:true after render:start\n${shown()}`);
        assert(reload > stop, `reload arrived before the render finished\n${shown()}`);
      } finally {
        if (ws) await closeWebSocket(ws);
        await stopPreview(run);
      }
    }, "quarto-preview-reload"),
);
```

- [x] **Step 3: Run it**

Run: `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent smoke/preview/preview-reload.test.ts`
Expected: `.` then `ok | 1 passed | 0 failed`, in about 10–20 s (one initial render, one re-render), on Linux, macOS and Windows. On Windows, `quartoDevBinCmd()` is this checkout's `package/dist/bin/quarto.cmd` (from `QUARTO_BIN_PATH`, which both test runners export); `Deno.Command` runs it through `cmd.exe` (`tests/smoke/filters/editor-support.test.ts` spawns it the same way) and `taskkill /T` ends both processes.

- [x] **Step 4: Run it in binary mode once**

Run: `cd tests && QUARTO_TEST_BIN=/path/to/installed/quarto QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent smoke/preview/preview-reload.test.ts`
Expected: `ok | 1 passed | 0 failed` (the installed launcher is the same shell script or `quarto.cmd`; `quartoSpawnEnvOptions()` strips the dev environment).

- [x] **Step 5: Commit**

```bash
git add tests/smoke/preview/preview-helpers.ts tests/smoke/preview/preview-reload.test.ts
git commit -m "tests: end-to-end quarto preview test (serve, WebSocket reload, group or tree stop) on every OS"
```

### Task 4: Website project preview end to end

**Files:**
- Create: `tests/smoke/preview/preview-project-reload.test.ts`

- [x] **Step 1: Write the test**

```ts
/*
 * preview-project-reload.test.ts
 *
 * Copyright (C) 2026 Posit Software, PBC
 *
 * End-to-end coverage for `quarto preview` of a website project, which runs
 * through src/project/serve/serve.ts rather than preview.ts: the project
 * renders, the server starts, a WebSocket client connects, editing one page
 * re-renders and sends reload, the preview lockfile exists while serving,
 * and stopping the group (POSIX) or tree (Windows) ends the server and
 * frees the port. Runs on every OS.
 */

import { assert } from "../../asserts.ts";
import { unitTest } from "../../test.ts";
import { withTempDir, writeFixture } from "../../utils.ts";
import { waitFor } from "../../process-helpers.ts";
import {
  closeWebSocket,
  connectWebSocket,
  kHost,
  startPreview,
  stopPreview,
} from "./preview-helpers.ts";
import { join } from "../../../src/deno_ral/path.ts";
import { existsSync, writeTextFileSync } from "../../../src/deno_ral/fs.ts";

const kConfig = `project:
  type: website
website:
  title: Preview project
  navbar:
    left:
      - index.qmd
      - about.qmd
`;
const kAbout = "---\ntitle: About\n---\n\nFirst version.\n";

unitTest(
  "preview - a website project re-renders an edited page and sends reload; the lockfile exists while serving",
  () =>
    withTempDir(async (dir) => {
      const project = join(dir, "site");
      writeFixture(project, "_quarto.yml", kConfig);
      writeFixture(project, "index.qmd", "---\ntitle: Home\n---\n\nHome.\n");
      writeFixture(project, "about.qmd", kAbout);
      const about = join(project, "about.qmd");
      const lockfile = join(project, ".quarto", "preview", "lock");

      const run = await startPreview(project, []);
      const messages: string[] = [];
      const shown = () =>
        `messages: ${JSON.stringify(messages.map((m) => m.slice(0, 60)))}\n${run.log()}`;
      let ws: WebSocket | undefined;
      try {
        assert(existsSync(lockfile), `no preview lockfile at ${lockfile}\n${run.log()}`);
        ws = await connectWebSocket(`ws://${kHost}:${run.port}/`, 10000);
        ws.onmessage = (ev) => messages.push(String(ev.data));

        await new Promise((resolve) => setTimeout(resolve, 1100));
        writeTextFileSync(about, kAbout + "\nSecond version.\n");

        await waitFor(
          () => messages.some((m) => m.startsWith("reload")),
          60000,
          shown,
        );
        const start = messages.findIndex((m) => m.startsWith("render:start:"));
        const stop = messages.indexOf("render:stop:true");
        const reload = messages.findIndex((m) => m.startsWith("reload"));
        assert(start >= 0, `no render:start before reload\n${shown()}`);
        assert(stop > start, `no render:stop:true after render:start\n${shown()}`);
        assert(reload > stop, `reload arrived before the render finished\n${shown()}`);
        // The page is served from the output directory after the re-render.
        const page = await fetch(`http://${kHost}:${run.port}/about.html`, {
          signal: AbortSignal.timeout(10000),
        });
        const html = await page.text();
        assert(page.ok && html.includes("Second version."), `about.html not re-rendered\n${shown()}`);
      } finally {
        if (ws) await closeWebSocket(ws);
        await stopPreview(run);
      }
    }, "quarto-preview-project"),
);
```

The lockfile is asserted while the server runs (every OS). Its removal (`safeRemoveSync(previewLockFile(project))` from `onCleanup`, `serve.ts:926`) is reached by SIGTERM on POSIX and not by `taskkill /F`, so it is not asserted and the test stays one body on every OS; a POSIX-only `assert(!existsSync(lockfile))` after `stopPreview` is acceptable if a reviewer asks for it, with that reason in a comment.

- [x] **Step 2: Run it**

Run: `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent smoke/preview/preview-project-reload.test.ts`
Expected: `.` then `ok | 1 passed | 0 failed`, in about 15–30 s (a two-page website render, one re-render), on Linux, macOS and Windows.

- [x] **Step 3: Commit**

```bash
git add tests/smoke/preview/preview-project-reload.test.ts
git commit -m "tests: end-to-end website preview test (project serve, WebSocket reload, stop) on every OS"
```

### Task 5: Jupyter kernel daemon

**Files:**
- Create: `tests/docs/jupyter/daemon/daemon.qmd`
- Create: `tests/smoke/jupyter/daemon.test.ts`

- [x] **Step 1: The fixture**

`tests/docs/jupyter/daemon/daemon.qmd`:

````markdown
---
title: "Jupyter kernel daemon"
jupyter: python3
---

The cell prints the kernel's process id, so two renders served by the same
daemon print the same number.

```{python}
import os
print(f"KERNEL_PID={os.getpid()}")
```
````

- [x] **Step 2: Write the test**

```ts
/*
 * daemon.test.ts
 *
 * Copyright (C) 2026 Posit Software, PBC
 *
 * Coverage for the Jupyter kernel daemon (connectToKernel and the TCP
 * transport in src/execute/jupyter/jupyter-kernel.ts), which every other
 * Jupyter smoke test bypasses with --no-execute-daemon. Two renders with
 * --execute-daemon share one kernel; a render with --no-execute-daemon
 * aborts the daemon and runs a fresh kernel.
 */

import { assert, assertEquals } from "../../asserts.ts";
import { unitTest } from "../../test.ts";
import { docs, outputForInput } from "../../utils.ts";
import { quartoDevBinCmd, quartoSpawnEnvOptions } from "../../quarto-cmd.ts";
import { isProcessGone, waitFor } from "../../process-helpers.ts";
import {
  existsSync,
  readTextFileSync,
  removeSync,
} from "../../../src/deno_ral/fs.ts";
import { exec } from "../../../src/deno_ral/process.ts";

const input = docs("jupyter/daemon/daemon.qmd");
const output = outputForInput(input, "html");
const kStarting = "Starting python3 kernel";

async function render(...flags: string[]) {
  const result = await exec(quartoDevBinCmd(), {
    args: ["render", input, "--to", "html", ...flags],
    ...quartoSpawnEnvOptions(),
  });
  const stderr = new TextDecoder().decode(result.stderr);
  assert(result.success, `quarto render ${flags.join(" ")} failed:\n${stderr}`);
  const match = readTextFileSync(output.outputPath).match(/KERNEL_PID=(\d+)/);
  assert(match, `no KERNEL_PID in ${output.outputPath}`);
  return { stderr, pid: Number(match[1]) };
}

unitTest(
  "jupyter daemon - a second render reuses the kernel; --no-execute-daemon stops it",
  async () => {
    // --no-execute-daemon reads (and drops) the next argument, and
    // --execute-daemon parses it as seconds: keep both last.
    // Start clean: a daemon left by an earlier run would be reused.
    await render("--no-execute-daemon");

    const first = await render("--execute-daemon", "120");
    assert(first.stderr.includes(kStarting), `first render started no daemon:\n${first.stderr}`);

    const second = await render("--execute-daemon", "120");
    assert(
      !second.stderr.includes(kStarting),
      `second render started a new kernel instead of reusing the daemon:\n${second.stderr}`,
    );
    assertEquals(second.pid, first.pid, "the daemon's kernel should run both renders");

    const oneshot = await render("--no-execute-daemon");
    assert(oneshot.stderr.includes(kStarting), oneshot.stderr);
    assert(oneshot.pid !== first.pid, "one-shot render reused the daemon kernel");
    // abortKernel swallows errors, so check the daemon's kernel exited.
    await waitFor(
      () => isProcessGone(first.pid),
      10000,
      () => `daemon kernel ${first.pid} still running after --no-execute-daemon`,
    );
  },
  {
    teardown: () => {
      if (existsSync(output.outputPath)) removeSync(output.outputPath);
      if (existsSync(output.supportPath)) {
        removeSync(output.supportPath, { recursive: true });
      }
      return Promise.resolve();
    },
  },
);
```

- [x] **Step 3: Run it**

Run: `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent smoke/jupyter/daemon.test.ts`
Expected: `.` then `ok | 1 passed | 0 failed` on Linux, macOS and Windows (four renders, about 30 s). `git status --short tests/docs/jupyter/daemon` afterwards shows only `daemon.qmd` (outputs removed by teardown).

- [x] **Step 4: Commit**

```bash
git add tests/docs/jupyter/daemon/daemon.qmd tests/smoke/jupyter/daemon.test.ts
git commit -m "tests: cover Jupyter kernel daemon reuse and abort (--execute-daemon)"
```

### Task 6: `quarto inspect` through a pipe

**Files:**
- Create: `tests/smoke/inspect/inspect-pipe.test.ts`

- [x] **Step 1: Write the test**

```ts
/*
 * inspect-pipe.test.ts
 *
 * Copyright (C) 2026 Posit Software, PBC
 *
 * `quarto inspect` writes its JSON with one writeStdoutSync call and exits.
 * When the reader goes away early (`| head -c 1`) it must exit 0 with no
 * broken-pipe error; when the reader reads to the end (`| wc -c`) every byte
 * must arrive. This is the exit/broken-pipe contract of process.ts
 * (`writeStdoutSync`, `exit`): output written before exit reaches the pipe
 * in full, and a reader that goes away ends the writer quietly. Ignored on
 * Windows: needs bash, head and wc.
 */

import { assert, assertEquals } from "../../asserts.ts";
import { unitTest } from "../../test.ts";
import {
  docs,
  withTempDir,
  writeDefaultProject,
  writeFixture,
} from "../../utils.ts";
import { quartoDevBinCmd, quartoSpawnEnvOptions } from "../../quarto-cmd.ts";
import { join } from "../../../src/deno_ral/path.ts";
import { isWindows } from "../../../src/deno_ral/platform.ts";
import { statSync } from "../../../src/deno_ral/fs.ts";
import { exec } from "../../../src/deno_ral/process.ts";

// Largest project under tests/docs by number of inputs (86 documents).
const kLargestProject = docs("smoke-all/typst/margin-layout");
// A generated project's output must exceed any pipe buffer (64 KiB on Linux).
const kGeneratedMinBytes = 1024 * 1024;

async function bash(script: string, ...args: string[]) {
  const out = await exec("bash", {
    args: ["-c", `set -o pipefail; ${script}`, "inspect-pipe", ...args],
    ...quartoSpawnEnvOptions(),
  });
  const decoder = new TextDecoder();
  return {
    code: out.code,
    stdout: decoder.decode(out.stdout),
    stderr: decoder.decode(out.stderr),
  };
}

async function checkPipes(project: string, scratch: string, minBytes: number) {
  const outFile = join(scratch, "inspect.json");
  const quarto = quartoDevBinCmd();
  const unpiped = await exec(quarto, {
    args: ["inspect", project, outFile],
    ...quartoSpawnEnvOptions(),
  });
  assert(unpiped.success, new TextDecoder().decode(unpiped.stderr));
  const size = statSync(outFile).size;
  console.log(`quarto inspect ${project}: ${size} bytes`);
  assert(size > minBytes, `inspect output is ${size} bytes, expected more than ${minBytes}`);

  const head = await bash(`"$1" inspect "$2" | head -c 1`, quarto, project);
  assertEquals(head.code, 0, `quarto inspect | head -c 1 exited ${head.code}\n${head.stderr}`);
  assertEquals(head.stdout, "{");
  assert(!/broken ?pipe|EPIPE|os error 32/i.test(head.stderr), head.stderr);

  const count = await bash(`"$1" inspect "$2" | wc -c`, quarto, project);
  assertEquals(count.code, 0, count.stderr);
  assertEquals(Number(count.stdout.trim()), size, "bytes through the pipe");
}

unitTest(
  "inspect - largest tests/docs project through head -c 1 and wc -c",
  () =>
    withTempDir(
      (scratch) => checkPipes(kLargestProject, scratch, 0),
      "quarto-inspect-pipe",
    ),
  { ignore: isWindows },
);

unitTest(
  "inspect - output larger than a pipe buffer through head -c 1 and wc -c",
  () =>
    withTempDir(async (scratch) => {
      const project = join(scratch, "project");
      writeDefaultProject(project);
      // 200 documents with a 6 KB description each: about 1.3 MB of JSON.
      const description = "x".repeat(6000);
      for (let i = 0; i < 200; i++) {
        writeFixture(
          project,
          `doc-${String(i).padStart(3, "0")}.qmd`,
          `---\ntitle: Doc ${i}\ndescription: "${description}"\n---\n\nBody ${i}.\n`,
        );
      }
      await checkPipes(project, scratch, kGeneratedMinBytes);
    }, "quarto-inspect-pipe"),
  { ignore: isWindows },
);
```

- [x] **Step 2: Run it**

Run: `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent smoke/inspect/inspect-pipe.test.ts`
Expected: `..` then `ok | 2 passed | 0 failed`. Record the two `quarto inspect ...: N bytes` lines (printed by the test) in the PR description; the second is above 1,048,576. On Deno this passes today: Rust ignores `SIGPIPE`, so a write into a pipe whose reader has gone raises `BrokenPipe`, which `writeAllSync` in `src/deno_ral/process.ts` turns into a quiet return, and the process exits 0. These cases are ignored on Windows: Chris runs this step in WSL (decided 2026-12-01) and the output goes into the execution log.

- [x] **Step 3: Commit**

```bash
git add tests/smoke/inspect/inspect-pipe.test.ts
git commit -m "tests: quarto inspect through head -c 1 and wc -c (pipe exit contract)"
```

### Task 7: Prove each test can fail, then update the preview rule

**Files:**
- Modify: `.claude/rules/preview/overview.md`

- [x] **Step 1: Break each behaviour locally (do not commit)**

Run each pair. Before each break, check that `git status --short <that file>` prints nothing; stop if it does. After each, run `git status --short src`, check it lists only the one file the break touched, and revert that file alone with `git checkout -- <that file>`. Breaks 3 and 4 exercise POSIX-only cases: Chris runs them in WSL (decided 2026-12-01). A Windows executor runs breaks 1, 2, 5 and 6. Keep `QUARTO_TEST_BIN` unset: the smoke tests spawn `quartoDevBinCmd()`, which is that installed binary when the variable is set, so a break reached only through `quarto` would be missed. (The process-group test and `stopPreview` import `src/deno_ral/process.ts` directly and see its edits either way.)

1. `sed -i 's/await reloader.reloadClients(reloadTarget);/void 0;/' src/command/preview/preview.ts` → `./run-tests.sh --agent smoke/preview/preview-reload.test.ts` fails with `timed out after 30000 ms: messages: [...]`.
2. In `src/execute/jupyter/jupyter-kernel.ts` `connectToKernel`, replace the lookup before start with `const transport = startIfRequired ? null : readKernelTransportFile(transportFile, type);` (breaks reuse only; the startup poll and `abortKernel` still read the file) → `smoke/jupyter/daemon.test.ts` fails with `second render started a new kernel`.
3. In `src/deno_ral/process.ts`, make `writeAllSync` rethrow `Deno.errors.BrokenPipe` (delete the `return written;` branch of its `catch`; `quarto inspect` writes through `writeStdoutSync` → `writeAllSync`, `src/command/inspect/cmd.ts:62-66`) → `smoke/inspect/inspect-pipe.test.ts` fails at the `head -c 1` check on the generated project (non-zero exit, `Broken pipe` in stderr). The plan's earlier break (two raw writes in `cmd.ts`) no longer applies: `writeStdoutSync` swallows `BrokenPipe`.
4. In `src/deno_ral/process.ts`, drop `detached` from the `Deno.Command` options → `unit/process-group.test.ts` fails with `the grandchild should be in the group the detached child leads`.
5. `sed -i 's/devServer.reloadClients(reloadTarget);/void 0;/' src/project/serve/watch.ts` → `smoke/preview/preview-project-reload.test.ts` fails with `timed out after 60000 ms: messages: [...]`.
6. Windows only (a Windows machine, or a CI run from a scratch branch): in `src/deno_ral/process.ts`, make `killProcess` call `Deno.kill(pid, signal)` for every pid → `unit/process-group.test.ts` fails inside `killProcess` (`Deno.kill` rejects a negative pid on Windows); `smoke/preview/preview-reload.test.ts` and `preview-project-reload.test.ts` fail the same way in `stopPreview`, which ends the direct child and rethrows instead of hanging. Record the exact error text; afterwards check `tasklist` for a leftover `deno.exe` from the preview and stop it by its PID.

Expected: each of the six runs fails with the stated message; after reverting the file all pass again. Note the six failure messages (the Windows one from the Windows run) in the PR description.

- [x] **Step 2: Update `.claude/rules/preview/overview.md`**

Replace the paragraph under `## Verifying a preview change` with:

```markdown
`tests/smoke/preview/preview-reload.test.ts` starts `quarto preview` on a single document and `tests/smoke/preview/preview-project-reload.test.ts` on a generated website project (`src/project/serve/`); each connects a WebSocket client, edits a source file and expects `render:start`, `render:stop:true` and `reload`, then stops the server through its process group (POSIX, SIGTERM) or process tree (Windows, `taskkill /T`) and checks the port is released. They run on Linux, macOS and Windows. Run them for any change to the preview server, the dev server, the project serve path, the watchers or the port helpers. They do not cover the browser side of the reload, an external `serve:` command, or RStudio/VS Code integration: verify those manually with the `/quarto-preview-test` skill. Unit tests call preview internals directly, and the Playwright suite serves pre-rendered files with `python -m http.server`. Keep throwaway harness scripts outside the repo; a reusable technique goes in that skill's `references/`, not in `tests/`.
```

- [x] **Step 3: Commit**

```bash
git add .claude/rules/preview/overview.md
git commit -m "preview rules: name the automated preview tests and what they do not cover"
```

## Verification

- `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent unit/process-group.test.ts smoke/preview/preview-reload.test.ts smoke/preview/preview-project-reload.test.ts smoke/jupyter/daemon.test.ts smoke/inspect/inspect-pipe.test.ts` → `ok | 7 passed | 0 failed | 1 ignored` (Linux/macOS), `ok | 4 passed | 0 failed | 4 ignored` (Windows), the Windows log showing the tree-kill case and both preview tests as passed.
- `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent $(find smoke/jupyter/ -name '*.test.ts') $(find smoke/inspect/ -name '*.test.ts')` → the existing Jupyter and inspect tests still pass next to the new ones.
- `quarto run --dev tools/check-runtime-boundary.ts` → passes; `tests` count unchanged (no `Deno.` in the new files).
- The six local breaks in Task 7 each make their test fail (the sixth on Windows).

## Review checklist

- [x] No `Deno.` in any new file; assertions come from `tests/asserts.ts`; files go through `src/deno_ral/fs.ts`/`temp.ts`, processes through `src/deno_ral/process.ts`.
- [x] The preview tests stop the process group (POSIX) or tree (Windows) through `killProcess(-pid)`, never the launcher pid alone, and assert the port is released (proves the runtime process exited, not only the shell or `cmd.exe` launcher).
- [ ] The Windows tree-kill case runs on Windows CI (not ignored) and asserts through `tasklist` that the grandchild is gone; the Windows coverage table in Context says which POSIX assertions have no Windows equivalent.
- [x] The daemon test starts from a clean state (`--no-execute-daemon` first) and ends by aborting the daemon, so no kernel outlives a passing run. A failure or timeout before the last render leaves the daemon running until its 120 s idle timeout or the next `--no-execute-daemon` render.
- [x] The inspect test's generated project prints more than 1 MiB of `quarto inspect` JSON, so the pipe fills on Linux and macOS (both pipe cases are ignored on Windows); the margin-layout size is recorded in the PR.
- [x] Every ignored test states its reason in the file header, and nothing downstream (PRs 28, 34) cites an ignored case as Windows evidence.
- [x] Timeouts: `startPreview` waits up to 90 s; the document preview test sets a 180 s `unitTest` timeout and the website preview test 240 s, each above the sum of its waits (see Wrap-up). The timeout bounds only how long the harness waits: a stuck `stopPreview` can still be pending when the test reports the timeout.
- [x] `.claude/rules/preview/overview.md` no longer says no test starts the preview server.

## Risks and rollback

- Flakiness from timing: the preview tests wait for the server's own `Browse at` line, retry the WebSocket connection, step past mtime granularity and have a 30 s (document) or 60 s (website) reload budget. If one flakes on macOS or Windows CI, adjust the budgets to keep the total under the test's `unitTest` timeout (180 s for the document test, 240 s for the website test); follow `dev-docs/debugging-flaky-tests.md` before disabling anything.
- Windows tree kill: `taskkill /T` enumerates children when it runs, so a grandchild spawned after the enumeration survives; the test spawns its grandchild before the kill, and `preview-server.ts` has the same window in production (unchanged behaviour). `taskkill /F` leaves no chance for cleanup, so the Windows preview tests do not assert anything `onCleanup` does (lockfile removal).
- The daemon test depends on the kernelspec being named `python3` (true for the `tests/` uv environment, `tests/pyproject.toml`). A machine whose default kernelspec has another name fails on `first render started no daemon`; the fixture pins `jupyter: python3` so this only happens without the test environment.
- New tests have no entry in `tests/timing-for-ci.txt`; `run-parallel-tests.ts` places unknown files by its default weight. Regenerate timings in the usual periodic update, not here.
- Rollback: revert the seven commits; no source file changes.

## Decisions needed

None. Not changed because: the review asked for a "kill-grandchild test for process groups" that passes on Deno today. Deno 2.7.14's `Deno.Command` already supports `detached` (`setsid` on POSIX), so the test is not written as `ignore: true` waiting for PR 08; it only needs PR 08's layer to forward the option, which this PR depends on.

## Execution log

### Step 0 — coordinator preflight at `74b5e51ed`

- Prerequisites: README marks PRs 02, 08 and 09 merged (#15135, #15435, #15223); their beads and the PR 02c bead are closed.
  No open PR touches `dev-docs/runtime-migration/` or an `rt/*` branch; no worktree, local or remote branch `rt/14b-coverage-first` existed before this one.
- Layer check: `rg -n 'detached|taskkill|export function killProcess' src/deno_ral/process.ts` → `detached?: boolean` (30), `detached: options.detached` (68), `export function killProcess` (215), `new Deno.Command("taskkill"` (219); `tests/asserts.ts` and `src/deno_ral/temp.ts` exist (`makeTempDirSync` at 58). The Interfaces assumptions hold; no `rt/08-fix-detached` is needed.
- Citation audit (31 citations in Context, Assumptions, Task 4 and Task 7, re-grepped on `74b5e51ed`): 7 same, 18 moved, 4 changed, 0 gone, 2 not checked (Deno's `ext/process/lib.rs`, external; the exact old-to-new mapping of `preview.ts:772-773`, whose `devserver.handle(req)` is now at 818).
  Changed: `inspect/cmd.ts` writes through `writeStdoutSync` (Context and break 3 updated); `preview-server.ts` stops with `killProcess(-pid)` on every OS and falls back to `process.kill()` on a non-ESRCH error; the Jupyter daemon default is now preceded by `disableDaemonForNotebook` (no effect: the test passes the flag explicitly); `messageStartingKernel` also prints on the one-shot path (`jupyter-kernel.ts:51`), which the test's one-shot assertion relies on.
  `margin-layout` is still the largest `tests/docs` project (86 `.qmd`; next are 25 and 15).
  Full table: `.claude/docs/14b-step0-citations.md` in this worktree (gitignored).
- `quarto.cmd` resolution: `where quarto.cmd` in the main checkout → `C:\Users\…\quarto-cli\package\dist\bin\quarto.cmd`, so a bare `quarto.cmd` spawned from a worktree runs the main checkout's build. `QUARTO_BIN_PATH` is exported as an absolute path by `run-tests.sh:56,68` and `run-tests.ps1:32,56`.
- Sanitizers: Deno 2.9 turned them off by default and `tests/test.ts:538-540` passes `undefined` for nearly every test, so `sanitize: { resources: false, ops: false }` is a no-op until the harness leak repair (row HL) lands.
- Code-block corrections applied here:
  - Task 3 `startPreview`: `detached: !isWindows` with the review's comment; a detached `cmd.exe` has no console, so `Browse at` never reached the pipe on Windows (W06, `REVIEW-2026-10-21-windows.md`, measured). Interfaces and the file header reworded.
  - Task 2 Windows case: a non-detached `deno eval` child (`execPath()`) starts `ping` and prints its pid, replacing the detached PowerShell child that printed nothing (W07, measured). The review's `"Deno" in globalThis` branch for Node is not taken (README step-0 rule on indirect `Deno` access; same ruling as PR 08's `childScript`, 2026-11-27). The test runs on Deno only until PR 28 ports it (`OPEN-DECISIONS.md`).
  - `stopPreview` rethrows any kill error other than "no such process" (`isNoSuchProcess` from `src/deno_ral/errors.ts`) after ending the direct child, so Task 7 break 6 fails instead of hanging (W28). `stopTree` skips pids already gone (P3, pid reuse); the tasklist "no match" line is described as localized (P3).
  - Tasks 3, 4: `sanitize` options dropped (row 68). Tasks 3, 4 and 6 use `withTempDir`, `writeFixture` and `writeDefaultProject` from `tests/utils.ts` (row 68). `runQuarto` does not fit the daemon test (dev mode renders in-process and returns no stderr, which the test reads); `tempProject` writes a different layout at registration time.
  - Tasks 3, 5, 6 spawn `quartoDevBinCmd()` (`tests/quarto-cmd.ts:60`) instead of `quartoDevCmd()` (W28; see `quarto.cmd` resolution above).
  - Nine code comments that named a PR now state the current reason only; `findOpenPort()` is synchronous on `main`, so its `await` is dropped.
  - Task 4's test name and header no longer claim the stop removes the lockfile; the plan does not assert it (`taskkill /F` skips `onCleanup`).
  - Task 7: break 3 targets `writeAllSync` (the old two-write break is swallowed by it); each break reverts its one file after a `git status --short src` check instead of `git checkout -- src`; break 6's expected outcome follows the `stopPreview` change.
  - Scope: changelog listed as out (tests and an agent rule only).
- Function audit: none of the 14 functions the code defines (`waitFor`, `collectText`, `processGroupOf`, `isProcessGone`, `startTree`, `stopTree`, `startWindowsTree`, `startPreview`, `connectWebSocket`, `closeWebSocket`, `stopPreview`, `render`, `bash`, `checkPipes`) exists in `tests/` or `src/` (`rg -n '(function|const) <name>\b' tests src`); the `render` hits are unrelated locals.
  `rg -nP '\bglobalThis\b|\bDeno\b(?!\??\.)'` and `rg -n 'Deno\.[a-zA-Z.]+'` over the code blocks: no hit. The plan's `sed` lines are Task 7's temporary breaks, not rewrites; no tool covers them.
- Procedural amendments (POSIX checks in WSL, rows for PRs 15 and 28 and for HL) are rows of `OPEN-DECISIONS.md` naming PR 14b.

### Task 1: Shared helpers

- Step 1: created `tests/process-helpers.ts` with the planned `waitFor`, `collectText`, `processGroupOf` and `isProcessGone` helpers; no existing helper with any of those names was found in `tests/` or `src/`.
- Step 2 (Windows): `cd tests && ../package/dist/bin/tools/x86_64/deno.exe check --unstable-kv --import-map=../src/import_map.json process-helpers.ts` → `Check process-helpers.ts`, exit 0.
- Formatting: `package/dist/bin/tools/x86_64/deno.exe fmt tests/process-helpers.ts` → `Checked 1 file`; `git diff --shortstat` before and after formatting both reported `1 file changed, 66 insertions(+)`, so formatting changed nothing.
- Deviations: none
  - maintainer decision: a missing Deviations line means none.
- Outstanding steps: none for Task 1.

### Task 2: Process-group kill

- Step 1: created `tests/unit/process-group.test.ts` with the two POSIX process-group cases and the Windows `taskkill /T` tree-kill case, including the second-call `ESRCH` assertion.
- Step 2 (Windows), first run: the prompt's PATH-prefixed `run-tests.ps1 --agent unit/process-group.test.ts` command failed at the second `killProcess(-tree.child.pid, "SIGTERM")` call with `Error: taskkill /PID 64872 /T /F exited with code 1`; summary `FAILED | 0 passed | 1 failed | 2 ignored (1m27s)`. This was reported before continuing.
- Step 2 (Windows), unchanged rerun: `ok | 1 passed | 0 failed | 2 ignored (6s)`.
- Formatting: `package/dist/bin/tools/x86_64/deno.exe fmt tests/unit/process-group.test.ts` → `Checked 1 file`; `git diff --shortstat` before and after formatting both reported `1 file changed, 193 insertions(+)`, so formatting changed nothing.
- Deviations:
  - maintainer decision: implement Task 2 directly, without subagents or the continuing-runtime-migration skill.
  - review fix: removed the second-call `ESRCH` assertion, the cause of the first run's `exited with code 1` failure (killProcess maps only taskkill exit 128 to `ESRCH`); renamed the Windows case (its child is not detached); the "without detached" case also asserts the child shares the test process's group.
- Step 2 (WSL, Ubuntu-Quarto-Test, `/root/qc` detached at `a1cda19a5`, whose only difference from `bb89542fc` is a one-line plan note; `./configure.sh` ended without error): `cd /root/qc/tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent unit/process-group.test.ts` → `ok | 2 passed | 0 failed | 1 ignored (114ms)`, exit 0. This was the first run of the new `caller's group` check anywhere.
- Outstanding steps: none for Task 2.

### Task 3: Preview server end to end (single document)

- Steps 1–2: created `tests/smoke/preview/preview-helpers.ts` and `tests/smoke/preview/preview-reload.test.ts` from the plan, including the POSIX group / Windows tree stop and port-release checks.
- Step 3 (Windows), first run: the prompt's PATH-prefixed `run-tests.ps1 --agent smoke/preview/preview-reload.test.ts` command failed after `timed out after 60000 ms`; stderr contained only `Check file:///.../src/quarto.ts` and no `Browse at` line. Summary: `FAILED | 0 passed | 1 failed (1m4s)`. Stopped as required; Steps 4–5 were not run.
- Step 3 (Windows), rerun after the maintainer's timeout decision: the same command reached test verification and temp-directory cleanup, then failed with `Le processus ne peut pas accéder au fichier car ce fichier est utilisé par un autre processus. (os error 32): remove 'C:\Users\…\AppData\Local\Temp\quarto-preview-reload…'` at `withTempDir` (`tests/utils.ts:33`). Summary: `FAILED | 0 passed | 1 failed (1m1s)`. Stopped as required; Steps 4–5 were not run.
- Step 3 (Windows), maintainer-directed validation: three separate invocations of the same command passed, each followed by the prompt's `Get-CimInstance Win32_Process` preview query returning no output (no leftover process):
  - run 1: `ok | 1 passed | 0 failed (12s)`;
  - run 2: `ok | 1 passed | 0 failed (11s)`;
  - run 3: `ok | 1 passed | 0 failed (12s)`.
- Step 4 (Windows), binary mode with the specified qvm v1.12.0 launcher: `BINARY MODE: testing built quarto 1.12.0`, then `ok | 1 passed | 0 failed (19s)`; the preview-process query again returned no output.
- Formatting: `package/dist/bin/tools/x86_64/deno.exe fmt tests/smoke/preview/preview-helpers.ts tests/smoke/preview/preview-reload.test.ts` → `Checked 2 files`. `git diff --cached --shortstat` before formatting reported `2 files changed, 197 insertions(+)` and after formatting `2 files changed, 208 insertions(+)`; all formatting hunks are in the two new Task 3 files.
- Deviations:
  - maintainer decision: use the qvm-installed v1.12.0 `quarto.cmd` by its supplied absolute path for Step 4; `where quarto.cmd` does not list qvm or Scoop installs.
  - maintainer decision: the Step 3 timeout is the dev launcher's cold `--check` type check of `src/quarto.ts`, so raise the `startPreview` wait from 60000 to 180000; the warm rerun passed as `ok | 1 passed in 13s`.
  - maintainer decision: the earlier `os error 32` came from a preview `deno.exe` left running after the stop (PID 56600, port 4886), which was stopped before its temp folder was removed; it did not reproduce in 10 clean stops, so rerun Step 3 three times with a leftover-process check after each.
- Outstanding steps: none for Task 3.

### Task 4: Website project preview end to end

- Step 1: created `tests/smoke/preview/preview-project-reload.test.ts` from the plan, reusing `withTempDir`, `writeFixture` and the Task 3 preview helpers; it checks the lockfile while serving, the WebSocket render/reload sequence, the re-rendered page and port release after the group/tree stop.
- Step 2 (Windows): the prompt's PATH-prefixed `run-tests.ps1 --agent smoke/preview/preview-project-reload.test.ts` command → `.` then `ok | 1 passed | 0 failed (18s)`, exit 0. The standalone file duration was 18 s, below `unitTest`'s 120 s cap.
- Formatting: `package/dist/bin/tools/x86_64/deno.exe fmt tests/smoke/preview/preview-project-reload.test.ts` → `Checked 1 file`; `git diff --cached --shortstat` before and after the final formatting check both reported `1 file changed, 97 insertions(+)`, so that check changed nothing. All formatting is confined to the new Task 4 file.
- Source review: no `Deno.`, indirect runtime access or PR-numbered comments in the new file; assertions come from `tests/asserts.ts` and filesystem/process operations use the existing helpers and runtime layer.
- Deviations: none
- Outstanding steps: none for Task 4.

### Task 5: Jupyter kernel daemon

- Steps 1–2: created `tests/docs/jupyter/daemon/daemon.qmd` and `tests/smoke/jupyter/daemon.test.ts` from the plan; the test starts clean with `--no-execute-daemon`, checks daemon reuse across two renders, then checks the final one-shot render aborts the daemon and uses a fresh kernel.
- Step 3 (Windows): the prompt's PATH-prefixed `run-tests.ps1 --agent smoke/jupyter/daemon.test.ts` command → `.` then `ok | 1 passed | 0 failed (1m24s)`, exit 0.
- Kernel cleanup: `pwsh -NoProfile -Command 'Get-CimInstance Win32_Process | Where-Object { $_.Name -eq "python.exe" -and $_.CommandLine -match "ipykernel" } | Format-List ProcessId, CommandLine'` → no output; no Jupyter kernel remained after the test.
- Fixture cleanup: `git status --short -uall tests/docs/jupyter/daemon` → `A  tests/docs/jupyter/daemon/daemon.qmd` only; the render outputs were removed by teardown.
- Formatting: `package/dist/bin/tools/x86_64/deno.exe fmt tests/smoke/jupyter/daemon.test.ts` → `Checked 1 file`; it rewrapped three assertions. `git diff --cached --shortstat` before formatting reported `2 files changed, 83 insertions(+)`; `git diff --shortstat` after formatting reported `1 file changed, 13 insertions(+), 3 deletions(-)` for those hunks. The final formatting check reported `Checked 1 file`, with empty `git diff --shortstat` before and after; the staged diff is `2 files changed, 93 insertions(+)`.
- Source review: no `Deno.` or indirect runtime access in the new test; assertions come from `tests/asserts.ts`, filesystem calls from `src/deno_ral/fs.ts`, and process execution from `src/deno_ral/process.ts`.
- Deviations:
  - maintainer decision: use `git status --short -uall tests/docs/jupyter/daemon` so the fixture is listed by filename rather than as an untracked directory.
  - review fix: the test now waits up to 10 s for the daemon's kernel PID to exit after the `--no-execute-daemon` render, because `abortKernel` swallows errors. RED: with `abortKernel` returning early, `timed out after 10000 ms: daemon kernel 39944 still running after --no-execute-daemon`, `FAILED | 0 passed | 1 failed (1m28s)`. GREEN after the revert: `ok | 2 passed | 0 failed | 2 ignored (1m2s)` together with `unit/process-group.test.ts`.
- Outstanding steps: none for Task 5.

### Task 6: `quarto inspect` through a pipe

- Step 1: created `tests/smoke/inspect/inspect-pipe.test.ts` from the plan, with the largest `tests/docs` project and a generated project whose JSON output exceeds 1 MiB; both cases cover early reader exit through `head -c 1` and complete output through `wc -c`.
- Step 2 (Windows): the prompt's PATH-prefixed `run-tests.ps1 --agent smoke/inspect/inspect-pipe.test.ts` command → `,,` then `ok | 0 passed | 0 failed | 2 ignored (12ms)`, exit 0. Both cases were ignored on Windows as planned.
- Formatting: `package/dist/bin/tools/x86_64/deno.exe fmt tests/smoke/inspect/inspect-pipe.test.ts` → `Checked 1 file`. `git diff --cached --shortstat` before formatting reported `1 file changed, 97 insertions(+)` and after formatting `1 file changed, 104 insertions(+)`; all formatting hunks are in the new Task 6 file.
- Source review: no `Deno.` or indirect runtime access in the new test; assertions come from `tests/asserts.ts`, filesystem calls from `src/deno_ral/fs.ts`, process execution from `src/deno_ral/process.ts`, and temporary files and fixtures from `tests/utils.ts`.
- Deviations:
  - maintainer decision: run Step 2 once on Windows, record `0 passed | 2 ignored`, and leave the step unticked with both POSIX cases pending Chris in WSL.
- Step 2 (WSL, same checkout as Task 2): `cd /root/qc/tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent smoke/inspect/inspect-pipe.test.ts` → `ok | 2 passed | 0 failed (31s)`, exit 0. A rerun without `--agent` printed the byte counts, and `ok | 2 passed | 0 failed (9s)`:
  - `quarto inspect docs/smoke-all/typst/margin-layout: 155737 bytes`
  - `quarto inspect /tmp/quarto-inspect-pipeb505d9662c3b6860/project: 1250190 bytes` (above 1048576)
  - These two lines also go in the PR description.
- Outstanding steps: none for Task 6.

### Task 7: Prove each test can fail, then update the preview rule

- Step 1 (Windows), break 1: replaced `await reloader.reloadClients(reloadTarget);` with `void 0;` in `src/command/preview/preview.ts`; the prompt's PATH-prefixed `run-tests.ps1 --agent smoke/preview/preview-reload.test.ts` command failed with `timed out after 30000 ms: messages: [..., "render:stop:true"]` and `FAILED | 0 passed | 1 failed (45s)`. After the one-file revert, the same command returned `ok | 1 passed | 0 failed (9s)`.
- Step 1 (Windows), break 2: the planned plain `return null;` first statement made the rest of `readKernelTransportFile` unreachable; the dev launcher's type check stopped the run with `TS18046 [ERROR]: 'e' is of type 'unknown'.` at the `e.toString()` line and `error: Type checking failed.` This was reported before continuing.
- Step 1 (Windows), revised break 2: `if (transportFile) return null;` kept the remaining code reachable and passed the launcher's type check. `run-tests.ps1 --agent smoke/jupyter/daemon.test.ts` then failed during the first `quarto render --execute-daemon 120`, with `WARN: Unable to start Jupyter kernel for ...\tests\docs\jupyter\daemon\daemon.quarto_ipynb`, `WARN: Error encountered when rendering files`, and `FAILED | 0 passed | 1 failed (1m5s)`, rather than at the plan's second-render assertion. After the one-file revert, the restored test returned `ok | 1 passed | 0 failed (57s)`. The `Get-CimInstance Win32_Process` query for `python.exe` command lines matching `ipykernel` returned no output.
- Step 1 (Windows), break 5: replaced `devServer.reloadClients(reloadTarget);` with `void 0;` in `src/project/serve/watch.ts`; `run-tests.ps1 --agent smoke/preview/preview-project-reload.test.ts` failed with `timed out after 60000 ms: messages: ["render:start:0", ..., "render:stop:true"]` and `FAILED | 0 passed | 1 failed (1m16s)`. After the one-file revert, the restored test returned `ok | 1 passed | 0 failed (17s)`.
- Step 1 (Windows), break 6: removed the Windows `taskkill` branch so `killProcess` called `Deno.kill(pid, signal)` for every pid. `run-tests.ps1 --agent unit/process-group.test.ts` failed inside `killProcess` with the exact error text `TypeError: Invalid pid` and `FAILED | 0 passed | 1 failed | 2 ignored (2s)`.
  - `run-tests.ps1 --agent smoke/preview/preview-reload.test.ts`: fails; on Windows withTempDir's os error 32 hides the stopPreview error because the preview deno.exe is left running. The visible summary was `FAILED | 0 passed | 1 failed (30s)`. The required preview query found PID 8748 running `quarto.ts preview doc.qmd --no-browser --port 7260`; `Stop-Process -Id 8748 -Force` stopped only that PID, and the follow-up query returned no output.
  - `run-tests.ps1 --agent smoke/preview/preview-project-reload.test.ts`: fails; on Windows withTempDir's os error 32 hides the stopPreview error because the preview deno.exe is left running. The visible summary was `FAILED | 0 passed | 1 failed (16s)`. The required preview query found PID 49204 running `quarto.ts preview --no-browser --port 6876`; `Stop-Process -Id 49204 -Force` stopped only that PID, and the follow-up query returned no output.
  - After reverting only `src/deno_ral/process.ts`, the three restored tests passed: `unit/process-group.test.ts` → `ok | 1 passed | 0 failed | 2 ignored (7s)`; `smoke/preview/preview-reload.test.ts` → `ok | 1 passed | 0 failed (10s)`; `smoke/preview/preview-project-reload.test.ts` → `ok | 1 passed | 0 failed (13s)`. The leftover-preview query returned no output after each restored run.
- Step 1 (WSL, `/root/qc` at `a1cda19a5`, `QUARTO_TEST_BIN` unset), break 3: before the break `git status --short src/deno_ral/process.ts` printed nothing. Deleted the `if (e instanceof Deno.errors.BrokenPipe) { return written; }` block (lines 258-260) from `writeAllSync`'s `catch`; `git status --short src` listed only `src/deno_ral/process.ts`. `./run-tests.sh --agent smoke/inspect/inspect-pipe.test.ts` failed both cases at the `head -c 1` check with `Values are not equal: quarto inspect | head -c 1 exited 1` followed by `ERROR: BrokenPipe: Broken pipe (os error 32)` and a stack through `writeAllSync` → `writeStdoutSync` → `src/command/inspect/cmd.ts:63:9`; the diff line was `-   1` / `+   0`. Summary: `FAILED | 0 passed | 2 failed (26s)`. The plan names the generated-project case; the largest-docs-project case failed the same way. After `git checkout -- src/deno_ral/process.ts`, the same command returned `ok | 2 passed | 0 failed (21s)`.
- Step 1 (WSL), break 4: before the break `git status --short src/deno_ral/process.ts` printed nothing. Deleted the `detached: options.detached,` line from `commandOptions`; `git status --short src` listed only that file. `./run-tests.sh --agent unit/process-group.test.ts` failed with `Values are not equal: the grandchild should be in the group the detached child leads` (diff `-   2086` / `+   2417`) in `process group - killProcess(-pid) on a detached child kills its grandchild`. Summary: `FAILED | 1 passed | 1 failed | 1 ignored (230ms)`. After `git checkout -- src/deno_ral/process.ts`, the same command returned `ok | 2 passed | 0 failed | 1 ignored (246ms)`.
- Every temporary source break was reverted with `git checkout -- <the one file>` after `git status --short src` listed that file alone. No break was committed.
- Step 2: replaced the paragraph under `.claude/rules/preview/overview.md` “Verifying a preview change” with the planned description of both automated preview tests, their process-group/tree stop and port-release checks, their manual-coverage limits, and the Playwright static fixture server.
- Deviations:
  - maintainer decision: for break 2, use `if (transportFile) return null;` instead of plain `return null;` to preserve reachability and the `instanceof Error` narrowing; the resulting behavior failure is the first-render `Unable to start Jupyter kernel` quoted above, not the plan's original second-render assertion.
  - maintainer decision: under break 6, `withTempDir`'s `os error 32` is expected and hides the rethrown `stopPreview` error because only `cmd.exe` ends and the preview `deno.exe` retains the temp folder; record `TypeError: Invalid pid` as break 6's exact error text and the quoted generic failure sentence for each preview test, stop the leftover previews by PID, and require all three restored tests to pass with no leftover preview.
  - maintainer decision: in the Step 2 replacement paragraph, describe the Playwright suite as serving pre-rendered files with a static Python server (`tests/integration/playwright/src/fixture-server.py`), not with `python -m http.server`.
  - review fix, break 2 rerun: the reuse-only break (step text above) made `run-tests.ps1 --agent smoke/jupyter/daemon.test.ts` fail with `AssertionError: second render started a new kernel instead of reusing the daemon:` and `FAILED | 0 passed | 1 failed (59s)`. After the one-file revert, the first restored run failed without its output captured; the next two passed (`ok | 1 passed | 0 failed (1m3s)`, `(52s)`) and no `python.exe` Jupyter process was left running.
  - review fix: `startPreview` waits 90 s, not 180 s, so a startup timeout reaches `stopPreview` before `unitTest`'s fixed 120 s limit; the project test's `fetch` has a 10 s `AbortSignal.timeout`.
- Outstanding steps: none for Task 7. Chris notes the six failure messages in the PR description.

### Wrap-up (coordinator, 2026-12-02)

- Branch merged with `upstream/main` twice (`5ec2c536f`, `d519ac3a3`): both conflicts were step 5 of `HANDOFF.md`, which now says 14b is in review (#15453) and PR 22 is merged.
- Verification (Windows), first run: the five new files plus every `smoke/jupyter` and `smoke/inspect` test file, `run-tests.ps1 --agent` → `FAILED | 20 passed | 1 failed | 4 ignored (6m3s)`. The failure was `smoke/jupyter/daemon.test.ts`: `timed out after 2 minutes`. Alone, the same test took `1m45s` while other agents loaded the machine, then `1m4s` idle; its four renders measured by hand took 16.1, 16.2, 8.6 and 15.4 s. Cause: about 60 s of renders inside `unitTest`'s fixed 120 s race, with no margin under load.
  - maintainer decision: `unitTest` honours `TestContext.timeout` (default unchanged at 120 s); the daemon test sets 300 s, the document preview test 180 s and the website preview test 240 s, each above the sum of its waits (90 s start, 10 s connect, 30 or 60 s reload, 10 s fetch for the website, 5 s close, 10 s port release). No existing `unitTest` passed a `timeout`. Check: with the daemon test's timeout set to 5000, the test failed with `timed out after 5 s` (`FAILED | 0 passed | 1 failed (5s)`); the leftover daemon was then aborted with a `--no-execute-daemon` render and no kernel was left.
- Verification (Windows), rerun with the timeouts: same file list → `ok | 21 passed | 0 failed | 4 ignored (3m14s)`; no `python.exe` kernel or test `deno.exe` left running. The existing Jupyter tests rewrite `tests/docs/jupyter/cache-non-default/.gitignore` and `tests/docs/jupyter/issue-12374.ipynb` and leave render outputs under `tests/docs/jupyter/`; that comes from those tests, not this branch, and nothing of it is committed.
- `quarto run --dev tools/check-runtime-boundary.ts` → `OK: no count exceeds the baseline.`, `tests 775 (baseline 775)`.
- Whole-branch checks of README "How to execute a plan": the `globalThis`/indirect `Deno` grep and the `PR [0-9]` comment grep print nothing; the function grep lists the 14 functions of the step-0 function audit and no other.
- Review checklist: ticked from a read of the committed code. Not ticked: the Windows tree-kill case running on Windows CI, pending the PR's CI run (`process-group.test.ts` runs it with `ignore: !isWindows`). The timeout item is met by the per-test timeouts above, not by the waits overlapping.
- Finding for PR 28 (recorded in `OPEN-DECISIONS.md`, PR 28 Task 3 Step 2 row): its plan still says the Windows case makes a second `killProcess` call that throws `ESRCH`; that assertion was removed in Task 2.
- Known, not changed: `stopPreview` waits for the launcher's exit status with no deadline of its own; the per-test timeout makes the test fail, but `Promise.race` (`tests/test.ts:311`) does not cancel the pending `stopPreview`.
- Outstanding: Windows and Linux CI on #15453. macOS is pending: it was not run by hand and the PR matrix has no macOS leg; the scheduled built-version run on `macos-latest` (`test-smokes-built.yml`) after merge covers the `smoke/` tests only (binary mode with no arguments runs `smoke/`), so `unit/process-group.test.ts` still needs an explicit macOS run (closeout, `OPEN-DECISIONS.md` PR 28 row).
