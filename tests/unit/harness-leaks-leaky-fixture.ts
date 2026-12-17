/*
 * harness-leaks-leaky-fixture.ts
 *
 * Fixture for harness-leaks.test.ts: the test here must fail. The name does
 * not match *.test.ts, so normal test discovery skips it.
 *
 * Copyright (C) 2026 Posit Software, PBC
 */
import { unitTest } from "../test.ts";

// deno-lint-ignore require-await
unitTest("fixture leaks a timer", async () => {
  setInterval(() => {}, 1000);
});
