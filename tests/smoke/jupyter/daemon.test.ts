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
    assert(
      first.stderr.includes(kStarting),
      `first render started no daemon:\n${first.stderr}`,
    );

    const second = await render("--execute-daemon", "120");
    assert(
      !second.stderr.includes(kStarting),
      `second render started a new kernel instead of reusing the daemon:\n${second.stderr}`,
    );
    assertEquals(
      second.pid,
      first.pid,
      "the daemon's kernel should run both renders",
    );

    const oneshot = await render("--no-execute-daemon");
    assert(oneshot.stderr.includes(kStarting), oneshot.stderr);
    assert(
      oneshot.pid !== first.pid,
      "one-shot render reused the daemon kernel",
    );
    // abortKernel swallows errors, so check the daemon's kernel exited.
    await waitFor(
      () => isProcessGone(first.pid),
      10000,
      () =>
        `daemon kernel ${first.pid} still running after --no-execute-daemon`,
    );
  },
  {
    // Four renders, each starting Quarto and most a kernel: about 60 s on an
    // idle Windows machine and over 120 s under load.
    timeout: 300000,
    teardown: () => {
      if (existsSync(output.outputPath)) removeSync(output.outputPath);
      if (existsSync(output.supportPath)) {
        removeSync(output.supportPath, { recursive: true });
      }
      return Promise.resolve();
    },
  },
);
