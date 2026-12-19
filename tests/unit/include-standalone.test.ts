/*
 * include-standalone.test.ts
 *
 * Copyright (C) 2026 Posit Software, PBC
 */

import { assert } from "testing/asserts";
import { join } from "../../src/deno_ral/path.ts";
import { standaloneInclude } from "../../src/core/handlers/include-standalone.ts";
import { LanguageCellHandlerContext } from "../../src/core/handlers/types.ts";
import { unitTest } from "../test.ts";

unitTest(
  "include-standalone detects circular includes between included files",
  async () => {
    const dir = Deno.makeTempDirSync({ prefix: "quarto-include-cycle-" });
    try {
      const main = join(dir, "main.qmd");
      Deno.writeTextFileSync(main, "{{< include a.qmd >}}\n");
      Deno.writeTextFileSync(
        join(dir, "a.qmd"),
        "A\n\n{{< include b.qmd >}}\n",
      );
      Deno.writeTextFileSync(
        join(dir, "b.qmd"),
        "B\n\n{{< include a.qmd >}}\n",
      );

      const context = {
        options: {
          context: { target: { source: main } },
          state: {},
        },
        resolvePath: (filename: string) => join(dir, filename),
      } as unknown as LanguageCellHandlerContext;

      let message = "";
      try {
        await standaloneInclude(context, "a.qmd");
      } catch (error) {
        message = error instanceof Error ? error.message : String(error);
      }

      assert(
        message.includes(
          "Include directive found circular include of file a.qmd.",
        ),
        message,
      );
    } finally {
      Deno.removeSync(dir, { recursive: true });
    }
  },
);
