/*
 * project-render-subdirectory.test.ts
 *
 * Copyright (C) 2026 Posit Software, PBC
 */

import { safeRemoveSync } from "../../../src/deno_ral/fs.ts";
import { join, resolve } from "../../../src/deno_ral/path.ts";
import { testQuartoCmd } from "../../test.ts";
import { docs } from "../../utils.ts";
import { fileExists, fileNotExists, noErrors } from "../../verify.ts";

const project = resolve(docs("project/render-subdirectory"));
const output = join(project, "_site");
const cleanup = () => {
  safeRemoveSync(output, { recursive: true });
  safeRemoveSync(join(project, ".quarto"), { recursive: true });
  safeRemoveSync(join(project, ".gitignore"));
  return Promise.resolve();
};

testQuartoCmd(
  "render",
  [],
  [
    noErrors,
    fileExists(join(output, "ai", "pt", "index.html")),
    fileExists(join(output, "ai", "pt", "nested", "index.html")),
    fileNotExists(join(output, "ai", "pt2", "index.html")),
  ],
  { cwd: () => join(project, "ai", "pt"), setup: cleanup, teardown: cleanup },
  "render from a project subdirectory excludes a sibling with the same prefix",
);
