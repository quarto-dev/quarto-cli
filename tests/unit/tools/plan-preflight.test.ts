/*
 * plan-preflight.test.ts
 *
 * Unit tests for the step-0 plan preflight (tools/plan-preflight.ts), on inline
 * markdown fixtures and an in-memory repository.
 *
 * Copyright (C) 2026 Posit Software, PBC
 */

import { unitTest } from "../../test.ts";
import { assert, assertEquals } from "../../asserts.ts";
import {
  checkCitations,
  checkDeno,
  checkPrComments,
  checkRelease,
  checkShell,
  decisionRows,
  locateQuote,
  parseCoveredKeys,
  parsePlan,
  planId,
  preflight,
  quartoVersion,
  type Repo,
  scopeOf,
  shellIssues,
} from "../../../tools/plan-preflight.ts";

// Built at runtime so this file's text is not counted by the ratchet, nor by the step-0 greps.
const DENO = ["De", "no"].join("");
const PR = ["P", "R"].join("");
const FENCE = "`".repeat(3);

function memoryRepo(files: Record<string, string>): Repo {
  return {
    read: (path) => files[path],
    isDir: (path) => Object.keys(files).some((f) => f.startsWith(path + "/")),
  };
}

function block(lang: string, ...lines: string[]): string[] {
  return [FENCE + lang, ...lines, FENCE];
}

// deno-lint-ignore require-await
unitTest(
  "plan-preflight - parsePlan finds blocks, their step and destination, and stops at the execution log",
  async () => {
    const plan = parsePlan([
      "### Task 1: layer",
      "- Create: `src/deno_ral/watch.ts`",
      "- Modify: `src/core/quarto.ts:94`",
      "- [ ] **Step 1: Implement `watch.ts`**",
      ...block("ts", "/*", " * watch.ts", " */", "export {};"),
      "- [ ] **Step 2: Consumers**",
      "Edit `src/core/quarto.ts:94`:",
      ...block("ts", "const a = 1;"),
      "## Execution log",
      ...block("bash", "git add ."),
    ].join("\n"));
    assertEquals(plan.blocks.length, 2);
    assertEquals(plan.blocks[0].dest, "src/deno_ral/watch.ts");
    assertEquals(plan.blocks[0].start, 6);
    assertEquals(plan.blocks[0].step, "Step 1: Implement `watch.ts`");
    assertEquals(plan.blocks[1].dest, "src/core/quarto.ts");
    assertEquals(plan.lines.length, 15);
  },
);

// deno-lint-ignore require-await
unitTest(
  "plan-preflight - scopeOf maps a destination to its ratchet scope",
  async () => {
    assertEquals(scopeOf("src/core/a.ts"), "src");
    assertEquals(scopeOf("src/deno_ral/fs.ts"), "layer");
    assertEquals(scopeOf("src/deno_ral/x.js"), "src-js");
    assertEquals(scopeOf("package/src/bld.ts"), "package/src");
    assertEquals(scopeOf("tests/unit/a.test.ts"), "tests");
    assertEquals(scopeOf("src/resources/scripts/a.ts"), "resources");
    assertEquals(scopeOf("src/core/lib/external/a.js"), "src-js");
    assertEquals(scopeOf("README.md"), "other");
    assertEquals(scopeOf(""), "unknown");
  },
);

// deno-lint-ignore require-await
unitTest(
  "plan-preflight - locateQuote reports same, the nearest line, or -1",
  async () => {
    const file = ["a();", "const x = cwd();", "b();", "const x  =  cwd();"];
    assertEquals(locateQuote(file, 2, 2, "const x = cwd();"), "same");
    assertEquals(locateQuote(file, 3, 3, "const x = cwd();"), 2);
    assertEquals(locateQuote(file, 1, 1, "start ... = cwd();"), 2);
    assertEquals(locateQuote(file, 1, 1, "missing()"), -1);
  },
);

// deno-lint-ignore require-await
unitTest(
  "plan-preflight - checkCitations: missing, created by the plan, beyond EOF, moved quote",
  async () => {
    const repo = memoryRepo({ "src/core/a.ts": "one();\ntwo();\nthree();\n" });
    const plan = parsePlan([
      "- Create: `src/core/new.ts`",
      "- Modify: `src/core/b.ts:3`",
      "See `src/core/a.ts:99` and `src/core/a.ts:1`: `two();` and `src/core/a.ts:3`: `three();`.",
      "A package file `src/index.js`, and `src/core/later.ts`.",
    ].join("\n"));
    const stats = { checked: 0, same: 0, moved: 0, notFound: 0 };
    const findings = checkCitations(plan, repo, stats, {
      "src/core/later.ts": "26",
    });
    assertEquals(findings.map((f) => [f.severity, f.line]), [
      ["info", 1],
      ["blocking", 2],
      ["warning", 3],
      ["warning", 3],
      ["warning", 4],
      ["warning", 4],
    ]);
    assert(findings[0].message.includes("created by plan"));
    assert(findings[2].message.includes("beyond EOF"));
    assert(findings[3].message.includes("1 -> 2"));
    assert(findings[5].message.includes("created by plan 26"));
    assertEquals(stats, { checked: 7, same: 1, moved: 1, notFound: 0 });
  },
);

// deno-lint-ignore require-await
unitTest(
  "plan-preflight - parseCoveredKeys reads every key form of the replacement table",
  async () => {
    const source = [
      "export const kRalDenoReplacements: Readonly<",
      "  Record<string, { hint: string; scopes?: readonly string[] }>",
      "> = {",
      '  "build.os": { hint: "os (or isWindows, isMac) from platform.ts", scopes: kScopes },',
      '  ...ralReplacements("fs.ts", ["readTextFileSync", "stat"]),',
      "  realPathSync: {",
      '    hint: "canonicalPathSync, " +',
      '      "or normalizePath",',
      "  },",
      '  ...ralReplacements("process.ts", ["exit"], {',
      '    Command: "spawn, exec or execSync",',
      "    // a comment: ignored",
      '    "stdout.writeSync": "writeStdoutSync",',
      "  }),",
      "  ...Object.fromEntries(",
      '    ["BrokenPipe"].map((name) => [',
      "      `errors.${name}`,",
      '      { hint: "isConnectionError", scopes: kScopes },',
      "    ]),",
      "  ),",
      "};",
    ].join("\n");
    assertEquals(parseCoveredKeys(source).sort(), [
      "Command",
      "build.os",
      "errors.BrokenPipe",
      "exit",
      "readTextFileSync",
      "realPathSync",
      "stat",
      "stdout.writeSync",
    ]);
    assertEquals(parseCoveredKeys("nothing here"), []);
  },
);

// deno-lint-ignore require-await
unitTest(
  "plan-preflight - checkDeno blocks a covered call in src, not in the layer or in tests",
  async () => {
    const call =
      `const x = ${DENO}.readTextFileSync(p) + ${DENO}.env.get("A") + ${DENO}.watchFs;`;
    const plan = parsePlan([
      "Edit `src/core/a.ts`:",
      ...block("ts", call),
      "Edit `src/deno_ral/fs.ts`:",
      ...block("ts", call),
      "Edit `tests/unit/a.test.ts`:",
      ...block("ts", call, `const d = globalThis.${DENO};`),
      "Edit `src/core/lib/errors.ts`:",
      ...block("diff", "+++ b/src/core/lib/errors.ts", `-${call}`, `+${call}`),
    ].join("\n"));
    const findings = checkDeno(plan, ["readTextFileSync", "env.get"], [
      "src/core/lib/",
    ]);
    assertEquals(
      findings.filter((f) => f.severity === "blocking").map((
        f,
      ) => [f.line, f.message]),
      [
        [
          3,
          `${DENO}.readTextFileSync is covered by src/deno_ral (src/core/a.ts)`,
        ],
        [3, `${DENO}.env.get is covered by src/deno_ral (src/core/a.ts)`],
      ],
    );
    assertEquals(
      findings.filter((f) => f.severity === "warning").map((f) => f.line),
      [12],
    );
    const counts = findings.filter((f) => f.severity === "info").map((f) =>
      f.message.slice(0, 2).trim()
    );
    assertEquals(counts, ["6", "3", "3"]); // src (two blocks, the diff's added line only), layer, tests
  },
);

// deno-lint-ignore require-await
unitTest(
  "plan-preflight - checkPrComments flags comments in code blocks, not shell blocks or code",
  async () => {
    const plan = parsePlan([
      ...block(
        "ts",
        `// ${PR} 29 reimplements it`,
        `const x = "${PR} 29";`,
        ` * TODO(${PR} 30)`,
      ),
      ...block("bash", `# ${PR} 29`),
      ...block("yaml", `# allowed to fail until ${PR} 32`),
    ].join("\n"));
    assertEquals(checkPrComments(plan).map((f) => f.line), [2, 4, 10]);
  },
);

// deno-lint-ignore require-await
unitTest("plan-preflight - shellIssues applies each rule", async () => {
  const isDir = (p: string) => p === "src/core";
  const one = (cmd: string, step = "Step 1") =>
    shellIssues(cmd, step, isDir).map((m) => m.split(":")[0]);
  assertEquals(one("mkdir -p /tmp/x"), [
    "/tmp path (use a temp dir the plan creates, not a shared one)",
  ]);
  assertEquals(one("deno check --import-map=import_map.json quarto.ts"), [
    "deno check without --allow-import",
  ]);
  assertEquals(one("deno check --allow-import quarto.ts"), []);
  assertEquals(one('git commit -m "replaces deno check here"'), []);
  assertEquals(one("deno fmt --check"), [
    "deno fmt without explicit file arguments",
  ]);
  assertEquals(one("deno fmt src/core/a.ts"), []);
  assertEquals(one("git add src/core/a.ts tools/b.ts"), []);
  assertEquals(one("git add src/core"), [
    "git add of a directory or of everything",
  ]);
  assertEquals(one("git add -A"), ["git add of a directory or of everything"]);
  assertEquals(one("git add ."), ["git add of a directory or of everything"]);
  assertEquals(one("git checkout -- src/core"), [
    "git checkout -- of a directory",
  ]);
  assertEquals(one("git checkout -- src/core/a.ts"), []);
  assertEquals(one("git push upstream b"), [
    'git push outside a "(maintainer)" step',
  ]);
  assertEquals(
    one("gh pr create --draft", "Step 6 (maintainer): Open the PR"),
    [],
  );
});

// deno-lint-ignore require-await
unitTest(
  "plan-preflight - checkShell reads fenced shell blocks and Run: lines, once per rule and block",
  async () => {
    const plan = parsePlan([
      "Prose that mentions `git push` is not a command.",
      "Run: `cd src && deno check quarto.ts`",
      ...block(
        "bash",
        "mkdir /tmp/a",
        "touch /tmp/a/b",
        "git add \\",
        "  src/core",
      ),
    ].join("\n"));
    const findings = checkShell(plan, (p) => p === "src/core");
    assertEquals(findings.map((f) => f.line), [2, 4, 6]);
    assert(findings[1].message.endsWith("(+1 more in this block)"));
  },
);

// deno-lint-ignore require-await
unitTest(
  "plan-preflight - checkRelease compares with QUARTO_VERSION",
  async () => {
    assertEquals(
      quartoVersion("export A=1\nexport QUARTO_VERSION=1.12\n"),
      "1.12",
    );
    const plan = parsePlan(
      "Add to `news/changelog-1.11.md`.\nStarting with Quarto 1.11.\nIn Quarto 1.13.\n`changelog-1.12.md`, `changelog-1.3.md`",
    );
    assertEquals(checkRelease(plan, "1.12").map((f) => [f.severity, f.line]), [
      ["warning", 1],
      ["warning", 2],
      ["info", 3],
    ]);
  },
);

// deno-lint-ignore require-await
unitTest(
  "plan-preflight - decisionRows implements the four patterns of OPEN-DECISIONS.md",
  async () => {
    const table = [
      "| Where | Decision |",
      `| ${PR} 08 Task 1 | a |`,
      `| ${PR}s 06, 08 and 09 | b |`,
      "| Any plan that type-checks | c |",
      `| ${PR}s 33–37, Phase 1 plans | d |`,
      `| ${PR} 18 | e, see ${PR} 08 |`,
      `| ${PR} 80 and ${PR} 108 | f |`,
    ].join("\n");
    assertEquals(
      decisionRows(table, "08").map((r) => [r.line, r.kind.split(":")[0]]),
      [
        [2, "names the plan"],
        [3, "names the plan"],
        [4, "any plan"],
        [5, "range or phase"],
        [6, "mentions the plan"],
      ],
    );
    assertEquals(
      planId("dev-docs/runtime-migration/14b-coverage-first.md"),
      "14b",
    );
    assertEquals(planId("README.md"), "");
  },
);

// deno-lint-ignore require-await
unitTest(
  "plan-preflight - preflight gathers every check and the open-decision rows",
  async () => {
    const repo = memoryRepo({
      "configuration": "export QUARTO_VERSION=1.12\n",
      "dev-docs/runtime-migration/OPEN-DECISIONS.md": `| ${PR} 17 | x |\n`,
      "src/core/a.ts": "a();\n",
    });
    const result = preflight(
      "17-ral-watch.md",
      "Modify `src/core/a.ts:1` and `src/core/b.ts:2`.\n",
      repo,
    );
    assertEquals(result.id, "17");
    assertEquals(result.quartoVersion, "1.12");
    assertEquals(result.findings.map((f) => f.check), [
      "citations",
      "deno",
      "decisions",
    ]);
    assertEquals(
      result.findings.filter((f) => f.severity === "blocking").length,
      1,
    );
  },
);
