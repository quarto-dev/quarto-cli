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
  spawn,
} from "../../src/deno_ral/process.ts";
import { isProcessGone, processGroupOf, waitFor } from "../process-helpers.ts";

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
  "process tree - killProcess(-pid) on Windows ends the detached child and its grandchild (taskkill /T)",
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
      // A second call reports the tree as gone (killProcess: ESRCH).
      let code: string | undefined;
      try {
        killProcess(-tree.child.pid, "SIGTERM");
      } catch (e) {
        code = (e as { code?: string }).code;
      }
      assertEquals(code, "ESRCH", "killing a dead tree should throw ESRCH");
    } finally {
      await stopTree(tree);
    }
  },
  { ignore: !isWindows },
);
