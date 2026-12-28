/*
 * preview-embed-reload.test.ts
 *
 * Copyright (C) 2026 Posit Software, PBC
 *
 * Repeated edits during `quarto preview` of a single document that embeds
 * another .qmd (#13464).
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

const kEdits = 3;
const embedded = (version: number) =>
  `---\ntitle: Embedded\n---\n\nEmbedded version ${version}.\n`;
const doc = (version: number) =>
  `---\ntitle: Doc\nformat: html\n---\n\nDocument version ${version}.\n\n{{< embed embedded.qmd >}}\n`;

unitTest(
  "preview - a document embedding a .qmd re-renders on every edit (#13464)",
  () =>
    withTempDir(async (dir) => {
      writeFixture(dir, "embedded.qmd", embedded(0));
      writeFixture(dir, "doc.qmd", doc(0));
      const output = join(dir, "doc.html");

      const run = await startPreview(dir, ["doc.qmd"]);
      try {
        for (let version = 1; version <= kEdits; version++) {
          await new Promise((resolve) => setTimeout(resolve, 1100));
          // Only doc.qmd is watched, so it is written last.
          writeTextFileSync(join(dir, "embedded.qmd"), embedded(version));
          writeTextFileSync(join(dir, "doc.qmd"), doc(version));

          const current = () => {
            const html = existsSync(output) ? readTextFileSync(output) : "";
            return html.includes(`Document version ${version}.`) &&
              html.includes(`Embedded version ${version}.`);
          };
          await waitFor(
            () => current() || run.log().includes("ERROR"),
            60000,
            () => `edit ${version}: ${output} is stale\n${run.log()}`,
          );
          assert(
            !run.log().includes("ERROR"),
            `edit ${version} failed to render\n${run.log()}`,
          );
        }
      } finally {
        await stopPreview(run);
      }
    }, "quarto-preview-embed"),
  // Above the sum of the waits: 90 s start, 3 x 61.1 s edits, 10 s port release.
  { timeout: 360000 },
);
