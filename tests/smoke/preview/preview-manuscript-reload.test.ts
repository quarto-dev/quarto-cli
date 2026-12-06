/*
 * preview-manuscript-reload.test.ts
 *
 * Copyright (C) 2026 Posit Software, PBC
 *
 * Repeated edits of a notebook during `quarto preview` of a manuscript
 * project (#13464). The bug only appeared from the second edit.
 */

import { assert } from "../../asserts.ts";
import { unitTest } from "../../test.ts";
import { withTempDir, writeFixture } from "../../utils.ts";
import { waitFor } from "../../process-helpers.ts";
import { startPreview, stopPreview } from "./preview-helpers.ts";
import { join } from "../../../src/deno_ral/path.ts";
import {
  existsSync,
  readTextFileSync,
  writeTextFileSync,
} from "../../../src/deno_ral/fs.ts";

const kConfig = `project:
  type: manuscript
  render:
    - "*.qmd"
manuscript:
  article: index.qmd
format: html
`;
const kEdits = 3;
const notebook = (version: number) =>
  `---\ntitle: Notebook\n---\n\nNotebook version ${version}.\n`;

unitTest(
  "preview - a manuscript notebook re-renders on every edit (#13464)",
  () =>
    withTempDir(async (dir) => {
      const project = join(dir, "manuscript");
      writeFixture(project, "_quarto.yml", kConfig);
      writeFixture(project, "index.qmd", "---\ntitle: Article\n---\n\nText.\n");
      writeFixture(project, "notebook.qmd", notebook(0));
      const source = join(project, "notebook.qmd");
      const outputs = ["notebook-preview.html", "notebook.out.ipynb"].map(
        (file) => join(project, "_manuscript", file),
      );

      const run = await startPreview(project, []);
      try {
        for (let version = 1; version <= kEdits; version++) {
          await new Promise((resolve) => setTimeout(resolve, 1100));
          writeTextFileSync(source, notebook(version));

          const stale = () =>
            outputs.filter((output) =>
              !existsSync(output) ||
              !readTextFileSync(output).includes(`Notebook version ${version}.`)
            );
          await waitFor(
            () => stale().length === 0 || run.log().includes("ERROR"),
            60000,
            () => `edit ${version}: stale ${stale().join(", ")}\n${run.log()}`,
          );
          assert(
            !run.log().includes("ERROR"),
            `edit ${version} failed to render\n${run.log()}`,
          );
        }
      } finally {
        await stopPreview(run);
      }
    }, "quarto-preview-manuscript"),
  // Above the sum of the waits: 90 s start, 3 x 61.1 s edits, 10 s port release.
  { timeout: 360000 },
);
