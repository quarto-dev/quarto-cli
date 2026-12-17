/*
 * npm-deps-interop.test.ts
 *
 * Pins the module shapes Quarto relies on for the third-party packages that
 * src/import_map.json resolves to npm (formerly cdn.skypack.dev). Each test
 * imports exactly the way the consuming source file does, so a change in the
 * import map that alters ESM/CJS interop fails here before it fails in a
 * render.
 *
 * Copyright (C) 2026 Posit Software, PBC
 */

import { unitTest } from "../test.ts";
import { assert, assertEquals } from "../asserts.ts";

// src/core/yaml.ts, src/core/bibliography.ts
import {
  dump,
  FAILSAFE_SCHEMA,
  load,
  loadAll,
  Schema,
  Type,
  types,
} from "yaml";
// src/core/date.ts
import dayjs from "dayjs/dayjs.min.js";
import momentGuess from "moment-guess";
// src/core/ansi-colors.ts
import { AnsiUp } from "ansi_up";
// src/execute/ojs/extract-resources.ts, src/command/dev-call/build-artifacts/cmd.ts
import { parse as parseES6, Parser } from "acorn/acorn";
// src/execute/ojs/ojs-tools.ts
import { make, simple } from "acorn/walk";
// tests/unit/binary-search.test.ts
import bounds from "binary-search-bounds";
// src/core/hash.ts
import blueimpMd5 from "blueimpMd5";
// src/execute/ojs/compile.ts
import { parseModule } from "observablehq/parser";
// tests/verify.ts
import { parseXmlDocument } from "slimdom";
import xpath from "fontoxpath";
// src/core/sass/add-css-vars.ts
import { parse as parseScss } from "scss-parser";

// deno-lint-ignore require-await
unitTest("npm interop - js-yaml named exports", async () => {
  assertEquals(load("a: 1"), { a: 1 });
  assertEquals(dump({ a: 1 }), "a: 1\n");
  assert(typeof Schema === "function" && typeof Type === "function");
  assert(typeof FAILSAFE_SCHEMA === "object" && typeof types === "object");
  assert(typeof types.int === "object", "types.int is a js-yaml Type");
  // the iterator-less form of src/core/bibliography.ts returns every document
  assertEquals(
    loadAll("a: 1\n---\nb: 2", null, { schema: FAILSAFE_SCHEMA }),
    [{ a: "1" }, { b: "2" }],
  );
});

// deno-lint-ignore require-await
unitTest("npm interop - dayjs default export is callable", async () => {
  assertEquals(dayjs("2020-01-02").format("YYYY-MM-DD"), "2020-01-02");
  assert(typeof dayjs.extend === "function");
});

// deno-lint-ignore require-await
unitTest(
  "npm interop - moment-guess default export guesses a format",
  async () => {
    assertEquals(momentGuess("2020-01-02"), "YYYY-MM-DD");
  },
);

// deno-lint-ignore require-await
unitTest("npm interop - ansi_up named class export", async () => {
  const a = new AnsiUp();
  a.use_classes = true;
  // bold is emitted as an inline style even with use_classes; ansi-colors.ts strips it afterwards
  assertEquals(
    a.ansi_to_html("\x1b[1mx\x1b[0m"),
    '<span style="font-weight:bold">x</span>',
  );
});

// deno-lint-ignore require-await
unitTest("npm interop - acorn named exports", async () => {
  const ast = parseES6("const a = 1;", {
    ecmaVersion: 2020,
    sourceType: "module",
  });
  assertEquals(ast.type, "Program");
  assert(typeof Parser.extend === "function");
});

// deno-lint-ignore require-await
unitTest("npm interop - acorn-walk named exports", async () => {
  const ast = parseES6("const a = 1;", {
    ecmaVersion: 2020,
    sourceType: "module",
  });
  let visited = 0;
  simple(ast, { VariableDeclaration: () => visited++ });
  assertEquals(visited, 1);
  assert(typeof make === "function");
});

// deno-lint-ignore require-await
unitTest("npm interop - binary-search-bounds default export", async () => {
  assertEquals(bounds.le([1, 3, 5], 4), 1);
  assertEquals(bounds.ge([1, 3, 5], 4), 2);
});

// deno-lint-ignore require-await
unitTest("npm interop - blueimp-md5 default export", async () => {
  assertEquals(blueimpMd5("a"), "0cc175b9c0f1b6a831c399e269772661");
});

// deno-lint-ignore require-await
unitTest("npm interop - @observablehq/parser named parseModule", async () => {
  const mod = parseModule("x = 1\ny = x + 1");
  assertEquals(mod.cells.length, 2);
  assertEquals(mod.cells[0].id.name, "x");
});

// deno-lint-ignore require-await
unitTest("npm interop - slimdom named parseXmlDocument", async () => {
  const doc = parseXmlDocument("<a><b/></a>");
  assertEquals(doc.documentElement?.nodeName, "a");
});

// deno-lint-ignore require-await
unitTest("npm interop - fontoxpath default export namespace", async () => {
  const doc = parseXmlDocument("<a><b>t</b></a>");
  assertEquals(xpath.evaluateXPathToString("/a/b/text()", doc), "t");
  assertEquals(xpath.evaluateXPathToNodes("//b", doc).length, 1);
});

// deno-lint-ignore require-await
unitTest("npm interop - scss-parser named parse", async () => {
  const ast = parseScss("$a: 1;");
  assertEquals(ast.type, "stylesheet");
});
