/*
 * check-test-imports.ts
 *
 * Tests run with --no-lock. Compare their module graph with the graph of the
 * six lockfile entrypoints and report the importers of any remote module found
 * only in the test graph. See dev-docs/add-typescript-dependency.md.
 *
 *   quarto run --dev tools/check-test-imports.ts [--root <dir>]
 *
 * Copyright (C) 2026 Posit Software, PBC
 */

import { removeSync, walkSync, writeTextFileSync } from "../src/deno_ral/fs.ts";
import { join, relative, resolve, toFileUrl } from "../src/deno_ral/path.ts";
import { args, exec, exit } from "../src/deno_ral/process.ts";
import { makeTempDirSync } from "../src/deno_ral/temp.ts";
import { architectureToolsPath } from "../src/core/resources.ts";
import type { DenoInfoJSON } from "../package/src/common/import-report/deno-info.ts";

// The same list as package/scripts/vendoring/vendor.sh and vendor.cmd.
export const kLockEntrypoints: readonly string[] = [
  "src/quarto.ts",
  "src/vendor_deps.ts",
  "tests/test-deps.ts",
  "package/scripts/deno_std/deno_std.ts",
  "package/src/bld.ts",
  "tools/deno-esbuild-bundle.ts",
];

// Files under tests/ that never run with the test runner's import map.
const kExcludedTestPaths = [
  "tests/docs/", // documents and scripts Quarto runs with the quarto run import map
  "tests/integration/playwright/", // run by Node from its own package.json
  "tests/run-parallel-tests.ts", // run by `quarto run` (tests/run-parallel-tests.sh)
];

export function testEntrypoints(root: string): string[] {
  const files: string[] = [];
  for (
    const entry of walkSync(join(root, "tests"), {
      exts: [".ts"],
      includeDirs: false,
      skip: [/node_modules/, /\.venv/],
    })
  ) {
    const rel = relative(root, entry.path).replaceAll("\\", "/");
    if (kExcludedTestPaths.some((p) => rel === p || rel.startsWith(p))) {
      continue;
    }
    files.push(rel);
  }
  return files.sort();
}

export interface UnlockedImport {
  specifier: string;
  importers: string[];
}

const isRemote = (s: string) => /^(npm:|jsr:|https?:)/.test(s);

type Graph = DenoInfoJSON & { redirects?: Record<string, string> };

function resolved(graph: Graph, specifier: string): string {
  return graph.redirects?.[specifier] ?? specifier;
}

function repoRelative(rootUrl: string, specifier: string): string {
  const prefix = rootUrl.replace(/\/$/, "") + "/";
  return specifier.startsWith(prefix)
    ? specifier.slice(prefix.length)
    : specifier;
}

export function unlockedImports(
  testGraph: Graph,
  lockedGraph: Graph,
  rootUrl: string,
): UnlockedImport[] {
  const locked = new Set(
    lockedGraph.modules.map((m) => resolved(lockedGraph, m.specifier)),
  );
  const importers = new Map<string, Set<string>>();
  for (const m of testGraph.modules) {
    for (const d of m.dependencies ?? []) {
      // Check the runtime and the declaration target independently: the type checker reaches both.
      for (const target of [d.code?.specifier, d.type?.specifier]) {
        if (!target) continue;
        const t = resolved(testGraph, target);
        if (!isRemote(t) || locked.has(t)) continue;
        if (!importers.has(t)) importers.set(t, new Set());
        importers.get(t)!.add(repoRelative(rootUrl, m.specifier));
      }
    }
  }
  return [...importers.keys()].sort().map((specifier) => ({
    specifier,
    importers: [...importers.get(specifier)!].sort(),
  }));
}

async function denoInfo(root: string, aggregate: string): Promise<Graph> {
  const out = await exec(architectureToolsPath("deno"), {
    args: [
      "info",
      "--json",
      "--no-config",
      "--no-lock",
      "--allow-import",
      "--unstable-kv",
      "--unstable-ffi",
      `--importmap=${join(root, "src", "import_map.json")}`,
      // A file URL: deno info reads an absolute Windows path's drive letter as a URL scheme
      // and reports the module as external, with no dependencies.
      toFileUrl(aggregate).href,
    ],
  });
  if (!out.success) {
    throw new Error(
      `deno info failed on ${aggregate}:\n${
        new TextDecoder().decode(out.stderr)
      }`,
    );
  }
  return JSON.parse(new TextDecoder().decode(out.stdout));
}

function writeAggregate(
  dir: string,
  name: string,
  root: string,
  files: readonly string[],
): string {
  const path = join(dir, name);
  writeTextFileSync(
    path,
    files.map((f) => `import "${toFileUrl(join(root, f)).href}";\n`).join(""),
  );
  return path;
}

if (import.meta.main) {
  const argv = args();
  const rootArg = argv.indexOf("--root");
  const root = resolve(rootArg >= 0 ? argv[rootArg + 1] : ".");
  const tests = testEntrypoints(root);
  const dir = makeTempDirSync({ prefix: "check-test-imports-" });
  let unlocked: UnlockedImport[];
  let remote: number;
  try {
    const testGraph = await denoInfo(
      root,
      writeAggregate(dir, "tests-graph.ts", root, tests),
    );
    const lockedGraph = await denoInfo(
      root,
      writeAggregate(dir, "locked-graph.ts", root, kLockEntrypoints),
    );
    unlocked = unlockedImports(testGraph, lockedGraph, toFileUrl(root).href);
    remote = testGraph.modules.filter((m) => isRemote(m.specifier)).length;
  } finally {
    removeSync(dir, { recursive: true });
  }
  if (unlocked.length > 0) {
    for (const u of unlocked) {
      console.log(
        `::error::${u.specifier} is imported by tests but not pinned by deno.lock`,
      );
      for (const i of u.importers) console.log(`  imported by ${i}`);
    }
    console.log(
      "Fix: import the module from an in-tree seam (tests/asserts.ts, src/) or add it to tests/test-deps.ts, then update deno.lock (QUARTO_UPDATE_DENO_LOCK=1 with configure, see dev-docs/add-typescript-dependency.md).",
    );
    exit(1);
  }
  if (remote === 0) {
    console.log(
      "::error::deno info found no remote module in the tests' graph: the check would pass without checking anything.",
    );
    exit(1);
  }
  console.log(
    `OK: every remote module the tests reach is in the locked graph (${remote} remote modules, ${tests.length} test files)`,
  );
}
