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
    // Below the test's timeout, so a startup timeout still stops the preview.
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

/** Opens the preview's live-reload socket the way the injected client does:
 *  reads the session token from the served page and sends it in the URL. */
export async function connectPreviewSocket(
  run: PreviewRun,
  timeoutMs: number,
): Promise<WebSocket> {
  const deadline = Date.now() + timeoutMs;
  const pageUrl = `http://${kHost}:${run.port}/`;
  let token: string | undefined;
  while (token === undefined) {
    try {
      const page = await (await fetch(pageUrl)).text();
      token = page.match(/"token":"([^"]+)"/)?.[1];
    } catch {
      // not bound yet
    }
    if (token === undefined) {
      if (Date.now() > deadline) {
        throw new Error(`no preview token in ${pageUrl}\n${run.log()}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
  return await connectWebSocket(
    `ws://${kHost}:${run.port}/?quartoPreviewToken=${
      encodeURIComponent(token)
    }`,
    Math.max(deadline - Date.now(), 1000),
  );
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
    assert(
      !status.success,
      `preview exited 0 after being stopped\n${run.log()}`,
    );
    assert(
      await waitForPort({ port: run.port, hostname: kHost }, 10000),
      `port ${run.port} still bound 10 s after the stop\n${run.log()}`,
    );
  }
}
