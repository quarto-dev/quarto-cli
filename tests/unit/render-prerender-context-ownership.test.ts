/*
 * render-prerender-context-ownership.test.ts
 *
 * Who closes which ProjectContext when a project has a pre-render script.
 *
 * renderProject() re-creates the project context after pre-render scripts.
 *   - render() (no pContext) builds the original context, so it closes it when
 *     the result carries the replacement; the caller closes the replacement.
 *   - renderProject() must NOT close a context its caller passes in: preview,
 *     serve and watch keep using it across renders (closing it trips
 *     `assert(this.index)` in the disk cache on the next access).
 *   - If renderProject() throws after building the replacement, it closes it.
 *
 * The leaked-database case is also covered by the sanitizers (an unclosed
 * context fails the test with `"database" was created ...`).
 *
 * Copyright (C) 2026 Posit Software, PBC
 */

import { unitTest } from "../test.ts";
import { assert, assertRejects } from "../asserts.ts";
import { withTempDir, writeFixture } from "../utils.ts";
import { join } from "../../src/deno_ral/path.ts";
import { existsSync } from "../../src/deno_ral/fs.ts";
import { render } from "../../src/command/render/render-shared.ts";
import { renderProject } from "../../src/command/render/project.ts";
import { projectContext } from "../../src/project/project-context.ts";
import { ProjectContext } from "../../src/project/types.ts";
import { notebookContext } from "../../src/render/notebook/notebook-context.ts";
import { renderServices } from "../../src/command/render/render-services.ts";
import { initYamlIntelligenceResourcesFromFilesystem } from "../../src/core/schema/utils.ts";

// A project (in `dir`) whose pre-render script runs, so renderProject()
// re-creates the context. With `mutate`, the script changes output-dir, which
// renderProject() rejects. The scripts use node:fs so this file makes no runtime-specific calls.
function makeProject(dir: string, mutate: boolean) {
  writeFixture(
    dir,
    "_quarto.yml",
    "project:\n  type: default\n  output-dir: _output\n  pre-render: pre.ts\n" +
      (mutate ? "metadata-files:\n  - _metadata.yml\n" : ""),
  );
  writeFixture(
    dir,
    "pre.ts",
    'import { writeFileSync } from "node:fs";\n' +
      (mutate
        ? 'writeFileSync("_metadata.yml", "project:\\n  output-dir: _other\\n");\n'
        : 'writeFileSync("pre-ran.txt", "ok");\n'),
  );
  writeFixture(
    dir,
    "index.qmd",
    "---\ntitle: Test\nformat: html\n---\n\nHello.\n",
  );
}

// Throws (`assert(this.index)`) if the context's disk cache was closed.
async function assertContextOpen(context: ProjectContext, what: string) {
  try {
    await context.diskCache.get(["version"]);
  } catch (e) {
    throw new Error(`${what}: context disk cache is closed: ${e}`);
  }
  assert(existsSync(context.temp.baseDir), `${what}: context temp dir removed`);
}

function renderOptions(services: ReturnType<typeof renderServices>) {
  return { services, flags: {}, pandocArgs: [] };
}

unitTest(
  "render() of a pre-render project returns an open replacement context",
  async () => {
    await initYamlIntelligenceResourcesFromFilesystem();
    await withTempDir(async (dir) => {
      makeProject(dir, false);
      const services = renderServices(notebookContext());
      let result;
      try {
        result = await render(dir, renderOptions(services));
        assert(!result.error, `render error: ${result.error?.message}`);
        assert(existsSync(join(dir, "pre-ran.txt")), "pre-render did not run");
        // the replacement context is still usable by the caller
        await assertContextOpen(result.context, "result.context");
      } finally {
        result?.context.cleanup();
        services.cleanup();
      }
    }, "quarto_test_prerender_");
  },
);

unitTest(
  "renderProject() leaves the context passed by its caller open (preview/serve/watch pattern)",
  async () => {
    await initYamlIntelligenceResourcesFromFilesystem();
    await withTempDir(async (dir) => {
      makeProject(dir, false);
      const nbContext = notebookContext();
      const project = (await projectContext(dir, nbContext))!;
      const results: ProjectContext[] = [];
      try {
        for (let i = 0; i < 2; i++) {
          const services = renderServices(nbContext);
          try {
            const result = await renderProject(
              project,
              { ...renderOptions(services), previewServer: true },
              [join(dir, "index.qmd")],
            );
            assert(!result.error, `render error: ${result.error?.message}`);
            results.push(result.context);
            // the pre-render script ran, so the result carries a replacement
            assert(
              result.context !== project,
              "expected a replacement context",
            );
            await assertContextOpen(
              project,
              `caller context after render ${i}`,
            );
            await assertContextOpen(result.context, `result context ${i}`);
          } finally {
            services.cleanup();
          }
        }
      } finally {
        results.forEach((c) => c.cleanup());
        project.cleanup();
      }
    }, "quarto_test_prerender_");
  },
);

unitTest(
  "renderProject() rejecting a pre-render mutation leaves the caller's context open",
  async () => {
    await initYamlIntelligenceResourcesFromFilesystem();
    await withTempDir(async (dir) => {
      makeProject(dir, true);
      const nbContext = notebookContext();
      const project = (await projectContext(dir, nbContext))!;
      const services = renderServices(nbContext);
      try {
        await assertRejects(
          () =>
            renderProject(project, renderOptions(services), [
              join(dir, "index.qmd"),
            ]),
          Error,
          "output-dir may not be mutated",
        );
        await assertContextOpen(project, "caller context after failed render");
      } finally {
        services.cleanup();
        project.cleanup();
      }
    }, "quarto_test_prerender_");
  },
);
