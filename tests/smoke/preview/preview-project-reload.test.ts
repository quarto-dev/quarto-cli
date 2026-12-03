/*
 * preview-project-reload.test.ts
 *
 * Copyright (C) 2026 Posit Software, PBC
 *
 * End-to-end coverage for `quarto preview` of a website project, which runs
 * through src/project/serve/serve.ts rather than preview.ts: the project
 * renders, the server starts, a WebSocket client connects, editing one page
 * re-renders and sends reload, the preview lockfile exists while serving,
 * and stopping the group (POSIX) or tree (Windows) ends the server and
 * frees the port. Runs on every OS.
 */

import { assert } from "../../asserts.ts";
import { unitTest } from "../../test.ts";
import { withTempDir, writeFixture } from "../../utils.ts";
import { waitFor } from "../../process-helpers.ts";
import {
  closeWebSocket,
  connectWebSocket,
  kHost,
  startPreview,
  stopPreview,
} from "./preview-helpers.ts";
import { join } from "../../../src/deno_ral/path.ts";
import { existsSync, writeTextFileSync } from "../../../src/deno_ral/fs.ts";

const kConfig = `project:
  type: website
website:
  title: Preview project
  navbar:
    left:
      - index.qmd
      - about.qmd
`;
const kAbout = "---\ntitle: About\n---\n\nFirst version.\n";

unitTest(
  "preview - a website project re-renders an edited page and sends reload; the lockfile exists while serving",
  () =>
    withTempDir(async (dir) => {
      const project = join(dir, "site");
      writeFixture(project, "_quarto.yml", kConfig);
      writeFixture(project, "index.qmd", "---\ntitle: Home\n---\n\nHome.\n");
      writeFixture(project, "about.qmd", kAbout);
      const about = join(project, "about.qmd");
      const lockfile = join(project, ".quarto", "preview", "lock");

      const run = await startPreview(project, []);
      const messages: string[] = [];
      const shown = () =>
        `messages: ${
          JSON.stringify(messages.map((m) => m.slice(0, 60)))
        }\n${run.log()}`;
      let ws: WebSocket | undefined;
      try {
        assert(
          existsSync(lockfile),
          `no preview lockfile at ${lockfile}\n${run.log()}`,
        );
        ws = await connectWebSocket(`ws://${kHost}:${run.port}/`, 10000);
        ws.onmessage = (ev) => messages.push(String(ev.data));

        await new Promise((resolve) => setTimeout(resolve, 1100));
        writeTextFileSync(about, kAbout + "\nSecond version.\n");

        await waitFor(
          () => messages.some((m) => m.startsWith("reload")),
          60000,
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
        // The page is served from the output directory after the re-render.
        const page = await fetch(`http://${kHost}:${run.port}/about.html`, {
          signal: AbortSignal.timeout(10000),
        });
        const html = await page.text();
        assert(
          page.ok && html.includes("Second version."),
          `about.html not re-rendered\n${shown()}`,
        );
      } finally {
        if (ws) await closeWebSocket(ws);
        await stopPreview(run);
      }
    }, "quarto-preview-project"),
  // Above the sum of the waits: 90 s start, 10 s connect, 60 s reload,
  // 10 s fetch, 5 s close, 10 s port release.
  { timeout: 240000 },
);
