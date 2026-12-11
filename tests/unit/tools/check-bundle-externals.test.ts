/*
 * check-bundle-externals.test.ts
 *
 * The release bundle runs with --cached-only from the user's DENO_DIR, so it
 * must not import any npm:, jsr: or http(s): module at runtime.
 *
 * Copyright (C) 2026 Posit Software, PBC
 */

import { unitTest } from "../../test.ts";
import { assertEquals } from "../../asserts.ts";
import { findExternalSpecifiers } from "../../../tools/check-bundle-externals.ts";

// deno-lint-ignore require-await
unitTest(
  "check-bundle-externals - finds static, re-export, side-effect and dynamic imports",
  async () => {
    const code = [
      `import x from "npm:foo@1.0.0";`,
      `export * from 'jsr:@luca/esbuild-deno-loader@0.11.1';`,
      `import "https://deno.land/x/a/mod.ts";`,
      `const m = await import("jsr:@b-fuze/deno-dom@0.1.56/native");`,
      `const n = await import ( 'http://example.com/m.js' );`,
    ].join("\n");
    assertEquals(findExternalSpecifiers(code), [
      { specifier: "npm:foo@1.0.0", line: 1 },
      { specifier: "jsr:@luca/esbuild-deno-loader@0.11.1", line: 2 },
      { specifier: "https://deno.land/x/a/mod.ts", line: 3 },
      { specifier: "jsr:@b-fuze/deno-dom@0.1.56/native", line: 4 },
      { specifier: "http://example.com/m.js", line: 5 },
    ]);
  },
);

// deno-lint-ignore require-await
unitTest(
  "check-bundle-externals - ignores node:, relative, file: and plain strings",
  async () => {
    const code = [
      `import fs from "node:fs";`,
      `import { a } from "./a.js";`,
      `import b from "file:///tmp/b.js";`,
      `const url = "https://quarto.org/docs/";`,
      `fetch("https://cdn.jsdelivr.net/npm/x");`,
    ].join("\n");
    assertEquals(findExternalSpecifiers(code), []);
  },
);

// deno-lint-ignore require-await
unitTest("check-bundle-externals - several on one line", async () => {
  assertEquals(
    findExternalSpecifiers(`import a from "npm:a@1";import b from "npm:b@2";`),
    [{ specifier: "npm:a@1", line: 1 }, { specifier: "npm:b@2", line: 1 }],
  );
});
