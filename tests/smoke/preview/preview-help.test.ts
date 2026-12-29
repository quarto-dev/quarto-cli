/*
 * preview-help.test.ts
 *
 * Copyright (C) 2026 Posit Software, PBC
 *
 * `quarto preview -h` shows the preview help and exits, like `--help` and
 * like `quarto render -h`, instead of forwarding `-h` to pandoc and starting
 * a preview (#15367).
 */

import { assert, assertEquals } from "../../asserts.ts";
import { join } from "../../../src/deno_ral/path.ts";
import { writeTextFileSync } from "../../../src/deno_ral/fs.ts";
import { execProcess } from "../../../src/core/process.ts";
import { unitTest } from "../../test.ts";
import { withTempDir } from "../../utils.ts";
import { quartoDevBinCmd, quartoSpawnEnvOptions } from "../../quarto-cmd.ts";

for (const args of [["-h"], ["doc.qmd", "-h"]]) {
  unitTest(
    `preview - \`quarto preview ${args.join(" ")}\` shows help`,
    () =>
      withTempDir(async (dir) => {
        writeTextFileSync(join(dir, "doc.qmd"), "---\ntitle: help\n---\n");
        const result = await execProcess({
          cmd: quartoDevBinCmd(),
          args: ["preview", ...args],
          cwd: dir,
          ...quartoSpawnEnvOptions(),
          stdout: "piped",
          stderr: "piped",
        });
        const shown = `stdout:\n${result.stdout}\nstderr:\n${result.stderr}`;
        assertEquals(result.code, 0, shown);
        assert(
          result.stdout?.includes("quarto preview [file] [args...]"),
          shown,
        );
        assert(!result.stdout?.includes("pandoc -h"), shown);
      }),
  );
}
