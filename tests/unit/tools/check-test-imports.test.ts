/*
 * check-test-imports.test.ts
 *
 * Tests run with --no-lock, so every remote module they reach must be in the
 * module graph that deno.lock pins (the six lockfile entrypoints).
 *
 * Copyright (C) 2026 Posit Software, PBC
 */

import { unitTest } from "../../test.ts";
import { assertEquals } from "../../asserts.ts";
import { dirname, fromFileUrl, join } from "../../../src/deno_ral/path.ts";
import {
  testEntrypoints,
  unlockedImports,
} from "../../../tools/check-test-imports.ts";
import type { DenoInfoJSON } from "../../../package/src/common/import-report/deno-info.ts";

const repoRoot = join(dirname(fromFileUrl(import.meta.url)), "..", "..", "..");
const rootUrl = "file:///repo";
const mod = (specifier: string, deps: string[] = []) => ({
  specifier,
  local: specifier.replace("file://", ""),
  emit: "",
  map: null,
  mediaType: "TypeScript",
  size: 0,
  dependencies: deps.map((d) => ({
    specifier: d,
    code: { specifier: d, span: { start: 0, end: 0 } },
  })),
});
const graph = (
  roots: string[],
  modules: unknown[],
  redirects: Record<string, string> = {},
): DenoInfoJSON => ({ roots, modules, redirects } as unknown as DenoInfoJSON);

// deno-lint-ignore require-await
unitTest(
  "check-test-imports - reports remote modules outside the locked graph with their importers",
  async () => {
    const locked = graph(["file:///repo/src/quarto.ts"], [
      mod("file:///repo/src/quarto.ts", ["npm:/zod@3.24.4"]),
      mod("npm:/zod@3.24.4"),
    ]);
    const tests = graph(["file:///tmp/tests-graph.ts"], [
      mod("file:///tmp/tests-graph.ts", [
        "file:///repo/tests/unit/a.test.ts",
        "file:///repo/tests/smoke/b.test.ts",
      ]),
      mod("file:///repo/tests/unit/a.test.ts", [
        "npm:/zod@3.24.4",
        "https://deno.land/std@0.217.0/assert/assert_object_match.ts",
      ]),
      mod("file:///repo/tests/smoke/b.test.ts", [
        "https://deno.land/std@0.217.0/assert/assert_object_match.ts",
      ]),
      mod("npm:/zod@3.24.4"),
      mod("https://deno.land/std@0.217.0/assert/assert_object_match.ts", [
        "https://deno.land/std@0.217.0/assert/assertion_error.ts",
      ]),
      mod("https://deno.land/std@0.217.0/assert/assertion_error.ts"),
    ]);
    assertEquals(unlockedImports(tests, locked, rootUrl), [
      {
        specifier:
          "https://deno.land/std@0.217.0/assert/assert_object_match.ts",
        importers: ["tests/smoke/b.test.ts", "tests/unit/a.test.ts"],
      },
      {
        specifier: "https://deno.land/std@0.217.0/assert/assertion_error.ts",
        importers: [
          "https://deno.land/std@0.217.0/assert/assert_object_match.ts",
        ],
      },
    ]);
  },
);

// deno-lint-ignore require-await
unitTest(
  "check-test-imports - follows redirects and ignores local and node: modules",
  async () => {
    const locked = graph(["file:///repo/src/quarto.ts"], [
      mod("file:///repo/src/quarto.ts", [
        "https://deno.land/std@0.217.0/path/mod.ts",
      ]),
      mod("https://deno.land/std@0.217.0/path/mod.ts"),
    ], {
      "https://deno.land/std@0.93.0/path/mod.ts":
        "https://deno.land/std@0.217.0/path/mod.ts",
    });
    const tests = graph(["file:///tmp/tests-graph.ts"], [
      mod("file:///tmp/tests-graph.ts", ["file:///repo/tests/unit/a.test.ts"]),
      mod("file:///repo/tests/unit/a.test.ts", [
        "https://deno.land/std@0.93.0/path/mod.ts",
        "node:fs",
        "file:///repo/tests/util.ts",
      ]),
      mod("https://deno.land/std@0.217.0/path/mod.ts"),
      mod("node:fs"),
      mod("file:///repo/tests/util.ts"),
    ], {
      "https://deno.land/std@0.93.0/path/mod.ts":
        "https://deno.land/std@0.217.0/path/mod.ts",
    });
    assertEquals(unlockedImports(tests, locked, rootUrl), []);
  },
);

// deno-lint-ignore require-await
unitTest(
  "check-test-imports - checks the declaration target of a dependency as well as its code target",
  async () => {
    const js = "https://esm.sh/pkg@1.0.0/index.js";
    const dts = "https://esm.sh/pkg@1.0.0/index.d.ts";
    const locked = graph(["file:///repo/src/quarto.ts"], [
      mod("file:///repo/src/quarto.ts", [js]),
      mod(js),
    ]);
    const tests = graph(["file:///tmp/tests-graph.ts"], [
      mod("file:///tmp/tests-graph.ts", ["file:///repo/tests/unit/a.test.ts"]),
      {
        ...mod("file:///repo/tests/unit/a.test.ts"),
        dependencies: [{
          specifier: js,
          code: { specifier: js, span: { start: 0, end: 0 } },
          type: { specifier: dts, span: { start: 0, end: 0 } },
        }],
      },
      mod(js),
      mod(dts),
    ]);
    assertEquals(unlockedImports(tests, locked, rootUrl), [
      { specifier: dts, importers: ["tests/unit/a.test.ts"] },
    ]);
  },
);

// deno-lint-ignore require-await
unitTest(
  "check-test-imports - testEntrypoints skips the trees the test runner does not run",
  async () => {
    const files = testEntrypoints(repoRoot);
    assertEquals(files.some((f) => f.startsWith("tests/docs/")), false);
    assertEquals(
      files.some((f) => f.startsWith("tests/integration/playwright/")),
      false,
    );
    assertEquals(files.includes("tests/run-parallel-tests.ts"), false);
    assertEquals(files.includes("tests/test-deps.ts"), true);
    assertEquals(
      files.includes("tests/smoke/inspect/inspect-extensions.test.ts"),
      true,
    );
  },
);
