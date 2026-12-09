/*
 * run-deno-notice.test.ts
 *
 * .ts scripts run on Deno print a one-time notice about the move to Node in
 * Quarto 1.13; QUARTO_RUN_DENO_NOTICE=0 hides it. The test runners set it to 0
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
const kNoticeRe = /runs on Deno\. Starting with Quarto 1\.13/g;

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
  return {
    success: result.success,
    output,
    count: (output.match(kNoticeRe) ?? []).length,
  };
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

unitTest(
  "run-deno-notice - pre and post .ts scripts print the notice once",
  async () => {
    const { success, output, count } = await quarto(
      ["render", projectDir],
      "1",
    );
    assert(success, output);
    assert(output.includes("deno-notice pre-render"), output);
    assert(output.includes("deno-notice post-render"), output);
    assertEquals(count, 1, output);
  },
  { teardown: cleanup },
);

unitTest("run-deno-notice - QUARTO_RUN_DENO_NOTICE=0 hides it", async () => {
  const { success, output, count } = await quarto(["render", projectDir], "0");
  assert(success, output);
  assertEquals(count, 0, output);
}, { teardown: cleanup });

unitTest("run-deno-notice - quarto run prints it", async () => {
  const { success, output, count } = await quarto([
    "run",
    join(projectDir, "pre.ts"),
  ], "1");
  assert(success, output);
  assertEquals(count, 1, output);
});
