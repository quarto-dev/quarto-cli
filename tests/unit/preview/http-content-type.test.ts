/*
 * http-content-type.test.ts
 *
 * Copyright (C) 2026 Posit Software, PBC
 */

import { unitTest } from "../../test.ts";
import { assertEquals } from "../../asserts.ts";
import { join } from "../../../src/deno_ral/path.ts";
import { withTempDir } from "../../utils.ts";
import {
  httpContentResponse,
  httpFileRequestHandler,
} from "../../../src/core/http.ts";

const source = new TextEncoder().encode("⍝ UTF-8 test\nx ← 2 × 3\n");

async function checkFiles(
  body: Uint8Array,
  types: Record<string, string | null>,
) {
  await withTempDir(async (baseDir) => {
    const handler = httpFileRequestHandler({ baseDir });
    for (const [file, type] of Object.entries(types)) {
      Deno.writeFileSync(join(baseDir, file), body);
      const response = await handler(new Request("http://localhost/" + file));
      assertEquals(response.status, 200, file);
      assertEquals(response.headers.get("Content-Type"), type, file);
      assertEquals(response.headers.get("Content-Length"), String(body.length));
      assertEquals(new Uint8Array(await response.arrayBuffer()), body, file);
    }
  });
}

unitTest("preview labels UTF-8 plain text and Markdown", async () => {
  await checkFiles(source, {
    "example.txt": "text/plain; charset=utf-8",
    "example.md": "text/markdown; charset=utf-8",
  });
});

unitTest("preview recognizes UTF-8 files with unknown extensions", async () => {
  await checkFiles(source, {
    "example.bpl": "text/plain; charset=utf-8",
    "example.py": "text/plain; charset=utf-8",
  });
});

unitTest("preview validates UTF-8 across the whole file", async () => {
  const text = new TextEncoder().encode("a".repeat(64 * 1024 - 1) + "←");
  await checkFiles(text, { "example.bpl": "text/plain; charset=utf-8" });
  await checkFiles(text.subarray(0, -1), { "example.bpl": null });
  await checkFiles(text.subarray(0, -2), { "example.bpl": null });
});

unitTest(
  "preview leaves empty, NUL-containing and non-UTF-8 data alone",
  async () => {
    for (
      const body of [
        new Uint8Array(),
        new Uint8Array([65, 0, 66]),
        new Uint8Array([0x63, 0x61, 0x66, 0xe9]),
      ]
    ) {
      await checkFiles(body, {
        "example.bpl": null,
        "example.txt": "text/plain",
        "example.md": "text/markdown",
      });
    }
  },
);

unitTest("preview keeps other media types and explicit encodings", async () => {
  await checkFiles(source, {
    "example.html": "text/html",
    "example.xml": "text/xml",
    "example.svg": "image/svg+xml",
    "example.css": "text/css",
    "example.png": "image/png",
  });
  const type = "text/plain; charset=iso-8859-1";
  assertEquals(
    httpContentResponse(source, type).headers.get("Content-Type"),
    type,
  );
  assertEquals(
    httpContentResponse("rendered").headers.get("Content-Type"),
    null,
  );
});
