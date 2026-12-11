/*
 * launcher-macos-version.test.ts
 *
 * The bash launcher package/scripts/common/quarto must refuse to start Quarto
 * on macOS older than 12 and warn on macOS 12 and 13, which lack the macOS 14
 * minimum of the bundled Dart Sass runtime (#15486, #14890), and say why.
 * Fake `uname`, `sw_vers` and Deno executables stand in for macOS, so this
 * runs on Linux too.
 *
 * Copyright (C) 2026 Posit Software, PBC
 */

import { unitTest } from "../test.ts";
import { assert, assertEquals, assertStringIncludes } from "../asserts.ts";
import { isWindows } from "../../src/deno_ral/platform.ts";
import { dirname, fromFileUrl, join } from "../../src/deno_ral/path.ts";
import {
  copySync,
  ensureDirSync,
  safeChmodSync,
} from "../../src/deno_ral/fs.ts";
import { execProcess } from "../../src/core/process.ts";
import { getenv } from "../../src/core/env.ts";
import { withTempDir } from "../utils.ts";

// Write contents at the slash-separated path rel under root, creating any
// missing parent directories.
function writeFixture(root: string, rel: string, contents: string) {
  const parts = rel.split("/");
  ensureDirSync(join(root, ...parts.slice(0, -1)));
  Deno.writeTextFileSync(join(root, ...parts), contents);
}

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
    safeChmodSync(join(root, "fakebin", name), 0o755);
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
  "launcher - refuses to run Quarto on macOS older than 12",
  async () => {
    await withTempDir(async (root) => {
      createFakeInstall(root, "11.7.11");
      const { result, details } = await runLauncher(root, ["check"]);
      assert(!result.success, `launcher should fail on macOS 11 ${details}`);
      assert(
        !(result.stdout ?? "").includes(denoRan),
        `launcher should not start Deno on macOS 11 ${details}`,
      );
      assertStringIncludes(result.stderr ?? "", "macOS 12");
      assertStringIncludes(result.stderr ?? "", "11.7.11");
    });
  },
  { ignore: isWindows },
);

unitTest(
  "launcher - warns but runs Quarto on macOS 12 and 13",
  async () => {
    await withTempDir(async (root) => {
      createFakeInstall(root, "13.6.1");
      const { result, details } = await runLauncher(root, ["check"]);
      assert(result.success, details);
      assertStringIncludes(result.stdout ?? "", denoRan, details);
      assertStringIncludes(result.stderr ?? "", "macOS 14", details);
      assertStringIncludes(result.stderr ?? "", "13.6.1", details);
    });
  },
  { ignore: isWindows },
);

unitTest(
  "launcher - does not warn on macOS 13 when QUARTO_DART_SASS replaces the bundled Sass",
  async () => {
    await withTempDir(async (root) => {
      createFakeInstall(root, "13.6.1");
      writeFixture(root, "fakebin/sass", "#!/bin/sh\n");
      safeChmodSync(join(root, "fakebin", "sass"), 0o755);
      const { result, details } = await runLauncher(root, ["check"], {
        QUARTO_DART_SASS: join(root, "fakebin", "sass"),
      });
      assert(result.success, details);
      assertStringIncludes(result.stdout ?? "", denoRan, details);
      assertEquals(result.stderr ?? "", "", details);
    });
  },
  { ignore: isWindows },
);

unitTest(
  "launcher - still warns on macOS 13 when QUARTO_DART_SASS does not exist",
  async () => {
    await withTempDir(async (root) => {
      createFakeInstall(root, "13.6.1");
      const { result, details } = await runLauncher(root, ["check"], {
        QUARTO_DART_SASS: join(root, "fakebin", "missing-sass"),
      });
      assert(result.success, details);
      assertStringIncludes(result.stderr ?? "", "macOS 14", details);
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
