/*
 * http-file-handler.test.ts
 *
 * The preview file handler must only serve files inside its base dir. A request
 * path that escapes it, or that is invalid after decoding, gets 404 with no
 * file access; paths that stay inside (dot segments, encoded characters,
 * query strings) keep working.
 *
 * Copyright (C) 2026 Posit Software, PBC
 */

import { unitTest } from "../../test.ts";
import { assert, assertEquals } from "../../asserts.ts";
import { join } from "../../../src/deno_ral/path.ts";
import { isWindows } from "../../../src/deno_ral/platform.ts";
import { withTempDir, writeFixture } from "../../utils.ts";
import { httpFileRequestHandler } from "../../../src/core/http.ts";

const kCanary = "CANARY";
const kIndex = "INDEX";
const kPage = "PAGE";

async function withFixture(
  fn: (
    get: (path: string) => Promise<{ status: number; body: string }>,
    baseDir: string,
  ) => Promise<void>,
) {
  await withTempDir(async (root) => {
    writeFixture(root, "canary.txt", kCanary);
    writeFixture(root, "base/index.html", kIndex);
    writeFixture(root, "base/sub/page.html", kPage);
    writeFixture(root, "base/a b%.txt", "PERCENT");
    writeFixture(root, "base/café.html", "CAFE");
    writeFixture(root, "base-other/x.txt", "SIBLING");
    const baseDir = join(root, "base");
    const handler = httpFileRequestHandler({
      baseDir,
      defaultFile: "index.html",
    });
    const get = async (path: string) => {
      const response = await handler(new Request("http://localhost:4200" + path));
      return { status: response.status, body: await response.text() };
    };
    await fn(get, baseDir);
  });
}

unitTest("http file handler - escaping paths are 404 and never leak", async () => {
  await withFixture(async (get) => {
    const escaping = [
      "/..%255ccanary.txt",
      "/%252e%252e%255ccanary.txt",
      "/x/..%255c..%255ccanary.txt",
      "/..%255cbase-other/x.txt",
      "/..%2fcanary.txt",
      "/%2e%2e/canary.txt",
    ];
    for (const path of escaping) {
      const { status, body } = await get(path);
      assertEquals(status, 404, `${path} should be 404`);
      assert(!body.includes(kCanary), `${path} leaked the canary`);
      assert(!body.includes("SIBLING"), `${path} leaked the sibling dir`);
    }
  });
});

unitTest("http file handler - 404 responses are not cacheable", async () => {
  await withTempDir(async (root) => {
    writeFixture(root, "base/index.html", kIndex);
    const handler = httpFileRequestHandler({
      baseDir: join(root, "base"),
      defaultFile: "index.html",
    });
    const response = await handler(
      new Request("http://localhost:4200/missing.html"),
    );
    assertEquals(response.status, 404);
    assertEquals(
      response.headers.get("Cache-Control"),
      "no-store, max-age=0",
    );
    await response.body?.cancel();
  });
});

unitTest("http file handler - backslash and NUL after decoding are 404", async () => {
  await withFixture(async (get) => {
    // sub/page.html exists: on Windows a backslash would reach it
    assertEquals((await get("/sub%5Cpage.html")).status, 404);
    assertEquals((await get("/a%00b.html")).status, 404);
  });
});

unitTest("http file handler - dot segments inside the base dir are served", async () => {
  await withFixture(async (get) => {
    assertEquals(await get("/sub/../index.html"), {
      status: 200,
      body: kIndex,
    });
  });
});

unitTest("http file handler - base dir serves the default file", async () => {
  await withFixture(async (get) => {
    assertEquals(await get("/"), { status: 200, body: kIndex });
  });
});

unitTest("http file handler - directory without default file keeps its 404", async () => {
  await withFixture(async (get) => {
    assertEquals((await get("/sub/")).status, 404);
  });
});

unitTest("http file handler - path is decoded once", async () => {
  await withFixture(async (get) => {
    assertEquals(await get("/a%20b%25.txt"), { status: 200, body: "PERCENT" });
    assertEquals(await get("/caf%C3%A9.html"), { status: 200, body: "CAFE" });
  });
});

unitTest("http file handler - query string is not part of the path", async () => {
  await withFixture(async (get) => {
    assertEquals(await get("/sub/page.html?host=%2F..%2Fcanary.txt"), {
      status: 200,
      body: kPage,
    });
  });
});

unitTest(
  "http file handler - base dir case differing from disk still serves (Windows)",
  async () => {
    if (!isWindows) {
      return;
    }
    await withTempDir(async (root) => {
      writeFixture(root, "base/sub/page.html", kPage);
      const handler = httpFileRequestHandler({
        baseDir: join(root, "BASE"),
        defaultFile: "index.html",
      });
      const response = await handler(
        new Request("http://localhost:4200/sub/page.html"),
      );
      assertEquals(response.status, 200);
      assertEquals(await response.text(), kPage);
    });
  },
);
