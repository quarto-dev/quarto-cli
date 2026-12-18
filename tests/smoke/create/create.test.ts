/*
* create.test.ts
*
* Copyright (C) 2020-2022 Posit Software, PBC
*
*/

import { execProcess } from "../../../src/core/process.ts";
import { join } from "../../../src/deno_ral/path.ts";
import { walkSync } from "../../../src/deno_ral/fs.ts";
import { CreateResult } from "../../../src/command/create/cmd-types.ts";
import { assert } from "testing/asserts";
import { quartoDevCmd } from "../../utils.ts";
import { quartoSpawnEnvOptions } from "../../quarto-cmd.ts";

const kCreateTypes: Record<string, string[]> = {
  "project": ["website", "default", "book", "website:blog"],
  "extension": [
    "filter",
    "shortcode",
    "revealjs-plugin",
    "journal",
    "format:html",
    "format:pdf",
    "format:docx",
    "format:revealjs",
    "engine",
  ],
};

const tempDir = Deno.makeTempDirSync();
for (const type of Object.keys(kCreateTypes)) {
  for (const template of kCreateTypes[type]) {
    Deno.test({
      name: `quarto create ${type} ${template}`,
      sanitizeResources: true,
      sanitizeOps: true,
      sanitizeExit: true,
      fn: async (t) => {
        // Configure the item to test
        const artifactName = template.replaceAll(/:/gm, "");
        const artifactPath = join(tempDir, artifactName);
        const createDirective = {
          type,
          directive: {
            directory: artifactPath,
            template,
            name: artifactName,
          },
        };

        // Create the artifact
        let result: CreateResult | undefined = undefined;
        await t.step(`> quarto ${type} ${template}`, async () => {
          // test quarto cmd render
          const cmd = [quartoDevCmd(), "create", "--json"];
          const stdIn = JSON.stringify(createDirective);
          const process = await execProcess({
            cmd: cmd[0],
            args: cmd.slice(1),
            stdout: "piped",
            stderr: "piped",
            ...quartoSpawnEnvOptions(),
          }, stdIn);
          assert(process.success, process.stderr);
          if (process.stdout) {
            result = JSON.parse(process.stdout) as CreateResult;
          }
          assert(process.success, process.stderr);
        });

        // In dev environments resource files are already writable (0o644), so
        // this passes even without ensureUserWritable; it guards against
        // regressions. The unit test covers the read-only-to-writable
        // transition directly. This smoke test checks the permissions of the
        // created project.
        await t.step({
          name: `> check writable ${type} ${template}`,
          ignore: Deno.build.os === "windows",
          fn: () => {
            for (const entry of walkSync(artifactPath)) {
              if (entry.isFile) {
                const stat = Deno.statSync(entry.path);
                assert(
                  stat.mode !== null && (stat.mode! & 0o200) !== 0,
                  `File ${entry.path} is not user-writable (mode: ${
                    stat.mode?.toString(8)
                  })`,
                );
              }
            }
          },
        });

        // Render the artifact
        await t.step(`> render ${type} ${template}`, async () => {
          const path = result!.path;
          const openfiles = result!.openfiles;
          assert(
            openfiles.length > 0,
            `Artifact ${type} ${template} failed to produce any files to open.`,
          );

          // Build engine extensions before rendering
          if (template === "engine") {
            const buildCmd = [quartoDevCmd(), "call", "build-ts-extension"];
            const buildProcess = await execProcess({
              cmd: buildCmd[0],
              args: buildCmd.slice(1),
              cwd: path,
              stdout: "piped",
              stderr: "piped",
              ...quartoSpawnEnvOptions(),
            });
            assert(buildProcess.success, buildProcess.stderr);
          }

          for (const file of openfiles) {
            if (file.endsWith(".qmd")) {
              // provide a step name and function
              const cmd = [quartoDevCmd(), "render", file];
              const process = await execProcess({
                cmd: cmd[0],
                args: cmd.slice(1),
                cwd: path,
                stdout: "piped",
                stderr: "piped",
                ...quartoSpawnEnvOptions(),
              });
              assert(process.success, process.stderr);
            }
          }
        });

        // Cleanup the artifact dir
        Deno.removeSync(artifactPath, { recursive: true });
      },
    });
  }
}
