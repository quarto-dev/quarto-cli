/*
 * http-control-handler.test.ts
 *
 * The preview control handler answers only what its onRequest callback
 * handles; every other request gets a 404.
 *
 * Copyright (C) 2026 Posit Software, PBC
 */

import { unitTest } from "../../test.ts";
import { assertEquals } from "../../asserts.ts";
import { httpControlRequestHandler } from "../../../src/core/http.ts";

const handler = httpControlRequestHandler((req: Request) => {
  const url = new URL(req.url);
  return Promise.resolve(
    url.pathname === "/control" ? new Response("handled") : undefined,
  );
});

const get = async (path: string) => {
  const response = await handler(new Request("http://localhost:4200" + path));
  return { status: response.status, body: await response.text() };
};

unitTest("http control handler - handled request gets its response", async () => {
  assertEquals(await get("/control"), { status: 200, body: "handled" });
});

unitTest("http control handler - any other request is 404", async () => {
  for (const path of ["/", "/index.html", "/quarto-preview.js", "/favicon.ico"]) {
    assertEquals((await get(path)).status, 404, `${path} should be 404`);
  }
});
