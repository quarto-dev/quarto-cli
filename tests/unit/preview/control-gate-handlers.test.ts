/*
 * control-gate-handlers.test.ts
 *
 * Every preview listener refuses a terminate request that comes from a
 * browser (Origin or Sec-Fetch-Site) or names a non-loopback host, before it
 * acts on it: the single file preview, the project control channel and the
 * Shiny control service. The handler arguments that the gate must not reach
 * are left undefined.
 *
 * Copyright (C) 2026 Posit Software, PBC
 */

import { unitTest } from "../../test.ts";
import { assertEquals } from "../../asserts.ts";
import { htmlFileRequestHandlerOptions } from "../../../src/command/preview/preview.ts";
import { previewControlServiceHandler } from "../../../src/command/preview/preview-shiny.ts";
import { previewControlChannelRequestHandler } from "../../../src/project/serve/serve.ts";
import { httpDevServer } from "../../../src/core/http-devserver.ts";
import { createMockFormat } from "../format-utils.ts";

// the terminate path RStudio and the VS Code extension request
const kTerminate = "4231F431-58D3-4320-9713-994558E4CC45";

const refused: { url: string; headers: Record<string, string> }[] = [
  { url: `http://localhost:4200/${kTerminate}`, headers: { Origin: "http://localhost:4300" } },
  { url: `http://127.0.0.1:4200/${kTerminate}`, headers: { "Sec-Fetch-Site": "same-site" } },
  { url: `http://example.com:4200/${kTerminate}`, headers: {} },
];

async function assertRefused(
  name: string,
  handler: (req: Request) => Promise<Response | undefined>,
) {
  for (const { url, headers } of refused) {
    const response = await handler(new Request(url, { headers }));
    assertEquals(response?.status, 403, `${name}: ${url} ${JSON.stringify(headers)}`);
  }
}

unitTest("control gate - single file preview refuses browser terminate", async () => {
  const options = htmlFileRequestHandlerOptions(
    "",
    "index.html",
    "doc.qmd",
    {},
    createMockFormat(),
    httpDevServer(0, () => false, () => {}),
    undefined as never,
    undefined as never,
  );
  await assertRefused("single file", options.onRequest!);
});

unitTest("control gate - project control channel refuses browser terminate", async () => {
  const handler = previewControlChannelRequestHandler(
    undefined as never,
    undefined as never,
    undefined as never,
    [],
    [],
    {},
    [],
    true,
    false,
  );
  await assertRefused("project control channel", handler);
});

unitTest("control gate - Shiny control service refuses browser terminate", async () => {
  const handler = previewControlServiceHandler(
    undefined as never,
    undefined as never,
  );
  await assertRefused("shiny control service", handler);
});
