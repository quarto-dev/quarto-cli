/*
 * http-redirect-location.test.ts
 *
 * A directory requested without a trailing slash is redirected to the same
 * path plus a slash. The Location must be a valid, percent-encoded URL for
 * folder names holding `%`, a space or non-ASCII characters, and following it
 * must serve the folder's index.
 *
 * Copyright (C) 2026 Posit Software, PBC
 */

import { unitTest } from "../../test.ts";
import { assert, assertEquals } from "../../asserts.ts";
import { join } from "../../../src/deno_ral/path.ts";
import { withTempDir, writeFixture } from "../../utils.ts";
import { httpFileRequestHandler } from "../../../src/core/http.ts";

const kFolders = ["50%off", "a b", "日本", "sub"];

async function withFixture(
  fn: (
    get: (
      path: string,
    ) => Promise<{ status: number; location: string | null; body: string }>,
  ) => Promise<void>,
) {
  await withTempDir(async (root) => {
    for (const folder of kFolders) {
      writeFixture(root, `base/${folder}/index.html`, `INDEX:${folder}`);
    }
    const handler = httpFileRequestHandler({
      baseDir: join(root, "base"),
      defaultFile: "index.html",
    });
    const get = async (path: string) => {
      const response = await handler(new Request("http://localhost:4200" + path));
      return {
        status: response.status,
        location: response.headers.get("location"),
        body: await response.text(),
      };
    };
    await fn(get);
  });
}

const kEncodedCases: [string, string, string][] = [
  ["50%off", "/50%25off", "/50%25off/"],
  ["a b", "/a%20b", "/a%20b/"],
  ["日本", "/%E6%97%A5%E6%9C%AC", "/%E6%97%A5%E6%9C%AC/"],
];

for (const [folder, requestPath, expectedLocation] of kEncodedCases) {
  unitTest(
    `http redirect - ${folder} is percent-encoded and the Location is served`,
    async () => {
      await withFixture(async (get) => {
        const redirect = await get(requestPath);
        assertEquals(redirect.status, 301);
        assertEquals(redirect.location, expectedLocation);
        const followed = await get(redirect.location!);
        assertEquals(followed.status, 200);
        assert(
          followed.body.includes(`INDEX:${folder}`),
          `expected the index of ${folder}, got: ${followed.body}`,
        );
      });
    },
  );
}

unitTest("http redirect - a plain folder name keeps its Location", async () => {
  await withFixture(async (get) => {
    const redirect = await get("/sub");
    assertEquals(redirect.status, 301);
    assertEquals(redirect.location, "/sub/");
    assertEquals((await get("/sub/")).status, 200);
  });
});
