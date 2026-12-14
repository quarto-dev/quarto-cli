/*
 * deno-notice.test.ts
 *
 * The one-time notice printed when a .ts/.js script runs on Deno
 * (src/core/run/deno-notice.ts).
 *
 * Copyright (C) 2026 Posit Software, PBC
 */

import { unitTest } from "../../test.ts";
import { assert, assertEquals, assertStringIncludes } from "../../asserts.ts";
import {
  denoRunNoticeEnabled,
  denoRunNoticeLines,
  kRunDenoMigrationUrl,
  kRunDenoNoticeEnv,
  makeDenoRunNotice,
} from "../../../src/core/run/deno-notice.ts";

// deno-lint-ignore require-await
unitTest("deno-notice - enabled unless 0 or false", async () => {
  assert(denoRunNoticeEnabled(undefined));
  assert(denoRunNoticeEnabled(""));
  assert(denoRunNoticeEnabled("1"));
  assert(denoRunNoticeEnabled("yes"));
  assert(!denoRunNoticeEnabled("0"));
  assert(!denoRunNoticeEnabled("false"));
  assert(!denoRunNoticeEnabled(" FALSE "));
});

// deno-lint-ignore require-await
unitTest(
  "deno-notice - text names the script, Node, the page and the switch",
  async () => {
    const lines = denoRunNoticeLines("pre.ts");
    assertEquals(lines.length, 3);
    assertEquals(
      lines[0],
      "Script 'pre.ts' runs on Deno. Starting with Quarto 1.13, TypeScript and JavaScript scripts run on Node by default.",
    );
    assertStringIncludes(lines[1], kRunDenoMigrationUrl);
    assertEquals(lines[2], `Set ${kRunDenoNoticeEnv}=0 to hide this notice.`);
    assertEquals(
      kRunDenoMigrationUrl,
      "https://quarto.org/docs/projects/scripts-deno-to-node.html",
    );
  },
);

// deno-lint-ignore require-await
unitTest(
  "deno-notice - logs once per instance, never when disabled",
  async () => {
    const logged: string[] = [];
    const notice = makeDenoRunNotice(() => undefined, (l) => logged.push(l));
    notice("pre.ts");
    notice("post.ts");
    assertEquals(logged.length, 3);
    assertStringIncludes(logged[0], "'pre.ts'");

    const silent: string[] = [];
    const disabled = makeDenoRunNotice(() => "0", (l) => silent.push(l));
    disabled("pre.ts");
    assertEquals(silent, []);
  },
);
