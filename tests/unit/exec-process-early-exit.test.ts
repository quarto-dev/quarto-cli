/*
 * exec-process-early-exit.test.ts
 *
 * A child that exits without reading its stdin makes the parent's write fail
 * (broken pipe). That is not a failure of execProcess: the child's exit
 * status says what went wrong, and execProcess must still drain its stdout
 * and stderr. Throwing instead replaced the child's own error with the pipe
 * error and left both output pipes open and unread.
 *
 * The input is far larger than a pipe buffer, so the write cannot complete
 * before the child is gone.
 *
 * Copyright (C) 2026 Posit Software, PBC
 */

import { unitTest } from "../test.ts";
import { assertEquals } from "../asserts.ts";
import { execProcess } from "../../src/core/process.ts";
import { isWindows } from "../../src/deno_ral/platform.ts";

unitTest(
  "execProcess - a child that exits without reading its stdin reports its exit status",
  async () => {
    const cmd = isWindows ? "cmd" : "sh";
    const script = "echo child-stdout&& echo child-stderr 1>&2&& exit 1";
    const args = isWindows
      ? ["/c", script]
      : ["-c", "echo child-stdout; echo child-stderr 1>&2; exit 1"];
    const result = await execProcess(
      { cmd, args, stdout: "piped", stderr: "piped" },
      "x".repeat(1 << 20),
    );
    assertEquals(result.success, false);
    assertEquals(result.code, 1);
    assertEquals(result.stdout?.trim(), "child-stdout");
    assertEquals(result.stderr?.trim(), "child-stderr");
  },
);
