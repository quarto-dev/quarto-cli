/*
 * harness-leaks.test.ts
 *
 * Runs each fixture in a child process. Checks that clean tests pass,
 * leaking a timer fails a test by default, and opting out of both timer
 * checks lets that test pass.
 *
 * Copyright (C) 2026 Posit Software, PBC
 */
import { unitTest } from "../test.ts";
import { assertEquals, assertStringIncludes } from "../asserts.ts";
import { dirname, fromFileUrl, join } from "../../src/deno_ral/path.ts";
import { exec, execPath } from "../../src/deno_ral/process.ts";
import { stripAnsi } from "../../src/tools/github.ts";

async function runLeakFixture(fixture: string) {
  const tests = dirname(dirname(fromFileUrl(import.meta.url)));
  const out = await exec(execPath(), {
    args: [
      "test",
      "--config",
      "test-conf.json",
      "--no-lock",
      "--allow-all",
      "--unstable-kv",
      "--unstable-ffi",
      "--no-check",
      "--trace-leaks",
      "--v8-flags=--enable-experimental-regexp-engine",
      `--importmap=${join(dirname(tests), "src", "import_map.json")}`,
      fixture,
    ],
    cwd: tests,
    // An empty GITHUB_ACTIONS keeps the fixture out of the step summary.
    env: { NO_COLOR: "1", GITHUB_ACTIONS: "" },
  });
  const decoder = new TextDecoder();
  return {
    code: out.code,
    output: stripAnsi(decoder.decode(out.stdout) + decoder.decode(out.stderr)),
  };
}

unitTest(
  "harness-leaks - clean tests pass with sanitizers on; an opted-out leak passes",
  async () => {
    const run = await runLeakFixture("unit/harness-leaks-clean-fixture.ts");
    assertEquals(run.code, 0, run.output);
  },
);

unitTest(
  "harness-leaks - a leaked timer fails a test that sets no sanitize option",
  async () => {
    const run = await runLeakFixture("unit/harness-leaks-leaky-fixture.ts");
    assertEquals(run.code, 1, run.output);
    // Exit code 1 alone would also accept a child that failed to load.
    assertStringIncludes(
      run.output,
      "An interval was started in this test, but never completed",
    );
  },
);
