/*
 * preview-reload.test.ts
 *
 * Copyright (C) 2026 Posit Software, PBC
 *
 * End-to-end coverage for `quarto preview` of a single document: the server
 * starts on the requested port, a WebSocket client connects, editing the
 * source triggers render:start / render:stop:true / reload, and stopping
 * the process group (POSIX: SIGTERM) or tree (Windows: taskkill /T) ends the
 * server and frees the port. Covers the port helpers, the HTTP and WebSocket
 * dev server and the polling watcher. Runs on every OS.
 */

import { assert } from "../../asserts.ts";
import { unitTest } from "../../test.ts";
import { withTempDir } from "../../utils.ts";
import { waitFor } from "../../process-helpers.ts";
import {
  closeWebSocket,
  connectWebSocket,
  kHost,
  startPreview,
  stopPreview,
} from "./preview-helpers.ts";
import { join } from "../../../src/deno_ral/path.ts";
import { writeTextFileSync } from "../../../src/deno_ral/fs.ts";

const kDoc = "---\ntitle: Preview reload\n---\n\nFirst version.\n";

unitTest(
  "preview - editing the document re-renders and sends reload over the WebSocket",
  () =>
    withTempDir(async (dir) => {
      const doc = join(dir, "doc.qmd");
      writeTextFileSync(doc, kDoc);
      const run = await startPreview(dir, ["doc.qmd"]);
      const messages: string[] = [];
      const shown = () =>
        `messages: ${
          JSON.stringify(messages.map((m) => m.slice(0, 60)))
        }\n${run.log()}`;
      let ws: WebSocket | undefined;
      try {
        ws = await connectWebSocket(`ws://${kHost}:${run.port}/`, 10000);
        ws.onmessage = (ev) => messages.push(String(ev.data));

        // The polling watcher compares mtimes; step past 1 s granularity.
        await new Promise((resolve) => setTimeout(resolve, 1100));
        writeTextFileSync(doc, kDoc + "\nSecond version.\n");

        await waitFor(
          () => messages.some((m) => m.startsWith("reload")),
          30000,
          shown,
        );
        const start = messages.findIndex((m) => m.startsWith("render:start:"));
        const stop = messages.indexOf("render:stop:true");
        const reload = messages.findIndex((m) => m.startsWith("reload"));
        assert(start >= 0, `no render:start before reload\n${shown()}`);
        assert(
          stop > start,
          `no render:stop:true after render:start\n${shown()}`,
        );
        assert(
          reload > stop,
          `reload arrived before the render finished\n${shown()}`,
        );
      } finally {
        if (ws) await closeWebSocket(ws);
        await stopPreview(run);
      }
    }, "quarto-preview-reload"),
  // Above the sum of the waits: 90 s start, 10 s connect, 30 s reload,
  // 5 s close, 10 s port release.
  { timeout: 180000 },
);
