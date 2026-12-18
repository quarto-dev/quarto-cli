/*
 * exec-process-timeout.test.ts
 *
 * execProcess's `timeout` races the child against a timer. When the child
 * wins, the timer must not stay armed: it ran for the full timeout after the
 * call returned (twice per call), which the timer sanitizer reports.
 *
 * Copyright (C) 2026 Posit Software, PBC
 */

import { unitTest } from "../test.ts";
import { assert } from "../asserts.ts";
import { execProcess } from "../../src/core/process.ts";
import { execPath } from "../../src/deno_ral/process.ts";

unitTest(
  "execProcess - a child that ends before its timeout leaves no timer armed",
  async () => {
    const result = await execProcess(
      { cmd: execPath(), args: ["eval", "1"], stdout: "piped" },
      undefined,
      undefined,
      undefined,
      undefined,
      30_000,
    );
    assert(result.success, `child failed: ${result.stderr}`);
  },
);
