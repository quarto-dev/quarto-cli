/*
 * preview-server-stop.test.ts
 *
 * Ctrl-C can end an external preview server (shiny, a project `serve:`
 * command) before Quarto's cleanup stops it. stop() must then end quietly
 * instead of reporting an error from killing a process that is gone.
 *
 * Copyright (C) 2026 Posit Software, PBC
 */

import { unitTest } from "../test.ts";
import { runExternalPreviewServer } from "../../src/preview/preview-server.ts";
import { execPath } from "../../src/deno_ral/process.ts";

unitTest(
  "runExternalPreviewServer - stop() is quiet once the server has exited",
  async () => {
    const server = runExternalPreviewServer({
      cmd: [execPath(), "eval", "console.log('READY')"],
      readyPattern: /READY/,
    });
    await server.start();
    // The server exits meanwhile, with no event-loop turn for Deno to notice,
    // as when Ctrl-C reaches it and the cleanup handlers run synchronously.
    // Windows then refuses to terminate it ("Access is denied").
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1500);
    await server.stop();
    await server.serve();
  },
);
