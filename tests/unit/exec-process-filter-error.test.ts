/*
 * exec-process-filter-error.test.ts
 *
 * When a stderrFilter throws, execProcess rejects. It must not leave the
 * child's stderr pipe open and unread: a child still writing would block on
 * the full pipe instead of meeting a broken pipe and ending.
 *
 * Copyright (C) 2026 Posit Software, PBC
 */

import { unitTest } from "../test.ts";
import { assert, assertRejects } from "../asserts.ts";
import { execProcess } from "../../src/core/process.ts";
import { execPath } from "../../src/deno_ral/process.ts";
import { existsSync } from "../../src/deno_ral/fs.ts";
import { join } from "../../src/deno_ral/path.ts";
import { createTempContext } from "../../src/core/temp.ts";

unitTest(
  "execProcess - a throwing stderrFilter does not leave the child blocked on its pipe",
  async () => {
    const temp = createTempContext();
    try {
      // The child writes far more than a pipe buffer to stderr, then records
      // that its write ended (finished or failed) by creating `ended`.
      const ended = join(temp.baseDir, "ended");
      const script = `import { writeSync, writeFileSync } from "node:fs";
const b = new Uint8Array(4 * 1024 * 1024).fill(120);
try { let o = 0; while (o < b.length) o += writeSync(2, b, o); }
finally { writeFileSync(${JSON.stringify(ended)}, ""); }
`;
      await assertRejects(() =>
        execProcess(
          {
            cmd: execPath(),
            args: ["eval", script],
            stdout: "piped",
            stderr: "piped",
          },
          undefined,
          undefined,
          () => {
            throw new Error("filter failed");
          },
        )
      );
      const deadline = Date.now() + 10_000;
      while (!existsSync(ended) && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 100));
      }
      assert(existsSync(ended), "child still blocked writing to stderr");
    } finally {
      temp.cleanup();
    }
  },
);
