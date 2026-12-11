/*
 * launcher-macos-version.test.ts
 *
 * The bash launcher package/scripts/common/quarto must refuse to start Quarto
 * on macOS older than 14, the minimum of the bundled Dart Sass runtime
 * (#15486, #14890), and say why. Fake `uname`, `sw_vers` and Deno executables
 * stand in for macOS, so this runs on Linux too.
 *
 * Copyright (C) 2026 Posit Software, PBC
 */

import { unitTest } from "../test.ts";
import { assert, assertEquals, assertStringIncludes } from "../asserts.ts";
import { isWindows } from "../../src/deno_ral/platform.ts";
import { dirname, fromFileUrl, join } from "../../src/deno_ral/path.ts";
import { chmodSync, copySync, ensureDirSync } from "../../src/deno_ral/fs.ts";
import { execProcess } from "../../src/core/process.ts";
import { getenv } from "../../src/core/env.ts";
import { withTempDir, writeFixture } from "../utils.ts";

const repoRoot = join(dirname(fromFileUrl(import.meta.url)), "..", "..");
const launcherSource = join(repoRoot, "package", "scripts", "common", "quarto");

const denoRan = "FAKE-DENO-RAN";

// Lays out a bundled install (bin/quarto, share/version) in `root`, plus fake
// executables reporting macOS `macosVersion` on an Intel Mac.
function createFakeInstall(root: string, macosVersion: string) {
  writeFixture(root, "share/version", "1.99.0\n");
  ensureDirSync(join(root, "bin"));
  copySync(launcherSource, join(root, "bin", "quarto"));
  const fakes: Record<string, string> = {
    uname: '#!/bin/sh\nif [ "$1" = "-m" ]; then echo x86_64; else echo Darwin; fi\n',
    sw_vers: `#!/bin/sh\necho ${macosVersion}\n`,
    deno: `#!/bin/sh\necho ${denoRan}\n`,
  };
  for (const [name, contents] of Object.entries(fakes)) {
    writeFixture(root, `fakebin/${name}`, contents);
    chmodSync(join(root, "fakebin", name), 0o755);
  }
}

async function runLauncher(
  root: string,
  args: string[],
  env: Record<string, string> = {},
) {
  const result = await execProcess({
    cmd: "bash",
    args: [join(root, "bin", "quarto"), ...args],
    cwd: root,
    stdout: "piped",
    stderr: "piped",
    env: {
      PATH: `${join(root, "fakebin")}:${getenv("PATH", "")}`,
      QUARTO_DENO: join(root, "fakebin", "deno"),
      // The test runner exports its own share path; the launcher must use the fake install's.
      QUARTO_SHARE_PATH: join(root, "share"),
      // Ignore a bypass or forced version exported by the developer's shell.
      QUARTO_SKIP_MACOS_VERSION_CHECK: "",
      QUARTO_FORCE_VERSION: "",
      // Ignore a Sass override exported by the developer's shell (e.g. a Conda activation).
      QUARTO_DART_SASS: "",
      ...env,
    },
  });
  const details = `(exit ${result.code})\nstdout:\n${
    result.stdout ?? ""
  }\nstderr:\n${result.stderr ?? ""}`;
  return { result, details };
}

unitTest(
  "launcher - refuses to run Quarto on macOS older than 14",
  async () => {
    await withTempDir(async (root) => {
      createFakeInstall(root, "13.6.1");
      const { result, details } = await runLauncher(root, ["check"]);
      assert(!result.success, `launcher should fail on macOS 13 ${details}`);
      assert(
        !(result.stdout ?? "").includes(denoRan),
        `launcher should not start Deno on macOS 13 ${details}`,
      );
      assertStringIncludes(result.stderr ?? "", "macOS 14");
      assertStringIncludes(result.stderr ?? "", "13.6.1");
    });
  },
  { ignore: isWindows },
);

unitTest(
  "launcher - QUARTO_DART_SASS replaces the macOS 14 requirement with macOS 12",
  async () => {
    await withTempDir(async (root) => {
      writeFixture(root, "custom-sass/sass", "");
      const sass = join(root, "custom-sass", "sass");

      const macos13 = join(root, "macos13");
      createFakeInstall(macos13, "13.6.1");
      const onMacos13 = await runLauncher(macos13, ["check"], {
        QUARTO_DART_SASS: sass,
      });
      assert(onMacos13.result.success, onMacos13.details);
      assertStringIncludes(onMacos13.result.stdout ?? "", denoRan);

      const macos11 = join(root, "macos11");
      createFakeInstall(macos11, "11.7.11");
      const onMacos11 = await runLauncher(macos11, ["check"], {
        QUARTO_DART_SASS: sass,
      });
      assert(!onMacos11.result.success, onMacos11.details);
      assertStringIncludes(onMacos11.result.stderr ?? "", "macOS 12");
    });
  },
  { ignore: isWindows },
);

unitTest(
  "launcher - a QUARTO_DART_SASS that does not exist keeps the macOS 14 requirement",
  async () => {
    await withTempDir(async (root) => {
      createFakeInstall(root, "13.6.1");
      const { result, details } = await runLauncher(root, ["check"], {
        QUARTO_DART_SASS: join(root, "missing-sass"),
      });
      assert(!result.success, details);
      assertStringIncludes(result.stderr ?? "", "macOS 14");
    });
  },
  { ignore: isWindows },
);

unitTest(
  "launcher - runs Quarto on macOS 14",
  async () => {
    await withTempDir(async (root) => {
      createFakeInstall(root, "14.0");
      const { result, details } = await runLauncher(root, ["check"]);
      assert(result.success, details);
      assertStringIncludes(result.stdout ?? "", denoRan, details);
    });
  },
  { ignore: isWindows },
);

unitTest(
  "launcher - QUARTO_SKIP_MACOS_VERSION_CHECK runs Quarto on older macOS",
  async () => {
    await withTempDir(async (root) => {
      createFakeInstall(root, "11.7.11");
      const { result, details } = await runLauncher(root, ["check"], {
        QUARTO_SKIP_MACOS_VERSION_CHECK: "1",
      });
      assert(result.success, details);
      assertStringIncludes(result.stdout ?? "", denoRan, details);
    });
  },
  { ignore: isWindows },
);

unitTest(
  "launcher - --version still answers on older macOS",
  async () => {
    await withTempDir(async (root) => {
      createFakeInstall(root, "10.15.8");
      const { result, details } = await runLauncher(root, ["--version"]);
      assert(result.success, details);
      assertEquals((result.stdout ?? "").trim(), "1.99.0", details);
    });
  },
  { ignore: isWindows },
);
