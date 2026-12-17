/*
 * harness-leaks-clean-fixture.ts
 *
 * Fixture for harness-leaks.test.ts: every test here must pass. The name does
 * not match *.test.ts, so normal test discovery skips it.
 *
 * Copyright (C) 2026 Posit Software, PBC
 */
import { unitTest } from "../test.ts";

// deno-lint-ignore require-await
unitTest("fixture clean, sanitizers requested", async () => {}, {
  sanitize: { resources: true, ops: true, exit: true },
});

// deno-lint-ignore require-await
unitTest("fixture clean, no sanitize option", async () => {});

// Last in the file, so the interval cannot be attributed to another test.
// Either sanitizer catches this timer leak, so the fixture opts out of both.
// deno-lint-ignore require-await
unitTest("fixture leaks a timer, opted out", async () => {
  setInterval(() => {}, 1000);
}, { sanitize: { resources: false, ops: false } });
