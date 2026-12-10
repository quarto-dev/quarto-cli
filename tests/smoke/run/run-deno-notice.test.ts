/*
 * run-deno-notice.test.ts
 *
 * .ts scripts run on Deno print a one-time notice about the move to Node in
 * Quarto 1.13; QUARTO_RUN_DENO_NOTICE=0 hides it. The test runners set it to 0
 * for the whole suite, so these tests set it explicitly for their subprocess.
 *
 * Copyright (C) 2026 Posit Software, PBC
 */

import { join, resolve } from "../../../src/deno_ral/path.ts";
import { removeIfExists } from "../../../src/core/path.ts";
import { execProcess } from "../../../src/core/process.ts";
import { assert, assertEquals } from "../../asserts.ts";
import { docs } from "../../utils.ts";
import { quartoDevBinCmd, quartoSpawnEnvOptions } from "../../quarto-cmd.ts";
import { unitTest } from "../../test.ts";

const projectDir = docs("project/prepost/deno-notice");
const kNoticeRe = /runs on Deno\. Starting with Quarto 1\.13/g;

async function quarto(args: string[], notice: string, cwd?: string) {
  const result = await execProcess(
    {
      cmd: resolve(quartoDevBinCmd()),
      args,
      cwd,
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
    stdout: result.stdout ?? "",
    output,
    count: (output.match(kNoticeRe) ?? []).length,
  };
}

const cleanup = () => {
  for (const dir of ["_output", ".quarto"]) {
    removeIfExists(join(projectDir, dir));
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

unitTest(
  "run-deno-notice - project scripts print it when quarto runs from Quarto's resources",
  async () => {
    // project scripts are passed relative to the project directory;
    // `quarto --paths` prints the bin and share (resources) directories
    const paths = await quarto(["--paths"], "1");
    assert(paths.success, paths.output);
    const sharePath = paths.output.split(/\r?\n/).filter((l) => l)[1];
    const { success, output, count } = await quarto(
      ["render", resolve(projectDir)],
      "1",
      sharePath,
    );
    assert(success, output);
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
  const { success, stdout, output, count } = await quarto([
    "run",
    join(projectDir, "pre.ts"),
  ], "1");
  assert(success, output);
  assertEquals(count, 1, output);
  // stdout is the script's own output (callers such as ipynb-filters read it)
  assertEquals(stdout.trim(), "deno-notice pre-render", output);
});

const internalDir = docs("run/deno-notice-internal");

unitTest(
  "run-deno-notice - Quarto's own scripts do not print it",
  async () => {
    // a raw HTML table in Typst output runs the bundled juice.ts script
    const { success, output, count } = await quarto(
      ["render", join(internalDir, "raw-html-table.qmd")],
      "1",
    );
    assert(success, output);
    assertEquals(count, 0, output);
  },
  {
    teardown: () => {
      for (const path of ["raw-html-table.pdf", ".quarto"]) {
        removeIfExists(join(internalDir, path));
      }
      return Promise.resolve();
    },
  },
);
