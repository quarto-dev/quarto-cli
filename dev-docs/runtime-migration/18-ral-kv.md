# PR 18: `KeyValueStore` in `deno_ral/kv.ts`; project cache and Sass cache on it

> **For agentic workers:** execute this plan task by task as `AGENTS.md` says; any agent tool will do (superpowers:subagent-driven-development and superpowers:executing-plans are two options, neither is required).
> Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Extend `src/deno_ral/kv.ts` with the runtime-neutral `KeyValueStore` interface and `openKeyValueStore(dir, name)` (the backend chooses the file), pin cross-handle and cross-process semantics in its contract test, and move `src/core/cache/cache.ts` and `src/core/sass/cache.ts` onto it so that no `Deno.Kv` type or call remains outside the layer and the store damage handling of #15119 is kept.
**Phase:** 1; targets Quarto 1.12, on Deno.
**Depends on:** PR 09 (`fs.ts`, `temp.ts`; merged, #15223), PR 08 (`exec`, `execPath`, `args`, `exit`; merged, #15435), PR 02 (ratchet, `tests/asserts.ts`; merged).
The KV damage wrapper (#15119) and the per-V8-branch store directory (#15180) are on `main` and shipped in 1.11; this plan builds on both.
**Unblocks:** PR 25, PR 30.
**Branch:** `rt/18-ral-kv`.
**Suggested executor:** Opus.
Few files, but the damage mapping (#15119), the project cache's `clear()`/version handling, the Sass cache's closed-handle registry (#14594, #13955) and the cache directories shared with Quarto 1.11 must all survive the interface change.
**Size:** M (12 files).
1 extended layer module, 1 new contract test with a child-process fixture, 2 modified sources, 3 extended tests, the ratchet tool and its test, baseline, rules doc.
**Ships on:** Deno; the existing test suite must stay green.
Every launcher keeps `--unstable-kv` until PR 30 (Node implementation) and PR 33 (launchers on Node) remove it.

This text was consolidated on 2026-12-09 against `main` at `9230683`.
It folds in the `OPEN-DECISIONS.md` rows that named it (retired on 2026-12-09): "PR 18, all tasks (from #15180)", "PR 18 Tasks 1–3 (from the #15119 fix …)", "PR 18 Task 2 Step 1, `cache.ts` `assert`", "PR 18 Tasks 2–3 (after #15180, #15185)", "PR 18, owner of the `v8-<branch>` directory", and the "Any plan" rows on `--allow-import` and ratchet replacement keys.
Step 0 re-checks the symbols named below against `main` and reads any row added after that date.

Commands are written for a POSIX shell (Git Bash on Windows).
On Windows: the Deno binary is `package/dist/bin/tools/x86_64/deno.exe` (Apple Silicon: `tools/aarch64/deno`), the launcher is `package/dist/bin/quarto.cmd`, and tests run from `tests` in PowerShell with `$env:QUARTO_TESTS_NO_CONFIG="true"; .\run-tests.ps1 --agent <files>`.
Format only the files a task touched (`deno fmt <files>`), and stage by path.
If `tools/codemod-import-type.ts` exists (PR 02b merged), run `quarto run --dev tools/codemod-import-type.ts --check` on the task's files before each commit.
Scratch output goes under `package/pkg-working/` (gitignored), never a system temp directory.

## Spec

### Context

Assessment section 3.3: `Deno.openKv` (unstable) backs two small key → file-hash indexes, the project cache (`src/core/cache/cache.ts`) and the Sass cache (`src/core/sass/cache.ts`).
Section 11 module plan row `kv.ts`: `get`, `set`, `delete`, `list(prefix)`, `close`.

What is on `main`:

- `src/deno_ral/kv.ts` exports `openKv(file)`, `getKv(kv, file, key)`, `kvOp(file, op)` and `KvDamagedError` (#15119).
  A damaged value reads as a miss with one warning per file; a damaged file fails with `KvDamagedError`, which names the folder to delete; any other error is wrapped with `(Quarto cache: <file>)`.
  `tests/unit/kv-damage.test.ts` is the contract of those three functions.
- Both caches call them, but still hold a `Deno.Kv` handle and build the store file name themselves.
  Outside the layer that is 5 sites: the `index: Deno.Kv | null` field of `ProjectCacheImpl`; in `sass/cache.ts` the header comment (`Deno.KV`), the `kv: Deno.Kv` field, the constructor parameter and the `checkVersion` parameter.
  `Deno.openKv` is called only in the layer.
- Both caches keep their store in a `v8-<v8Branch>` directory (`v8Branch` from `src/deno_ral/platform.ts`, #15180), because a Deno with a newer V8 writes values an older one cannot read.

| Cache | Directory the cache passes around | Index file on `main` and in 1.11 | Content files |
|---|---|---|---|
| Project | `<project>/.quarto/project-cache/v8-<branch>/` (`storeDir`) | `deno-kv-file` | `<md5 of content>` |
| Sass | `<quartoCacheDir("sass") or session temp>/v8-<branch>/` (`storeDir` in `sassCache()`) | `sass.kv` | `<identifierHash>.css` |

Quarto versions from before #15180 use the same file names one level up, without the `v8-<branch>` directory.

`REVIEW-2026-10-15.md` S7 (blocker for PR 30): the Sass cache directory is user-global and shared by every installed Quarto (the RStudio-bundled copy and the CLI), and `.quarto/project-cache/` is shared by every Quarto that renders the project.
If the store path were part of the interface, PR 30 would rewrite the index as JSON and a Deno-based Quarto would fail on `Deno.openKv` of a non-SQLite file, or in `checkVersion` ("newer than supported").
Decision: `openKeyValueStore(dir, name)`, and the backend chooses the file: `<dir>/<name>.kv` here (Deno KV, SQLite), `<dir>/<name>.json` in PR 30.

Decided 2026-11-17: the caller owns the `v8-<branch>` directory.
The two caches keep computing `storeDir` as on `main` and pass it as `dir`; content files stay next to the index; `v8Branch` stays imported by the caches until PR 30 removes it with its last consumer.

Resulting layout:

- Project cache: store name `index`, so the index is `v8-<branch>/index.kv`.
  Quarto 1.11 keeps `v8-<branch>/deno-kv-file` in the same directory; the content files are md5-addressed, so both indexes can share them.
- Sass cache: Task 3 uses store name `sass`, which is the `v8-<branch>/sass.kv` file 1.11 uses, with `<identifierHash>.css` outputs: no change on disk.
  Task 4 then applies the naming this plan was reviewed with (store `sass-index`, outputs `<identifierHash>-<inputHash>.css`); whether it is still wanted is Decision 1.

Concurrency: SQLite gives today's caches cross-handle and cross-process safety, and the Sass cache is hit by parallel renders and by preview plus render at once.
The contract test pins "a second handle on the same store sees a committed set" and "two processes writing different keys both persist", which PR 30's JSON backend must satisfy.

Consumers: `createProjectCache` is called from `src/project/project-context.ts` and `src/project/types/single-file/single-file.ts`; `memoizeStringFunction` from `src/core/sass.ts`; `sassCache()` from `src/core/sass.ts`.
None of them changes.

### Scope

In: the `KeyValueStore` half of `kv.ts`, its contract test and child fixture, the two caches, their three test files, the ratchet keys for `Deno.openKv`/`Deno.Kv`, baseline, rules table.

Out:

- removing `--unstable-kv` (PR 30/33);
- `openKv`, `getKv`, `kvOp` and `tests/unit/kv-damage.test.ts`: they stay as they are (PR 30 decides what damage means for a JSON index);
- the deliberate `Deno.openKv` calls and other raw `Deno.*` fixtures in `tests/unit/kv-damage.test.ts`, `kv-damage-fixtures.ts`, `sass-cache.test.ts` and `project-cache.test.ts` (they build SQLite damage on purpose; PR 23 and PR 30 own them);
- deleting older index and content files (older Quarto versions still use them);
- changelog: the caches are internal, and the only visible effect is one recompilation after upgrading.

### Interfaces

`src/deno_ral/kv.ts` gains (vocabulary of `_TEMPLATE.md`, "`kv.ts`"):

```ts
export type KvKey = (string | number)[];

export interface KvEntry<T> {
  key: KvKey;
  value: T;
}

export interface KeyValueStore {
  /** Resolves to the stored value, or null when absent. A damaged value also
   * reads as null, with one warning per store file. */
  get<T>(key: KvKey): Promise<T | null>;
  /** Stores a structured-cloneable value (strings, numbers, plain objects,
   * Uint8Array). Visible to every other handle and process once resolved.
   * Rejects when the value was not stored. */
  set<T>(key: KvKey, value: T): Promise<void>;
  delete(key: KvKey): Promise<void>;
  /** Entries whose key starts with `prefix` (`[]` lists everything), in key order. */
  list<T>(prefix: KvKey): AsyncIterable<KvEntry<T>>;
  /** Closes the store; later calls on it reject. Idempotent. */
  close(): void;
}

/** Opens (creating if needed) the store `name` in directory `dir`, which
 * must exist. The backend chooses the file inside `dir`. Several handles and
 * processes may use one store at once: a set resolved in one is visible to
 * the others, and concurrent sets of different keys all persist.
 * A damaged store file rejects with KvDamagedError, here and in every later
 * call; any other failure is an Error whose message ends with the file. */
export function openKeyValueStore(dir: string, name: string): Promise<KeyValueStore>;
```

Differences from `Deno.Kv` that the two callers absorb: `get` returns the value directly (not `{ value, versionstamp }`); `set` returns `void` and throws on failure (not `{ ok }`); `list` takes a bare prefix (not `{ prefix }`); `KvEntry` has no `versionstamp`.
The store knows its own file, so callers no longer pass a file to `kvOp`/`getKv`: `ProjectCacheImpl.indexFile` and `SassCache.kvFile` (with the third constructor argument) are removed.
This overrides the retired `OPEN-DECISIONS.md` row "PR 18 Tasks 2–3", which kept the three-argument constructor: `sassCache()` is its only caller, and `kvFile` named the store's own file only in warnings and errors.

`src/core/sass/cache.ts`: `SassCache` is `constructor(kv: KeyValueStore, path: string)`; `cleanup(temp, registryKey)` is unchanged.
`checkVersion(kv, path)` receives `storeDir`, so its three messages name the folder instead of the index file (no test asserts them).
Task 4 adds `export class SassCache` (for the test) and `outputPath(identifierHash, inputHash)`.

### Files

- Modify: `src/deno_ral/kv.ts` (header comment, `KvKey`, `KvEntry`, `KeyValueStore`, `openKeyValueStore`).
- Create: `tests/unit/ral/kv.test.ts`, `tests/unit/ral/kv-writer.ts` (child-process fixture, not a test file).
- Modify: `tests/unit/kv-damage.test.ts` (one new case).
- Modify: `src/core/cache/cache.ts` (imports, `ProjectCacheImpl` up to `_getAs`).
- Modify: `tests/unit/project-cache.test.ts` (index file name; one tagged-sentinel check).
- Modify: `src/core/sass/cache.ts` (header comment, imports, `SassCache`, `checkVersion`, `sassCache`).
- Modify: `tests/unit/sass-cache.test.ts` (Task 4 only).
- Modify: `tools/check-runtime-boundary.ts` (`kRalDenoReplacements`), `tests/unit/tools/check-runtime-boundary.test.ts`.
- Modify: `tools/runtime-boundary-baseline.json`, `.claude/rules/typescript/deno-ral.md`.

### Acceptance criteria

- `rg -n 'Deno\.(openKv|Kv|KV)' src package -g '*.ts' -g '!src/deno_ral/**'` prints nothing (comments included).
- `rg -n '\b(openKv|getKv|kvOp)\b' src -g '!src/deno_ral/**'` prints nothing.
- `rg -n 'Deno\.' tests/unit/ral/kv.test.ts tests/unit/ral/kv-writer.ts` prints nothing.
- `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent unit/ral/kv.test.ts unit/kv-damage.test.ts unit/project-cache.test.ts unit/sass-cache.test.ts unit/tools/check-runtime-boundary.test.ts` passes.
- `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent smoke/check/check-project-config-only.test.ts smoke/render/render-html.test.ts smoke/project/` passes (project cache creation, Sass cache hits during HTML render).
- After two renders of `tests/docs/website-image-base`, its `.quarto/project-cache/v8-<branch>/` contains `index.kv`, and the Sass cache's `v8-<branch>/` directory contains `sass-index.kv` and `<32 hex>-<32 hex>.css` files, with any `sass.kv`/`<32 hex>.css` already there untouched.
- Baseline, relative to the branch base: `src.denoCalls` −5, `src.stdImportFiles` −1 (`cache.ts` no longer imports `testing/asserts`), `tests.denoCalls` −1 (Task 2's rewritten project-cache test reads the legacy file with the layer's `readTextFileSync`, where `main` has `Deno.readTextFileSync`), committed.

## Plan

### Task 1: `KeyValueStore` in `kv.ts` with its contract test

**Files:**
- Modify: `src/deno_ral/kv.ts`
- Create: `tests/unit/ral/kv.test.ts`, `tests/unit/ral/kv-writer.ts`
- Modify: `tests/unit/kv-damage.test.ts`

- [ ] **Step 1: Write the child-process fixture**

`tests/unit/ral/kv-writer.ts`:

```ts
/*
 * kv-writer.ts
 *
 * Copyright (C) 2026 Posit Software, PBC
 *
 * Child process for tests/unit/ral/kv.test.ts: opens store <name> in <dir>,
 * sets [<prefix>, i] = i for i < <count>, closes, exits 0.
 */

import { openKeyValueStore } from "../../../src/deno_ral/kv.ts";
import { args, exit } from "../../../src/deno_ral/process.ts";

const [dir, name, prefix, count] = args();
const kv = await openKeyValueStore(dir, name);
for (let i = 0; i < Number(count); i++) {
  await kv.set([prefix, i], i);
}
kv.close();
exit(0);
```

- [ ] **Step 2: Write the failing tests**

`tests/unit/ral/kv.test.ts` (the child command line follows `tests/unit/exec-process-reader-gone.test.ts`; the temp directory comes from `withTempDir` in `tests/utils.ts`):

```ts
/*
 * kv.test.ts
 *
 * Copyright (C) 2026 Posit Software, PBC
 *
 * Compatibility contract for src/deno_ral/kv.ts: every implementation of
 * KeyValueStore keeps this file green.
 */

import { assert, assertEquals, assertRejects } from "../../asserts.ts";
import { unitTest } from "../../test.ts";
import { withTempDir } from "../../utils.ts";
import {
  type KvEntry,
  openKeyValueStore,
} from "../../../src/deno_ral/kv.ts";
import { fromFileUrl } from "../../../src/deno_ral/path.ts";
import { readDirSync } from "../../../src/deno_ral/fs.ts";
import { exec, execPath } from "../../../src/deno_ral/process.ts";

const kWriter = fromFileUrl(new URL("./kv-writer.ts", import.meta.url));
const kImportMap = fromFileUrl(
  new URL("../../../src/import_map.json", import.meta.url),
);
const kPrefix = "quarto-kv-test";

// The command line that runs kv-writer.ts with the current runtime.
function writerCommand(childArgs: string[]): { cmd: string; args: string[] } {
  return {
    cmd: execPath(),
    args: [
      "run",
      "--no-lock",
      "--unstable-kv",
      "--allow-all",
      "--no-check",
      `--importmap=${kImportMap}`,
      kWriter,
      ...childArgs,
    ],
  };
}

unitTest("kv - get returns null for a missing key and the value after set", async () => {
  await withTempDir(async (dir) => {
    const kv = await openKeyValueStore(dir, "index");
    try {
      assertEquals(await kv.get(["version"]), null);
      await kv.set(["version"], "1");
      assertEquals(await kv.get<string>(["version"]), "1");
      await kv.set(["entry", "abc"], { key: "k", hash: "h" });
      assertEquals(await kv.get(["entry", "abc"]), { key: "k", hash: "h" });
      await kv.set(["n"], 42);
      assertEquals(await kv.get<number>(["n"]), 42);
    } finally {
      kv.close();
    }
  }, kPrefix);
});

unitTest("kv - the backend keeps its file inside dir, named after the store", async () => {
  await withTempDir(async (dir) => {
    const kv = await openKeyValueStore(dir, "index");
    await kv.set(["a"], 1);
    kv.close();
    const names = readDirSync(dir).map((e) => e.name);
    assert(
      names.some((n) => n.startsWith("index.")),
      `no index.* file in ${JSON.stringify(names)}`,
    );
  }, kPrefix);
});

unitTest("kv - values persist across close and reopen", async () => {
  await withTempDir(async (dir) => {
    const kv1 = await openKeyValueStore(dir, "index");
    await kv1.set(["a", 1], "one");
    kv1.close();
    const kv2 = await openKeyValueStore(dir, "index");
    try {
      assertEquals(await kv2.get<string>(["a", 1]), "one");
    } finally {
      kv2.close();
    }
  }, kPrefix);
});

unitTest("kv - a second handle on the same store sees a committed set", async () => {
  await withTempDir(async (dir) => {
    const kv1 = await openKeyValueStore(dir, "index");
    const kv2 = await openKeyValueStore(dir, "index");
    try {
      await kv1.set(["shared"], "from kv1");
      assertEquals(await kv2.get<string>(["shared"]), "from kv1");
      await kv2.delete(["shared"]);
      assertEquals(await kv1.get(["shared"]), null);
    } finally {
      kv1.close();
      kv2.close();
    }
  }, kPrefix);
});

unitTest("kv - two processes writing different keys both persist", async () => {
  await withTempDir(async (dir) => {
    (await openKeyValueStore(dir, "index")).close();
    const run = (prefix: string) => {
      const c = writerCommand([dir, "index", prefix, "50"]);
      return exec(c.cmd, { args: c.args });
    };
    const [a, b] = await Promise.all([run("a"), run("b")]);
    const decoder = new TextDecoder();
    assert(a.success, decoder.decode(a.stderr));
    assert(b.success, decoder.decode(b.stderr));
    const kv = await openKeyValueStore(dir, "index");
    try {
      const keys: string[] = [];
      for await (const e of kv.list([])) keys.push(e.key.join("/"));
      assertEquals(keys.length, 100, `keys: ${keys.join(", ")}`);
    } finally {
      kv.close();
    }
  }, kPrefix);
});

unitTest("kv - delete removes a key; list filters by prefix in key order", async () => {
  await withTempDir(async (dir) => {
    const kv = await openKeyValueStore(dir, "index");
    try {
      await kv.set(["entry", "b"], 2);
      await kv.set(["entry", "a"], 1);
      await kv.set(["version"], "1");
      const entries: KvEntry<unknown>[] = [];
      for await (const e of kv.list(["entry"])) entries.push(e);
      assertEquals(entries, [
        { key: ["entry", "a"], value: 1 },
        { key: ["entry", "b"], value: 2 },
      ]);
      const all: KvEntry<unknown>[] = [];
      for await (const e of kv.list([])) all.push(e);
      assertEquals(all.length, 3);
      await kv.delete(["entry", "a"]);
      assertEquals(await kv.get(["entry", "a"]), null);
      await kv.delete(["entry", "never-set"]); // no throw
    } finally {
      kv.close();
    }
  }, kPrefix);
});

unitTest("kv - Uint8Array values round-trip", async () => {
  await withTempDir(async (dir) => {
    const kv = await openKeyValueStore(dir, "index");
    try {
      await kv.set(["buf"], new Uint8Array([1, 2, 3]));
      assertEquals(await kv.get<Uint8Array>(["buf"]), new Uint8Array([1, 2, 3]));
    } finally {
      kv.close();
    }
  }, kPrefix);
});

unitTest("kv - close is idempotent and a closed store rejects", async () => {
  await withTempDir(async (dir) => {
    const kv = await openKeyValueStore(dir, "index");
    kv.close();
    kv.close();
    await assertRejects(() => kv.get(["x"]));
  }, kPrefix);
});
```

In `tests/unit/kv-damage.test.ts`, add `openKeyValueStore` to the import from `../../src/deno_ral/kv.ts` and append one case.
The fixtures there write `<dir>/s.kv`, which is the file of the store named `s`:

```ts
unitTest(
  "kv - openKeyValueStore maps a malformed page to KvDamagedError for get and list",
  async () => {
    await withTempDir(async (dir) => {
      const file = join(dir, "s.kv");
      await buildStore(file, { version: 1, a: 1, b: 2, c: 3, d: 4 });
      damageKvTableRoot(file);
      const kv = await openKeyValueStore(dir, "s");
      try {
        await assertRejects(() => kv.get(["version"]), KvDamagedError);
        await assertRejects(async () => {
          for await (const _ of kv.list([])) {
            // drain
          }
        }, KvDamagedError);
      } finally {
        kv.close();
      }
    });
  },
);
```

- [ ] **Step 3: Run them and see them fail**

Run: `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent unit/ral/kv.test.ts unit/kv-damage.test.ts`
Expected: a type-check error saying `src/deno_ral/kv.ts` has no exported member `openKeyValueStore`.

- [ ] **Step 4: Implement**

In `src/deno_ral/kv.ts`:

Replace the two description lines of the header comment (`Deno KV access that tells …` and `Deno gives these errors no code, …`) with:

```ts
 * Small persistent key-value index used by the project cache and the Sass
 * cache, on Deno KV (needs --unstable-kv). Tells a damaged store apart from
 * other failures; Deno gives these errors no code, so classification is by
 * message. tests/unit/ral/kv.test.ts is the contract of KeyValueStore,
 * tests/unit/kv-damage.test.ts the contract of the damage mapping.
```

Change the path import to `import { dirname, join } from "./path.ts";`.

Leave `KvDamagedError`, `kvOp`, `openKv` and `getKv` as they are.
Append the declarations of `KvKey`, `KvEntry` and `KeyValueStore` exactly as in Interfaces above (with their doc comments), then:

```ts
/** Opens (creating if needed) the store `name` in directory `dir`, which
 * must exist. The backend chooses the file inside `dir`. Several handles and
 * processes may use one store at once: a set resolved in one is visible to
 * the others, and concurrent sets of different keys all persist.
 * A damaged store file rejects with KvDamagedError, here and in every later
 * call; any other failure is an Error whose message ends with the file. */
export async function openKeyValueStore(
  dir: string,
  name: string,
): Promise<KeyValueStore> {
  // Deno KV keeps the store in SQLite; the suffix keeps it apart from any
  // other backend's file for the same store name in the same directory.
  const file = join(dir, `${name}.kv`);
  const kv = await openKv(file);
  let closed = false;
  const assertOpen = () => {
    if (closed) {
      throw new Error(`Key-value store ${file} is closed`);
    }
  };
  return {
    async get<T>(key: KvKey): Promise<T | null> {
      assertOpen();
      return await getKv<T>(kv, file, key);
    },
    async set<T>(key: KvKey, value: T): Promise<void> {
      assertOpen();
      const result = await kvOp(file, () => kv.set(key, value));
      if (!result.ok) {
        throw new Error(
          `Key-value store ${file}: set failed for ${JSON.stringify(key)}`,
        );
      }
    },
    async delete(key: KvKey): Promise<void> {
      assertOpen();
      await kvOp(file, () => kv.delete(key));
    },
    async *list<T>(prefix: KvKey): AsyncIterable<KvEntry<T>> {
      assertOpen();
      // Each step goes through kvOp, so damage found while iterating is
      // mapped like any other read and the consumer's own errors are not.
      const entries = kv.list<T>({ prefix });
      while (true) {
        const next = await kvOp(file, () => entries.next());
        if (next.done) {
          return;
        }
        yield { key: next.value.key as KvKey, value: next.value.value };
      }
    },
    close() {
      if (closed) return;
      closed = true;
      try {
        kv.close();
      } catch {
        // already closed
      }
    },
  };
}
```

`assertOpen()` throws inside an `async` function, which turns into a rejection: that is what the last contract test asserts, and what the Sass cache registry fix (#14594) relies on noticing.

- [ ] **Step 5: Run the tests**

Run: `cd src && ../package/dist/bin/tools/x86_64/deno check --allow-import --unstable-kv --import-map=import_map.json deno_ral/kv.ts`
Expected: exit 0.

Run: `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent unit/ral/kv.test.ts unit/kv-damage.test.ts`
Expected: `ok | 16 passed | 0 failed` (8 new contract cases; 7 damage cases already on `main` and 1 new).
The two-process test takes a few seconds (two runtime start-ups).
If it fails with `database is locked`, see Risks.

- [ ] **Step 6: Format and commit**

```bash
package/dist/bin/tools/x86_64/deno fmt src/deno_ral/kv.ts tests/unit/ral/kv.test.ts tests/unit/ral/kv-writer.ts tests/unit/kv-damage.test.ts
git add src/deno_ral/kv.ts tests/unit/ral/kv.test.ts tests/unit/ral/kv-writer.ts tests/unit/kv-damage.test.ts dev-docs/runtime-migration/18-ral-kv.md
git commit -m "deno_ral: add KeyValueStore and openKeyValueStore(dir, name) to kv.ts with cross-handle and cross-process contract"
```

### Task 2: Project cache on `KeyValueStore`

**Files:**
- Modify: `tests/unit/project-cache.test.ts`
- Modify: `src/core/cache/cache.ts`

- [ ] **Step 1: Update the tests to the new index file**

In `tests/unit/project-cache.test.ts`:

1. Add `readTextFileSync` to the import from `../../src/deno_ral/fs.ts`.
2. Replace the first test (`projectCache - stores index and content under v8-<branch> and never opens a legacy deno-kv-file`) with the version below.
   It adds a second sentinel where Quarto 1.11 keeps its index, in the directory this version shares with it:

```ts
unitTest(
  "projectCache - stores index and content under v8-<branch> and never opens an older deno-kv-file",
  async () => {
    await withTempDir(async (scratch) => {
      const legacyDir = join(scratch, "project-cache");
      const storeDir = join(legacyDir, `v8-${v8Branch}`);
      const legacy = join(legacyDir, "deno-kv-file");
      const tagged = join(storeDir, "deno-kv-file");
      writeFixture(legacyDir, "deno-kv-file", LEGACY_SENTINEL);
      writeFixture(legacyDir, `v8-${v8Branch}/deno-kv-file`, LEGACY_SENTINEL);

      const cache = await createProjectCache(scratch);
      try {
        await cache.addString(["k"], "cached value");
        assertEquals(await cache.getString(["k"]), "cached value");
        const hash = await md5HashBytes(
          new TextEncoder().encode("cached value"),
        );
        assert(existsSync(join(storeDir, "index.kv")));
        assert(existsSync(join(storeDir, hash)));
        assert(!existsSync(join(legacyDir, hash)));
      } finally {
        cache.close();
      }
      assertEquals(readTextFileSync(legacy), LEGACY_SENTINEL);
      assertEquals(readTextFileSync(tagged), LEGACY_SENTINEL);
    }, "quarto-project-cache-v8");
  },
);
```

3. In `kStoreWarn`, replace `deno-kv-file` with `index\.kv`.
4. In `storePaths`, replace `join(storeDir, "deno-kv-file")` with `join(storeDir, "index.kv")`.

- [ ] **Step 2: Run them and see them fail**

Run: `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent unit/project-cache.test.ts`
Expected: failures. The first test rejects with `The Quarto cache …deno-kv-file is damaged (… file is not a database …)` (the cache opens the sentinel), and the damaged-store tests fail on the missing `index.kv`.

- [ ] **Step 3: Move `ProjectCacheImpl` to `KeyValueStore`**

In `src/core/cache/cache.ts`:

Imports: replace `import { assert } from "testing/asserts";` with `import { assert } from "../lib/error.ts";` (same signature; it throws `InternalError`), and replace `import { getKv, kvOp, openKv } from "../../deno_ral/kv.ts";` with:

```ts
import {
  type KeyValueStore,
  openKeyValueStore,
} from "../../deno_ral/kv.ts";
```

Fields and constructor: delete the `indexFile` field and its assignment, and change the `index` field to:

```ts
  index: KeyValueStore | null;
```

`clear()`, `createOnDisk()` and `init()` become (the `clear()` logic is the one on `main`; only the store calls change):

```ts
  async clear(): Promise<void> {
    assert(this.index);
    for await (const entry of this.index.list([])) {
      const value = entry.value as CacheIndexEntry;
      // immediate entries live in the index only; disk entries with
      // identical content share one hash file
      if (
        entry.key[0] !== "version" &&
        (value.type === "buffer" || value.type === "string")
      ) {
        const { hash } = value as DiskCacheEntry;
        safeRemoveSync(join(this.storeDir, hash));
      }
      await this.index.delete(entry.key);
    }
  }

  async createOnDisk(): Promise<void> {
    assert(this.index);
    await this.index.set(["version"], currentCacheVersion);
  }

  async init(): Promise<void> {
    ensureDirSync(this.storeDir);
    // Quarto 1.11 keeps its own "deno-kv-file" index in this directory; the
    // content files are md5-addressed, so both indexes can share them.
    this.index = await openKeyValueStore(this.storeDir, "index");
    try {
      let version = await this.index.get<string>(["version"]);
      if (version === null) {
        await this.createOnDisk();
        version = await this.index.get<string>(["version"]);
      }
      assert(typeof version === "string");
      const requiredVersion = requiredQuartoVersions[version];
      if (
        !requiredVersion || !satisfies(quartoConfig.version(), requiredVersion)
      ) {
        console.warn("Unknown project cache version.");
        console.warn(
          "Project cache was likely created by a newer version of Quarto.",
        );
        console.warn("Quarto will clear the project cache.");
        await this.clear();
        await this.createOnDisk();
      }
    } catch (e) {
      this.close();
      throw e;
    }
  }
```

The four `add*` methods: remove the `const index = this.index;` local, replace `const result = await kvOp(this.indexFile, () => index.set(key, {...}));` with `await this.index.set(key, {...});`, and remove `assert(result.ok);` (the store throws when a set fails).
For example:

```ts
  async addBuffer(key: string[], value: Uint8Array): Promise<void> {
    assert(this.index);
    const hash = await md5HashBytes(value);
    writeFileSync(join(this.storeDir, hash), value);
    await this.index.set(key, {
      hash,
      type: "buffer",
    });
  }
```

`get()`:

```ts
  async get(key: string[]): Promise<CacheIndexEntry | null> {
    assert(this.index);
    return await this.index.get<CacheIndexEntry>(key);
  }
```

In `_getAs`, replace the two lines `const index = this.index;` and `await kvOp(this.indexFile, () => index.delete(key));` with `await this.index.delete(key);`.

`close()`, the four `get*` readers, `memoizeStringFunction` and the two exported functions are unchanged.

- [ ] **Step 4: Type-check and run the project cache tests and consumers**

Run: `cd src && ../package/dist/bin/tools/x86_64/deno check --allow-import --unstable-kv --import-map=import_map.json quarto.ts`
Expected: exit 0.

Run: `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent unit/project-cache.test.ts smoke/check/check-project-config-only.test.ts smoke/render/render-html.test.ts`
Expected: `0 failed` (the 6 project cache cases included).

- [ ] **Step 5: Format and commit**

```bash
package/dist/bin/tools/x86_64/deno fmt src/core/cache/cache.ts tests/unit/project-cache.test.ts
git add src/core/cache/cache.ts tests/unit/project-cache.test.ts dev-docs/runtime-migration/18-ral-kv.md
git commit -m "core/cache: project cache index on KeyValueStore (store \"index\"); assert from core/lib/error.ts"
```

### Task 3: Sass cache on `KeyValueStore`

No change on disk: the store named `sass` is the `sass.kv` file the cache uses today, so `tests/unit/sass-cache.test.ts` is the unchanged contract of this task.

**Files:**
- Modify: `src/core/sass/cache.ts`

- [ ] **Step 1: Confirm the contract is green before the change**

Run: `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent unit/sass-cache.test.ts`
Expected: `ok | 10 passed | 0 failed`.

- [ ] **Step 2: Move `SassCache` to `KeyValueStore`**

In `src/core/sass/cache.ts`:

Header comment: `* A persistent cache for sass compilation based partly on a key-value index.`

Replace `import { getKv, kvOp, openKv } from "../../deno_ral/kv.ts";` with:

```ts
import {
  type KeyValueStore,
  openKeyValueStore,
} from "../../deno_ral/kv.ts";
```

Class head (the `kvFile` field and third constructor argument go away):

```ts
class SassCache implements Cloneable<SassCache> {
  kv: KeyValueStore;
  path: string;

  clone() {
    return this;
  }

  constructor(kv: KeyValueStore, path: string) {
    this.kv = kv;
    this.path = path;
  }
```

In `getFromHash`, replace `const value = await getKv<unknown>(this.kv, this.kvFile, ["entry", hash]);` with:

```ts
    const value = await this.kv.get<unknown>(["entry", hash]);
```

In `setFromHash`, replace the `await kvOp(this.kvFile, () => this.kv.set(...));` statement with:

```ts
    await this.kv.set(["entry", identifierHash], {
      key: cacheIdentifier,
      hash: inputHash,
    });
```

`checkVersion`: change the signature to `async function checkVersion(kv: KeyValueStore, path: string)`, the read to `const version = await kv.get<unknown>(["version"]);` and the write to `await kv.set(["version"], 1);`.
The three checks and their messages are unchanged.

In `sassCache()`, replace the statements from `const kvFile = …` to `_sassCache[path] = new SassCache(kv, storeDir, kvFile);` with:

```ts
    const kv = await openKeyValueStore(storeDir, "sass");
    try {
      await checkVersion(kv, storeDir);
    } catch (e) {
      kv.close();
      throw e;
    }
    _sassCache[path] = new SassCache(kv, storeDir);
```

`set`, `getOrSet`, `cleanup(temp, registryKey)` and the registry are unchanged.

- [ ] **Step 3: Type-check and run the Sass cache tests**

Run: `cd src && ../package/dist/bin/tools/x86_64/deno check --allow-import --unstable-kv --import-map=import_map.json quarto.ts`
Expected: exit 0.

Run: `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent unit/sass-cache.test.ts smoke/render/render-html.test.ts`
Expected: `0 failed`, with the same 10 Sass cache cases as in Step 1.

- [ ] **Step 4: Format and commit**

```bash
package/dist/bin/tools/x86_64/deno fmt src/core/sass/cache.ts
git add src/core/sass/cache.ts dev-docs/runtime-migration/18-ral-kv.md
git commit -m "core/sass/cache: index on KeyValueStore (store \"sass\")"
```

### Task 4: Sass outputs named by both hashes, index `sass-index`

This task is Decision 1, option A, decided by the maintainer on 2026-12-10.

**Files:**
- Modify: `tests/unit/sass-cache.test.ts`
- Modify: `src/core/sass/cache.ts`

- [ ] **Step 1: Update the tests and add the failing one**

In `tests/unit/sass-cache.test.ts`:

1. Imports: add `readTextFileSync` and `writeTextFileSync` to the import from `../../src/deno_ral/fs.ts`; import `SassCache` next to `sassCache`; add `import { openKeyValueStore } from "../../src/deno_ral/kv.ts";`.
2. In the test `sassCache - stores index and outputs under v8-<branch> and never opens a legacy sass.kv`:
   - after `writeFixture(cachePath, "sass.kv", LEGACY_SENTINEL);` add ``writeFixture(cachePath, `v8-${v8Branch}/sass.kv`, LEGACY_SENTINEL);`` (where Quarto 1.11 keeps its index);
   - replace `assert(existsSync(join(storeDir, "sass.kv")));` with `assert(existsSync(join(storeDir, "sass-index.kv")));`;
   - after `assertEquals(dirname(out), storeDir);` add ``assertEquals(out, join(storeDir, `${ID_HASH}-${INPUT_HASH}.css`));``;
   - after `assertEquals(Deno.readTextFileSync(legacy), LEGACY_SENTINEL);` add `assertEquals(readTextFileSync(join(storeDir, "sass.kv")), LEGACY_SENTINEL);` (still inside the `try`: `temp.cleanup()` removes `storeDir`).
3. In `kStoreWarn`, replace `sass\.kv` with `sass-index\.kv`.
4. In `storePaths`, replace `join(storeDir, "sass.kv")` with `join(storeDir, "sass-index.kv")`.
5. In `seedStore`, replace `` `${h}.css` `` with `` `${h}-${INPUT_HASH}.css` ``.
6. In the test `sassCache - a damaged entry is a miss and the next set overwrites it`, replace ``join(storeDir, `${H1}.css`)`` with ``join(storeDir, `${H1}-${INPUT_HASH}.css`)``.
7. Append:

```ts
const INPUT_HASH_2 = "2".repeat(32);

unitTest(
  "sassCache - two indexes sharing a directory never serve each other's CSS",
  async () => {
    // Two Quarto versions can keep separate index files in one shared cache
    // directory; the CSS files they point at must not collide.
    await withTempDir(async (dir) => {
      const kvA = await openKeyValueStore(dir, "a");
      const kvB = await openKeyValueStore(dir, "b");
      try {
        const a = new SassCache(kvA, dir);
        const b = new SassCache(kvB, dir);
        const fileA = await a.setFromHash(ID_HASH, INPUT_HASH, "id", (out) => {
          writeTextFileSync(out, "/* A */");
          return Promise.resolve();
        });
        const fileB = await b.setFromHash(
          ID_HASH,
          INPUT_HASH_2,
          "id",
          (out) => {
            writeTextFileSync(out, "/* B */");
            return Promise.resolve();
          },
        );
        assert(fileB !== fileA);
        assertEquals(await a.getFromHash(ID_HASH, INPUT_HASH), fileA);
        assertEquals(readTextFileSync(fileA), "/* A */");
        assertEquals(await b.getFromHash(ID_HASH, INPUT_HASH_2), fileB);
        assertEquals(readTextFileSync(fileB), "/* B */");
        // Replacing A's entry removes the file A's previous entry named.
        await a.setFromHash(ID_HASH, INPUT_HASH_2, "id", (out) => {
          writeTextFileSync(out, "/* B */");
          return Promise.resolve();
        });
        assertEquals(await a.getFromHash(ID_HASH, INPUT_HASH), null);
        assert(!existsSync(fileA));
        assertEquals(await b.getFromHash(ID_HASH, INPUT_HASH_2), fileB);
      } finally {
        kvA.close();
        kvB.close();
      }
    }, "quarto-sass-cache-share");
  },
);
```

- [ ] **Step 2: Run them and see them fail**

Run: `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent unit/sass-cache.test.ts`
Expected: a type-check error saying `src/core/sass/cache.ts` declares `SassCache` locally but does not export it.

- [ ] **Step 3: Implement**

In `src/core/sass/cache.ts`:

`class SassCache` becomes `export class SassCache`, and after the constructor add:

```ts
  // Outputs are named by identifier and input hash: the directory is shared
  // by every installed Quarto with this V8 branch, more than one index can
  // live in it, and a file must never be served for an input it was not
  // compiled from.
  outputPath(identifierHash: string, inputHash: string) {
    return join(this.path, `${identifierHash}-${inputHash}.css`);
  }
```

In `getFromHash`, replace ``const outputFilePath = join(this.path, `${hash}.css`);`` with:

```ts
    // The file the entry was compiled to (the input's own when the hashes match).
    const outputFilePath = this.outputPath(hash, v.hash);
```

`setFromHash` becomes:

```ts
  async setFromHash(
    identifierHash: string,
    inputHash: string,
    cacheIdentifier: string,
    compilationThunk: (outputFilePath: string) => Promise<void>,
  ): Promise<string> {
    log.debug(`SassCache.setFromHash(${identifierHash}, ${inputHash}), ...`);
    const outputFilePath = this.outputPath(identifierHash, inputHash);
    try {
      await compilationThunk(outputFilePath);
    } catch (error) {
      // Compilation failed, so clear out the output file (if exists)
      // which will be invalid CSS
      try {
        safeRemoveIfExists(outputFilePath);
      } finally {
        // doesn't matter
      }
      throw error;
    }
    const previous = await this.kv.get<{ hash?: string }>([
      "entry",
      identifierHash,
    ]);
    await this.kv.set(["entry", identifierHash], {
      key: cacheIdentifier,
      hash: inputHash,
    });
    if (previous?.hash && previous.hash !== inputHash) {
      // Another index may still point at it; it then sees a missing file and
      // recompiles (a miss, never wrong CSS).
      safeRemoveIfExists(this.outputPath(identifierHash, previous.hash));
    }
    return outputFilePath;
  }
```

In `sassCache()`, replace `const kv = await openKeyValueStore(storeDir, "sass");` with:

```ts
    // Not the "sass" store (sass.kv) that Quarto 1.11 uses in this directory:
    // it names outputs <identifierHash>.css and must not share an index with
    // this version's <identifierHash>-<inputHash>.css files.
    const kv = await openKeyValueStore(storeDir, "sass-index");
```

- [ ] **Step 4: Type-check, run the Sass cache tests, manual reuse check**

Run: `cd src && ../package/dist/bin/tools/x86_64/deno check --allow-import --unstable-kv --import-map=import_map.json quarto.ts`
Expected: exit 0.

Run: `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent unit/sass-cache.test.ts smoke/render/render-html.test.ts`
Expected: `0 failed`, with 11 Sass cache cases.

Manual, from `tests/docs/website-image-base`, twice: `QUARTO_LOG_LEVEL=DEBUG ../../../package/dist/bin/quarto render 2>&1 | rg -c 'cache hit'`.
The second number is greater than 0.
`QUARTO_LOG_LEVEL=DEBUG ../../../package/dist/bin/quarto render 2>&1 | rg 'Creating SassCache at'` prints the store directories; the one under the user cache directory (`quartoCacheDir("sass")` in `src/core/appdirs.ts`) contains `sass-index.kv` and `<32 hex>-<32 hex>.css` files, and any `sass.kv` and `<32 hex>.css` already there are untouched (compare their modification times with the render's).
`tests/docs/website-image-base/.quarto/project-cache/v8-<branch>/` contains `index.kv`.
Record the three observations in the execution log, then remove the website's `_site` and `.quarto` (`git status --short tests/docs/website-image-base` prints nothing).

- [ ] **Step 5: Format and commit**

```bash
package/dist/bin/tools/x86_64/deno fmt src/core/sass/cache.ts tests/unit/sass-cache.test.ts
git add src/core/sass/cache.ts tests/unit/sass-cache.test.ts dev-docs/runtime-migration/18-ral-kv.md
git commit -m "core/sass/cache: store \"sass-index\"; CSS outputs named by identifier and input hash"
```

### Task 5: Ratchet keys, baseline and rules doc

**Files:**
- Modify: `tools/check-runtime-boundary.ts`, `tests/unit/tools/check-runtime-boundary.test.ts`
- Modify: `tools/runtime-boundary-baseline.json`, `.claude/rules/typescript/deno-ral.md`

- [ ] **Step 1: Write the failing test for the new keys**

In `tests/unit/tools/check-runtime-boundary.test.ts`, after the test `check-runtime-boundary - env keys name their replacement in src and package/src`, add:

```ts
// deno-lint-ignore require-await
unitTest("check-runtime-boundary - kv keys name their replacement in src and package/src", async () => {
  const replacements: Record<string, string> = {
    openKv: "openKeyValueStore",
    Kv: "KeyValueStore",
    KvKey: "KvKey",
  };
  for (const [key, name] of Object.entries(replacements)) {
    assertEquals(denoReplacement(key, "src"), `${name} from src/deno_ral/kv.ts`, key);
    assertEquals(denoReplacement(key, "package/src"), `${name} from src/deno_ral/kv.ts`, key);
    assertEquals(denoReplacement(key, "tests"), undefined, key);
  }
});
```

Run: `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent unit/tools/check-runtime-boundary.test.ts`
Expected: the new test fails (`undefined` is not `openKeyValueStore from src/deno_ral/kv.ts`).

- [ ] **Step 2: Add the keys**

In `tools/check-runtime-boundary.ts`, in `kRalDenoReplacements`, after the `ralReplacements("env.ts", …)` line add:

```ts
  ...ralReplacements("kv.ts", [], {
    openKv: "openKeyValueStore",
    Kv: "KeyValueStore",
    KvKey: "KvKey",
  }),
```

and add `kv` to the list in the doc comment of `kRalLayerScopes`.
The scopes are `src` and `package/src` only: `tests` keeps deliberate `Deno.openKv` fixtures.

Run the test of Step 1 again. Expected: `0 failed`.

- [ ] **Step 3: Update the baseline**

Run: `package/dist/bin/quarto run --dev tools/check-runtime-boundary.ts --update-baseline`, then `git diff tools/runtime-boundary-baseline.json`.
Expected: `src.denoCalls` lower by 5 (85 → 80 if no other PR moved it), `src.stdImportFiles` lower by 1 (8 → 7), `tests.denoCalls` lower by 1 (775 → 774: Task 2's project-cache test), nothing else changed.
If `tests.denoCalls` moved by anything else, a test edit added or removed a raw `Deno.` access: find it with `git diff upstream/main...HEAD -- tests | rg '^[-+].*Deno\.'` and replace an added one with the layer call.

- [ ] **Step 4: Rules doc**

In `.claude/rules/typescript/deno-ral.md`, replace the `kv.ts` row of the module table with:

```markdown
| `kv.ts` | Persistent key-value index for the caches; the backend picks the file inside the caller's directory and maps store damage | `openKeyValueStore(dir, name)`, `KvDamagedError`; types `KeyValueStore`, `KvKey`, `KvEntry` (`openKv`, `getKv`, `kvOp` are for `tests/unit/kv-damage.test.ts` only) |
```

- [ ] **Step 5: Format and commit**

```bash
package/dist/bin/tools/x86_64/deno fmt tools/check-runtime-boundary.ts tests/unit/tools/check-runtime-boundary.test.ts
git add tools/check-runtime-boundary.ts tests/unit/tools/check-runtime-boundary.test.ts tools/runtime-boundary-baseline.json .claude/rules/typescript/deno-ral.md dev-docs/runtime-migration/18-ral-kv.md
git commit -m "ratchet: kv keys and baseline after KeyValueStore; document kv.ts"
```

If `deno fmt` rewraps lines of the two tool files that this task did not touch, revert those hunks and keep only the task's own.

## Verification

- `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent unit/ral/kv.test.ts unit/kv-damage.test.ts unit/project-cache.test.ts unit/sass-cache.test.ts unit/tools/check-runtime-boundary.test.ts` → `0 failed`; 8 + 8 + 6 + 11 cases in the first four files.
- `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent smoke/check/check-project-config-only.test.ts smoke/render/render-html.test.ts smoke/project/` → `0 failed`.
- `cd src && ../package/dist/bin/tools/x86_64/deno check --allow-import --unstable-kv --import-map=import_map.json quarto.ts` → exit 0.
- `package/dist/bin/quarto run --dev tools/check-runtime-boundary.ts` → passes at the new baseline.
- The three `rg` commands of the acceptance criteria → empty.
- Manual Sass cache reuse and file layout (Task 4 Step 4).
- On the PR, once the maintainer has pushed the branch to `upstream` and opened it: `Smoke Tests` on Linux and Windows are the evidence for the two-process contract test on those OSes; for macOS, a run of `unit/ral/kv.test.ts` on a Mac (README "Roles") is pasted in the PR description.

## Review checklist

- [ ] `openKeyValueStore(dir, name)`: the Deno backend writes `<dir>/<name>.kv`; no caller builds a store file name, and no file outside `src/deno_ral/` and `tests/unit/kv-damage.test.ts` uses `openKv`, `getKv` or `kvOp`.
- [ ] Every `KeyValueStore` method keeps the damage mapping: `get` through `getKv`, `set`/`delete`/each `list` step through `kvOp`; the damaged-store cases of `project-cache.test.ts` and `sass-cache.test.ts` pass with only file names changed.
- [ ] The contract test covers second-handle visibility and two concurrent processes, and uses only layer APIs (`exec`, `execPath`, `fs`), `withTempDir` and `tests/asserts.ts`.
- [ ] Both caches still compute `storeDir` with `v8-<v8Branch>` and pass it as `dir`; `init()` and `sassCache()` still close the store when the version check throws.
- [ ] Project cache index is `index`; `clear()` has the logic of `main` (every key deleted, files removed for disk-backed entries only).
- [ ] `set` failures surface as thrown errors (replacing `assert(result.ok)`); `cache.ts` imports `assert` from `core/lib/error.ts` and no longer imports `testing/asserts`.
- [ ] `checkVersion` logic unchanged (null → set 1; non-number → throw; < 1 → throw; > 1 → throw).
- [ ] Decision 1 option A: Sass outputs are `<identifierHash>-<inputHash>.css`; `setFromHash` removes only the file its own previous entry named; the index is `sass-index`; a `sass.kv` in the same directory is never opened.
- [ ] Closed-store rejection still lets `sassCache - reusing a cache path after cleanup returns a live KV handle (#14594)` detect a reused closed handle.
- [ ] `--unstable-kv` not touched anywhere.
- [ ] No new helper duplicates an existing one (`tests/utils.ts`, `tests/verify.ts`, `tests/unit/**/utils.ts`, `src/`); a helper needed by two new test files lives in one shared file.
- [ ] No code outside `src/deno_ral/` reaches `Deno` indirectly (through `globalThis`, `self` or `window`, by destructuring, or through an alias such as `const d = Deno`) to stay out of the ratchet count; a needed `Deno.` access is written as such and the baseline increase is accepted.
- [ ] Comments in `src/` and `tests/` state the current reason only: no plan or PR numbers, no description of what a later PR will change.

## Risks and rollback

- First run after upgrading: the project cache starts empty (new index name) and, with Decision 1 option A, so does the Sass cache, so the first render of each theme recompiles Sass once.
  The `deno-kv-file`, `sass.kv` and `<hash>.css` files of older versions remain and are never written by this one; say so in the PR description.
- A project rendered alternately by Quarto 1.11 and this version shares content files between two indexes: `clear()` in one removes files the other's index still names.
  The other then takes the `isNotFound` branch of `_getAs`, drops the key and recomputes (a miss, never wrong content).
- `Deno.Kv` over SQLite with two writer processes: Deno KV retries on a busy database internally.
  If the two-process test fails on some OS with `database is locked`, that is a pre-existing hazard of today's caches under parallel renders; fix it in `openKeyValueStore` by retrying `kv.set` up to 5 times with a 50 ms pause when the error message contains `database is locked`, and keep the test.
  `projectCache - a locked index is not damage` must stay green: it fails at open or at the first read, which do not retry.
- `Deno.Kv.list` yields in key order; `KeyValueStore.list` documents the same, and the contract test asserts it so PR 30 keeps it.
- `clear()` no longer wraps a failure of `safeRemoveSync` with the cache file name (it was inside the `kvOp` callback); store errors are still wrapped.
- Rollback: revert the five commits; the older index files were never touched, so the previous behaviour resumes with its caches intact.

## Decisions needed

1. **Is the Sass rename (`sass-index`, `<identifierHash>-<inputHash>.css`) still wanted?** Decider: maintainer, before Task 4.
   **Decided 2026-12-10: option A.** Option B is kept below as the record of what was not chosen.
   The rename was designed when the Deno index (`sass.kv`) and PR 30's JSON index were going to sit in one directory and name the same `<identifierHash>.css` files.
   Since the 2026-11-17 decision the Deno backend's files live in a caller-owned `v8-<branch>` directory and PR 30 places `<name>.json` outside it, so inside this PR nothing collides either way.
   - **A (recommended; Task 4 as written):** keep the rename.
     `SassCache` is then safe in any directory that holds more than one index, wherever PR 30 puts its store, including the untagged directory that Quarto versions from before #15180 still write `<identifierHash>.css` into; PR 30 stays a backend swap.
     Cost: one Sass recompilation per theme after upgrading, a second index next to 1.11's in the shared `v8-<branch>` directory, and the test edits of Task 4.
     It is also what README "Decisions and conventions" records ("Sass cache `sass-index`").
   - **B:** skip Task 4.
     The store stays `sass` (`sass.kv`), outputs stay `<identifierHash>.css`, 1.11 and 1.12 keep sharing one index as today, and nothing changes on disk.
     Cost: PR 30 must then either keep its Sass store and CSS in a directory no KV-indexed Quarto writes to, or do the output rename itself; README "Store names after PR 18", the acceptance line above and PR 30's Context need the matching edit.

Not changed because: the store name `index` for the project cache follows from the interface (`<name>.kv`) and the 2026-11-17 decision, whose acceptance line names `v8-<branch>/index.kv`.
Not changed because: `openKv`, `getKv` and `kvOp` stay exported; `tests/unit/kv-damage.test.ts` exercises the damage classification on raw SQLite fixtures through them, and PR 30 decides the fate of that test.

## Execution log
