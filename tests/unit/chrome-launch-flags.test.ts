/*
 * chrome-launch-flags.test.ts
 *
 * Copyright (C) 2026 Posit Software, PBC
 */

import { assert } from "testing/asserts";
import { join } from "path";
import { criClient } from "../../src/core/cri/cri.ts";
import { findOpenPort } from "../../src/core/port.ts";
import { existsSync } from "../../src/deno_ral/fs.ts";
import { unitTest } from "../test.ts";
import { writeFakeExecutable } from "./chrome-launch-fixtures.ts";

// A fake Chrome that records its own argv -- exactly what criClient passed
// as Chrome's command line -- to a JSON file, then serves /json/list so
// criClient's readiness check resolves. A /shutdown route lets the test
// terminate it deterministically instead of guessing at a lifetime.
async function writeFakeChromeExecutable(
  dir: string,
  argvOutPath: string,
  port: number,
): Promise<string> {
  return writeFakeExecutable(
    dir,
    "fake-chrome",
    [
      "const args = Deno.args;",
      `await Deno.writeTextFile(${
        JSON.stringify(argvOutPath)
      }, JSON.stringify(args));`,
      `Deno.serve({ port: ${port}, onListen: () => {} }, (req) => {`,
      "  const url = new URL(req.url);",
      '  if (url.pathname === "/json/list") {',
      // criClient now waits for a real page target (awaitPageTarget), so
      // this must look like deno-cri's own defaultTarget expects, not just
      // any 200.
      "    return new Response(",
      `      JSON.stringify([{ type: "page", webSocketDebuggerUrl: "ws://localhost:${port}/devtools/page/1" }]),`,
      "      { status: 200 },",
      "    );",
      '  } else if (url.pathname === "/shutdown") {',
      "    setTimeout(() => Deno.exit(0), 50);",
      '    return new Response("", { status: 200 });',
      "  }",
      '  return new Response("", { status: 404 });',
      "});",
    ],
    argvOutPath,
  );
}

// Polls until the fake Chrome's port stops answering, i.e. the process has
// actually exited. Waiting on this (rather than a fixed delay after the
// /shutdown request) avoids removing the temp dir while the still-running
// process holds its script file open, which fails with "file in use" on
// Windows. Returns whether the port actually closed, so a stuck process
// can be reported instead of failing silently.
async function waitForPortClosed(
  port: number,
  timeoutMs = 2000,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      await fetch(`http://localhost:${port}/json/list`);
    } catch {
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return false;
}

unitTest(
  "chrome-launch-flags - headless mode and required flags",
  async () => {
    const port = findOpenPort();
    const dir = await Deno.makeTempDir({ prefix: "chrome-launch-flags-" });
    let primaryError: unknown;
    let client: Awaited<ReturnType<typeof criClient>> | undefined;
    let profileDir: string | undefined;
    try {
      const argvOutPath = join(dir, "argv.json");
      const fakeChrome = await writeFakeChromeExecutable(
        dir,
        argvOutPath,
        port,
      );

      // Read-only: never set/delete Deno.env in this suite. Test files
      // share Deno.env under the default parallel runner, and save/restore
      // doesn't help (see llm-docs/testing-patterns.md, "Environment
      // Variable Testing Pitfalls"). Mirror criClient's own
      // default-substitution logic against whatever value is actually
      // ambient, rather than forcing a specific one.
      const ambientHeadlessMode =
        Deno.env.get("QUARTO_CHROMIUM_HEADLESS_MODE") ?? "none";
      const expectedHeadlessFlag = ambientHeadlessMode === "none"
        ? "--headless"
        : `--headless=${ambientHeadlessMode}`;

      client = await criClient(fakeChrome, port);

      const argv = JSON.parse(
        await Deno.readTextFile(argvOutPath),
      ) as string[];
      assert(
        argv.includes(expectedHeadlessFlag),
        `expected ${expectedHeadlessFlag} in ${JSON.stringify(argv)}`,
      );
      assert(argv.includes("--no-sandbox"));
      assert(argv.includes("--disable-gpu"));
      assert(argv.includes("--renderer-process-limit=1"));
      assert(argv.includes(`--remote-debugging-port=${port}`));
      // Without a profile dir of its own, the browser picks one that Quarto
      // does not know about and cannot remove.
      profileDir = argv.find((a) => a.startsWith("--user-data-dir="))
        ?.slice("--user-data-dir=".length);
      assert(
        profileDir !== undefined && existsSync(profileDir),
        `expected an existing --user-data-dir in ${JSON.stringify(argv)}`,
      );
      // A keychain prompt for the throwaway profile would block the browser.
      assert(argv.includes("--use-mock-keychain"));
      // criClient passes url: "about:blank" so chrome-headless-shell creates
      // a page target on its own during startup -- without it, a Chrome
      // launched with no positional URL reports zero targets at all, and
      // criClient's awaitPageTarget wait never succeeds.
      assert(
        argv.includes("about:blank"),
        `expected about:blank in ${JSON.stringify(argv)}`,
      );
    } catch (e) {
      primaryError = e;
    }

    // Cleanup runs unconditionally, but a failure here must not silently
    // hide a genuine assertion failure above (or vice versa) -- combine
    // both into an AggregateError rather than letting one overwrite the
    // other, which is what a second throw from a finally block would do.
    const cleanupErrors: unknown[] = [];
    await fetch(`http://localhost:${port}/shutdown`).catch(() => {});
    const closed = await waitForPortClosed(port);
    // The browser is already gone, and no page was ever opened: close() must
    // cope with both and still remove the profile.
    await client?.close().catch((e) => cleanupErrors.push(e));
    if (profileDir !== undefined && existsSync(profileDir)) {
      cleanupErrors.push(new Error(`close() left ${profileDir} in place`));
    }
    if (!closed) {
      cleanupErrors.push(
        new Error(
          `fake Chrome on port ${port} did not shut down; left ${dir} in place`,
        ),
      );
    } else {
      await Deno.remove(dir, { recursive: true }).catch((e) => {
        cleanupErrors.push(new Error(`failed to remove ${dir}: ${e}`));
      });
    }

    if (primaryError !== undefined && cleanupErrors.length > 0) {
      throw new AggregateError(
        [primaryError, ...cleanupErrors],
        "chrome-launch-flags test failed and cleanup also failed",
      );
    }
    if (primaryError !== undefined) {
      throw primaryError;
    }
    if (cleanupErrors.length > 0) {
      throw new AggregateError(
        cleanupErrors,
        "chrome-launch-flags cleanup failed",
      );
    }
  },
);
