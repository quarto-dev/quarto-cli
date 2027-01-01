/*
 * preview-client-script.test.ts
 *
 * The options injected into the preview client script go through one escaped
 * JSON literal: a value cannot break out of the literal or the script element.
 *
 * Copyright (C) 2026 Posit Software, PBC
 */

import { unitTest } from "../../test.ts";
import { assert, assertEquals } from "../../asserts.ts";
import { renderEjs } from "../../../src/core/ejs.ts";
import { resourcePath } from "../../../src/core/resources.ts";
import {
  devServerClientScript,
  httpDevServer,
  previewClientOptionsJson,
} from "../../../src/core/http-devserver.ts";
import { jatsStaticResources } from "../../../src/preview/preview-text.ts";

const kScriptOpenCount = 4;

function scriptBodies(html: string): string[] {
  return [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((m) =>
    m[1]
  );
}

// Compiles (never calls) the init script and returns its argument, parsed.
function initOptions(html: string): Record<string, unknown> {
  const bodies = scriptBodies(html);
  const body = bodies[bodies.length - 1];
  new Function(body);
  const match = body.match(/QuartoPreview\.init\(([\s\S]*)\);\s*\}\)/);
  assert(match, "init call not found in the last script");
  return JSON.parse(match[1]);
}

function assertScriptElements(html: string) {
  assertEquals(html.match(/<script/g)?.length, kScriptOpenCount);
  assertEquals(html.match(/<\/script>/g)?.length, kScriptOpenCount);
  assertEquals(scriptBodies(html).length, kScriptOpenCount);
}

unitTest("preview client script - trailing backslash stays inside the literal", async () => {
  const html = devServerClientScript(
    "C:\\Users\\x\\doc.qmd",
    false,
    new URL("http://localhost:4200/?a=\\"),
  );
  assertScriptElements(html);
  const options = initOptions(html);
  assertEquals(options.search, "?a=\\");
  assertEquals(options.inputFile, "C:\\Users\\x\\doc.qmd");
  assertEquals(options.isPresentation, false);
});

unitTest("preview client script - unset options reach the client as empty strings", async () => {
  const options = initOptions(devServerClientScript());
  assertEquals(options.inputFile, "");
  assertEquals(options.origin, "");
  assertEquals(options.search, "");
});

unitTest("preview client script - token reaches the client options", async () => {
  const options = initOptions(
    devServerClientScript("doc.qmd", false, undefined, "tok-123"),
  );
  assertEquals(options.token, "tok-123");
});

unitTest("preview dev server - socket upgrade needs the token of its injected client", async () => {
  const devserver = httpDevServer(0, () => false, () => {});
  const upgrade = (query: string) =>
    new Request("http://localhost:4200/" + query, {
      headers: { upgrade: "websocket" },
    });

  for (const query of ["", "?quartoPreviewToken=", "?quartoPreviewToken=x"]) {
    const response = await devserver.request(upgrade(query));
    assertEquals(response?.status, 403, `upgrade with "${query}"`);
  }

  const token = initOptions(
    devserver.clientHtml(new Request("http://localhost:4200/")),
  ).token as string;
  assert(token.length > 0, "injected client carries a token");
  // a plain Request cannot be upgraded, so the matching token reaches
  // Deno.upgradeWebSocket and fails there instead of getting a 403
  const response = await devserver.request(
    upgrade("?quartoPreviewToken=" + encodeURIComponent(token)),
  );
  assert(response?.status !== 403, "matching token is not refused");
  assertEquals(devserver.hasClients(), false);
});

unitTest("preview dev server - token of another preview session is refused", async () => {
  const first = httpDevServer(0, () => false, () => {});
  const second = httpDevServer(0, () => false, () => {});
  const token = initOptions(
    first.clientHtml(new Request("http://localhost:4200/")),
  ).token as string;
  const response = await second.request(
    new Request(
      "http://localhost:4200/?quartoPreviewToken=" + encodeURIComponent(token),
      { headers: { upgrade: "websocket" } },
    ),
  );
  assertEquals(response?.status, 403);
});

const hostile ='";alert(1)//</script><script>alert(2)//<!--';

unitTest("preview client script - options JSON has no raw <", async () => {
  const json = previewClientOptionsJson({ origin: hostile });
  assert(!json.includes("<"));
  assertEquals(JSON.parse(json).origin, hostile);
});

unitTest("preview client script - JATS stylesheet keeps the script verbatim in CDATA", async () => {
  const client = devServerClientScript("/docs/a]]>b$'c.qmd");
  const jats = jatsStaticResources().find((r) => r.injectClient)!;
  const out = new TextDecoder().decode(
    jats.injectClient!("<body><!-- quarto-after-body --></body>", client),
  );
  assertEquals(
    out.match(/]]>/g)?.length,
    out.match(/<!\[CDATA\[/g)?.length,
    "a value closed a CDATA section early",
  );
  assert(!out.includes("<!-- quarto-after-body -->"));
  assert(out.includes("QuartoPreview.init("));
  assertEquals(out.match(/<\/body>/g)?.length, 1, "replacement pattern expanded");
});

unitTest("preview client script - hostile value cannot add script elements", async () => {
  const html = renderEjs(resourcePath("preview/quarto-preview.html"), {
    optionsJson: previewClientOptionsJson({
      origin: hostile,
      search: null,
      inputFile: null,
      isPresentation: false,
    }),
  });
  assertScriptElements(html);
  assertEquals(initOptions(html).origin, hostile);
});
