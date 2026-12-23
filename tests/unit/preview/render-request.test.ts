/*
 * render-request.test.ts
 *
 * A preview render request must carry the per-session render token. The legacy
 * tokenless routes (a fixed GUID path segment, and /quarto-render/) are gone.
 *
 * Copyright (C) 2026 Posit Software, PBC
 */

import { unitTest } from "../../test.ts";
import { assertEquals } from "../../asserts.ts";
import {
  isPreviewRenderRequest,
  previewRenderRequest,
} from "../../../src/command/preview/preview.ts";

unitTest("preview render request - fixed-GUID v1 route is not a render request", async () => {
  const req = new Request(
    "http://localhost:4200/90B3C9E8-0DBC-4BC0-B164-AA2D5C031B28/doc.qmd",
  );
  assertEquals(isPreviewRenderRequest(req), false);
  assertEquals(previewRenderRequest(req, true), undefined);
});
