# PR 03: Replace every `cdn.skypack.dev` dependency with `npm:`

> **For agentic workers:** execute this plan task by task as `AGENTS.md` says; any agent tool will do (superpowers:subagent-driven-development and superpowers:executing-plans are two options, neither is required).
> Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every `https://cdn.skypack.dev/...` entry in `src/import_map.json` becomes an `npm:` specifier at the same version, pinned in `deno.lock`, with no change to the importing code except where Deno's npm interop exposes a different module shape, and with the CommonJS packages proven to bundle by bundled renders.
**Phase:** 0.
**Depends on:** 02 (ratchet, `tests/asserts.ts`), 00b (frozen `deno.lock`, the `QUARTO_UPDATE_DENO_LOCK=1` switch of `configure`, the three-OS bundle gate this PR extends).
**Unblocks:** PR 26 (the Node bundle resolves `npm:` directly; it had to special-case skypack in the spike), PR 07b (Phase 0 exit check).
**Branch:** `rt/03-deps-skypack-to-npm`.
**Suggested executor:** Sonnet.
The specifiers and the one shape difference are verified below; the work is editing one JSON file, one unit test, and running the named tests.
**Size:** M (import map, `deno.lock`, 1 new test file, 2 workflow lines; 15 consumer files are re-verified but not edited).
**Ships on:** Deno; the existing test suite must stay green.

## Ready to launch

Prepared 2026-12-16 on `main` 05a0dc9 (Deno v2.9.8 from `configuration`), in a cloud container without the dev build: `deno.land` is unreachable there, so `configure` and the test harness could not run (see "Not verified").

- Dependencies merged: PR 02, PR 00b (#15509). No open choice gates this plan.
- `OPEN-DECISIONS.md`: applicable rows folded as of 05a0dc9. One row folded and retired: "PR 03 (from #15128 and #15135)" (`loadAll` in the shape table, the contract test and Task 2's `deno check`; the bibliography tests in Task 2 and Verification; the import-map line numbers; `--allow-import`). Shared rows folded and left in place for the other plans: "PRs 03, 04, 06 and 07, status steps" (the status task is gone; Task 7 is now the maintainer's push), "PRs 03, 04, 06, 07, 20 and 20b, every `update-lock.sh` step" (every call is now `QUARTO_UPDATE_DENO_LOCK=1 ./configure.sh`; the commit steps no longer run it a second time, since it re-runs the whole of `configure`), "PRs 03, 05, 06 and 07, `quarto run --dev` after `prepare-dist`" (Task 6 Step 1 saves and restores `package/dist/config`). Judged not applicable: "Any plan that type-checks `src/quarto.ts`" (the plan checks nine consumer files, each with `--allow-import`), "Any plan that adds ratchet replacement keys" (none added), the release correction (Phase 0, no changelog line, no release wording). "Any plan executed after PR 02b" applies only if PR 02b merges first: the one new TypeScript file has no type-only import.
- Preflight: 0 blocking, 1 warning, 2 info. The warning is this section's own mention of the lock-update script that does not exist. The two info lines are `tests/unit/npm-deps-interop.test.ts`, created by Task 1, and `src/index.js`, a path inside the `@observablehq/parser` package, not a repository file.
- Verified against `main`: the fourteen skypack entries of `src/import_map.json` and their line numbers (`yaml` `:33`, `dayjs/` `:43`, `lodash/` `:46`, `acorn/acorn` `:48`, `diff` `:52`, `js-yaml` `:54`, `scss-parser` `:58`); every consumer line of the shape table (15 files; `rg` finds no other importer of the twelve names, and none of `diff` or `js-yaml`); `package/scripts/vendoring/update-lock.sh` does not exist and `vendor.sh` reads `QUARTO_UPDATE_DENO_LOCK`; `deno.lock` holds 55 `cdn.skypack.dev` entries and five `npm:` specifiers; `.github/workflows/test-bundle.yml` has the step "Run the bundle from an empty DENO_DIR", the two anchor lines of Task 6 Step 2 and the config save and restore steps; `tools/check-bundle-externals.ts` and `tools/check-test-imports.ts` take the arguments the plan passes; `tests/run-tests.sh` and `tests/run-tests.ps1` accept `--agent`; every test file and fixture the plan names exists; the workflow names `Bundle Test`, `Smoke Tests`, `Runtime Boundary`; the ratchet baseline (`src` 86/7, `tests` 776/173), which this PR leaves unchanged.
- Code blocks tried under Deno 2.9.8 (TypeScript 6.0.3), outside the repository, with an import map holding the twelve final `npm:` entries of "Interfaces": the contract test of Task 1 passes `deno check`, `deno fmt --check` and `deno lint`, and `deno test` reports `12 passed` (with a one-line stand-in for `unitTest` and `@std/assert@0.224.0` for `tests/asserts.ts`); a lockfile generated from it gives `12` for the acceptance `grep -cE`; an esbuild 0.27.1 bundle built with `@luca/esbuild-deno-loader` 0.11.1 from an entry importing `dayjs`, `moment-guess`, `blueimp-md5`, `scss-parser`, `@observablehq/parser`, `acorn`, `acorn-walk`, `ansi_up` and `js-yaml` keeps no external specifier and runs with `--cached-only` from an empty `DENO_DIR` (`moment-guess` guesses `YYYY/MM/D` for `2022/10/1`), so the CommonJS conversion Task 6 is about works for the three CommonJS packages. With `acorn@8.4.0` in the map, the peer of `acorn-class-fields@1.0.0` resolves to `acorn@8.4.0` instead of `8.19.0`, and `Parser.extend(classFields)` parses class fields (noted in Task 3).
- Commands are written for Linux and macOS; on Windows use `configure.cmd`, `package\dist\bin\quarto.cmd`, `tests\run-tests.ps1` and the lock-update form given in Task 2 Step 1. Task 6 Step 1 is a POSIX shell sequence: run it in Git Bash with `quarto.cmd`, or leave the local bundle run to the `Bundle Test` workflow, which runs it on Windows, and say so in the PR description (`AGENTS.md`).
- Maintainer steps: Task 7 Step 1 (push to `upstream`, open the PR).
- Tests to run, in order: `unit/npm-deps-interop.test.ts` (Task 1, then after every map change); `unit/yaml.test.ts`, `unit/sass-cache.test.ts`, `unit/bibliography-csl-json.test.ts`, `unit/scholar-references.test.ts`, `smoke/render/render-date.test.ts`, `smoke/render/render-title-block.test.ts`, `smoke/scholar/render-scholar.test.ts`, `docs/smoke-all/jupyter/error/traceback.qmd`, `docs/smoke-all/2024/02/03/8580-b.qmd` (Task 2; the last two need the test Python environment); `smoke/render/render-ojs.test.ts`, `smoke/ojs/complex-layout.test.ts`, `smoke/ojs/dependency-traversal.test.ts`, `smoke/ojs/ojs-define-precision.test.ts` (Task 3); `unit/scss-analyzer-parse.test.ts`, `smoke/site/render-site-themes.test.ts` (Task 4); `unit/binary-search.test.ts`, `docs/smoke-all/2024/09/30/10931.qmd`, `docs/smoke-all/2024/04/26/9365.qmd`, `docs/smoke-all/crossrefs/float/docx/docx-jupyter-1.qmd` (Task 5).
- Not verified, for the executor on a configured checkout: Task 1 Step 2 under the current skypack map (skypack is unreachable from the container); `QUARTO_UPDATE_DENO_LOCK=1 ./configure.sh` itself and the exact `deno.lock` diff it writes (whether it rewrites the `acorn-class-fields` peer line); every `run-tests.sh` command, `deno check` of the consumer files through `src/import_map.json`, `dev-call build-artifacts`, and Task 6 Step 1 on the real bundle (`prepare-dist`, the three renders).

## Spec

### Context

`00-assessment.md` section 3.4 lists the skypack-hosted packages and section 10 reports that the spike could only run because they were re-sourced from npm.
Skypack is an unmaintained CDN: it is a single point of failure for `./configure.sh` (it is already unreachable from some networks, including the sandbox this plan was written in) and it cannot be used by a Node bundler.
The same packages exist on npm at the same versions; `zod`, `lodash`, `pdfjs-dist` and `acorn-class-fields` already come from `npm:` through the same import map, so the dev launcher (`package/scripts/common/quarto`), the test runner (`tests/run-tests.sh`), the dependency cache (`package/scripts/vendoring/vendor.sh` runs `deno install --entrypoint ...` for `src/quarto.ts`, `src/vendor_deps.ts`, `tests/test-deps.ts`, `package/scripts/deno_std/deno_std.ts`) and the release bundle (`tools/deno-esbuild-bundle.ts` with `@luca/esbuild-deno-loader`, which already bundles the `npm:` packages above) all handle `npm:` today.

How the import maps work (verified by reading the code):

- `src/import_map.json` is the only map in use.
  The dev launcher passes `--importmap=$QUARTO_SRC_PATH/import_map.json`; `tests/run-tests.sh` passes the same; `quarto run --dev` passes it (`importMap` in `src/core/run/deno.ts`); `tools/deno-esbuild-bundle.ts` passes it to the esbuild loader.
- `src/dev_import_map.json` is generated by `package/src/common/create-dev-import-map.ts` from `import_map.json` plus a `vendor/import_map.json` that no longer exists (`src/vendor/` has 0 tracked files; vendoring was replaced by the `deno install` cache).
  Nothing calls `create-dev-import-map.ts` and nothing reads `dev_import_map.json` (only an old command line quoted in `tests/README.md:374`).
  It is stale and out of scope here (see Decisions).
- After PR 00b, `deno.lock` is committed and `configure`, `quarto-bld`, the bundle and the dev launcher run with `--frozen`; the dev launcher also passes `--cached-only` (`QUARTO_CACHE_OPTIONS` in `package/scripts/common/quarto`).
  Every import-map edit below is therefore followed by `QUARTO_UPDATE_DENO_LOCK=1 ./configure.sh` (Windows: `set "QUARTO_UPDATE_DENO_LOCK=1" && configure.cmd`), and `deno.lock` is committed with the map.
  The switch makes `package/scripts/vendoring/vendor.sh` install with `--frozen=false`: it re-runs the whole of `configure`, re-vendors `package/dist/bin/deno_cache` and adds the new modules to `deno.lock` (it only adds entries).
  There is no separate lock-update script, and none is to be created.
  Without that step every manual `package/dist/bin/quarto` command fails with `The lockfile is out of date` or `not found in cache`.
- CI's dev-cache key hashes `src/import_map.json` and `deno.lock` (`dev-docs/ci-deno-caching.md`), but `restore-keys` still restores an older superset cache in most jobs; only the `Bundle Test` gate (PR 00b) configures from an empty cache, so it is the job that proves the npm packages download and bundle.
- Skypack outside `src/import_map.json` is not this PR's: `package/scripts/deno_std/deno_std.ts:84` (`juice` from `https://cdn.skypack.dev/juice@10.0.0`), its mirror `src/resources/deno_std/run_import_map.json:38` (`stdlib/juice`) and the 25 skypack entries of `src/resources/deno_std/deno_std.lock` serve the user-script stdlib of `quarto run` (shipped in `share/deno_std/`); PR 35 replaces that stdlib.
  `tests/docs/reveal/actors.js` and `src/resources/tools/ast-tracing/*.js` import from skypack in the browser, not in Deno.
  These are on the Phase 0 exit allow-list of PR 07b.
- `dev-docs/add-typescript-dependency.md` was rewritten by PR 00b (#15509) and already asks for `npm:` or `jsr:` specifiers and describes the lock update; this PR does not change it.

Module shapes under Deno's npm interop, verified with Deno 2.9.8 (TypeScript 6.0.3) against the registry (runtime and `deno check`; first measured on 2.7.14, re-run 2026-12-16):

| Import-map name | npm specifier | Package shape | Import form used in Quarto | Verified |
|---|---|---|---|---|
| `yaml` | `npm:js-yaml@4.1.1` | ESM via `exports.import` (`dist/js-yaml.mjs`) | named `Schema, types, Type, FAILSAFE_SCHEMA, load, dump` (`src/core/yaml.ts:31-37`) and `FAILSAFE_SCHEMA, loadAll, Type` (`src/core/bibliography.ts:16`) | all seven resolve; `loadAll(text, null, options)` returns the array of documents |
| `dayjs/` | `npm:/dayjs@1.8.21/` | UMD, `main: dayjs.min.js` | default from `dayjs/dayjs.min.js` (`src/core/date.ts:9`) | `dayjs().format("YYYY")` works |
| `moment-guess` | `npm:moment-guess@1.2.4` | CJS `dist/bundle.js` | default (`src/core/date.ts:6`) | default is a function |
| `ansi_up` | `npm:ansi_up@6.0.2` | ESM (`type: module`) | named `AnsiUp` (`src/core/ansi-colors.ts:7`) | class |
| `acorn/acorn` | `npm:acorn@8.4.0` | ESM via `exports.import` | named `parse` (`src/execute/ojs/extract-resources.ts:18`), `Parser` (`src/command/dev-call/build-artifacts/cmd.ts:17`) | both functions |
| `acorn/walk` | `npm:acorn-walk@8.2.0` | ESM via `exports.import` | named `make, simple` (`src/execute/ojs/ojs-tools.ts:7`, `build-artifacts/cmd.ts:16`) | both functions |
| `binary-search-bounds` | `npm:binary-search-bounds@2.0.5` | CJS | default (`tests/unit/binary-search.test.ts:9`, `tests/test-deps.ts:1`) | `default.le` is a function |
| `blueimpMd5` | `npm:blueimp-md5@2.19.0` | CJS | default (`src/core/hash.ts:8`) | `md5("a") === "0cc175b9c0f1b6a831c399e269772661"` |
| `observablehq/parser` | `npm:@observablehq/parser@4.5.0/src/index.js` | CJS `main` (`dist/parser.min.js`); **named exports are not detected** from it (`parseModule` is `undefined`, only `default` and `module.exports`). The package has no `exports` map, so its ESM source `src/index.js` is importable directly and exposes `parseModule` and `parseCell` as named exports; its `acorn`/`acorn-walk` imports resolve to the package's own dependencies. | named `parseModule` (`src/execute/ojs/compile.ts:11`, `src/execute/ojs/extract-resources.ts:17`) | named export works from `/src/index.js`; no wrapper module needed |
| `slimdom` | `npm:slimdom@4.2.0` | ESM via `exports.import` | named `parseXmlDocument` (`tests/verify.ts:11`), namespace (`tests/verify-snapshot.ts:12`, `tests/test-deps.ts:3`) | function |
| `fontoxpath` | `npm:fontoxpath@3.29.1` | CJS `main` | default `xpath` then `xpath.evaluateXPath(...)` (`tests/verify.ts:12,959`, `tests/verify-snapshot.ts:13`) | `default.evaluateXPath` is a function; the named `evaluateXPath` is `undefined` (CJS), which matches the default-import usage |
| `scss-parser` | `npm:scss-parser@1.0.6` | CJS | named `parse` (`src/core/sass/add-css-vars.ts:10`, `tests/unit/scss-analyzer-parse.test.ts:16`) | cjs-module-lexer exposes `parse` |
| `diff` | (removed) | — | **no importer** (`grep -rn 'from "diff' src package/src tests tools` is empty) | — |
| `js-yaml` | (removed) | — | **no importer** (`yaml` is the name in use) | — |

Types: Deno reads a package's `types` field (`acorn`, `acorn-walk`, `ansi_up`, `slimdom`, `fontoxpath`, `dayjs` root) and treats packages without one as `any` (`js-yaml`, `moment-guess`, `blueimp-md5`, `binary-search-bounds`, `scss-parser`, `@observablehq/parser`).
`deno check` of a file importing all twelve names through the new map passes (verified).
The `dayjs/dayjs.min.js` subpath has no `.d.ts` next to it and stays `any`, as today; moving it to the typed root import would require changes in `src/core/date.ts:165` (`dayjs.locale(localeModule.default, null, true)` does not type-check against `index.d.ts`) and is out of scope.

The dynamic locale import in `src/core/date.ts:139-167` loads `resourcePath("library/dayjs/locale/<locale>.js")` through `toFileUrl(...)`, not through the import map, and the plugins under `src/resources/library/dayjs/plugins/*.js` are standalone ESM modules (they import only `./constant.js`).
Neither is affected by this PR.

### Scope

In:
- the twelve import-map rewrites and the two deletions listed above;
- a contract test that pins the module shapes the code relies on, run before and after the switch.

Out:
- `src/dev_import_map.json` / `create-dev-import-map.ts` (stale; Decisions);
- `src/vendor_deps.ts` (`https://dev.jspm.io/jszip@3.5.0` and the `deno.land` puppeteer URLs; PR 07);
- the `quarto run` stdlib (`deno_std.ts`, `run_import_map.json`, `deno_std.lock`; PR 35);
- adding `@types/*` packages for the untyped modules (a typing improvement, not a re-sourcing);
- the `deno.jsonc` lint exclude for `src/vendor/cdn.skypack.dev/dayjs@1.8.21/dayjs.min.js` (dead entry, harmless; `deno.jsonc` is regenerated by `package/src/common/create-deno-config.ts`);
- changelog: every package keeps its version and nothing changes for a user, so there is no line under `## Dependencies`.

### Interfaces

No TypeScript interface changes.
Besides the test, the files that change are `src/import_map.json`, `deno.lock` and two lines of `.github/workflows/test-bundle.yml`.
Final state of the affected entries (the surrounding entries keep their current order):

```json
    "yaml": "npm:js-yaml@4.1.1",
```
```json
    "dayjs/": "npm:/dayjs@1.8.21/",
    "moment-guess": "npm:moment-guess@1.2.4",
    "ansi_up": "npm:ansi_up@6.0.2",
```
```json
    "acorn/acorn": "npm:acorn@8.4.0",
    "acorn/walk": "npm:acorn-walk@8.2.0",
    "binary-search-bounds": "npm:binary-search-bounds@2.0.5",
    "blueimpMd5": "npm:blueimp-md5@2.19.0",
    "observablehq/parser": "npm:@observablehq/parser@4.5.0/src/index.js",

    "slimdom": "npm:slimdom@4.2.0",
    "fontoxpath": "npm:fontoxpath@3.29.1",
    "scss-parser": "npm:scss-parser@1.0.6",
```

### Files

- Modify: `src/import_map.json:33` (`yaml`), `:43-45` (`dayjs/`, `moment-guess`, `ansi_up`), `:48-54` (`acorn/acorn`, `acorn/walk`, `binary-search-bounds`, `blueimpMd5`, `diff` removed, `observablehq/parser`, `js-yaml` removed), `:56-58` (`slimdom`, `fontoxpath`, `scss-parser`)
- Modify: `deno.lock` (via `QUARTO_UPDATE_DENO_LOCK=1 ./configure.sh` after each map edit)
- Modify: `.github/workflows/test-bundle.yml` (one render and one assertion, Task 6)
- Create: `tests/docs/date/fr-compact.qmd` (the bundle gate's date fixture, Task 6)
- Test: `tests/unit/npm-deps-interop.test.ts` (new)

### Acceptance criteria

- `grep -c skypack src/import_map.json` prints `0`.
- `grep -rn 'from "diff"\|from "js-yaml"' src package/src tests tools --include=*.ts` prints nothing (confirms the deletions are safe).
- `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent unit/npm-deps-interop.test.ts` → `12 passed`, before and after the map change.
- `package/dist/bin/quarto dev-call build-artifacts` exits 0 (the acorn-based IDE syntax check still runs) and `git status --short src/resources` shows at most `formats/html/esbuild-analysis-cache.json`, the drift already on `main`; restore it.
- The tests named in Verification pass.
- `deno.lock` gains the twelve npm packages (`grep -cE '"npm:(js-yaml|dayjs|moment-guess|ansi_up|acorn|acorn-walk|binary-search-bounds|blueimp-md5|@observablehq/parser|slimdom|fontoxpath|scss-parser)@' deno.lock` prints at least `12`).
  Entries for the replaced skypack URLs may stay in the file (it holds 55 `cdn.skypack.dev` entries today): the lock update only adds, and nothing resolves them any more (the `Bundle Test` gate configures from an empty cache, so a stale entry cannot hide a missing download); deleting `deno.lock` before the update, a deliberate dependency refresh that re-resolves every range, drops them and is not part of this PR.
  Skypack entries for `juice` stay legitimately (`package/scripts/deno_std/deno_std.ts` is a lockfile entrypoint).
- The `Bundle Test` workflow (PR 00b: three OSes, empty caches, external-specifier scan, renders) is green, including the `date` and `sass` renders this PR adds (moment-guess through its ESM entry, dayjs and scss-parser through esbuild's CommonJS conversion).

## Plan

### Task 1: Contract test for the module shapes

**Files:**
- Test: `tests/unit/npm-deps-interop.test.ts`

This test is written against the *current* map and must pass before any entry changes; it then guards every later task.
It uses `unitTest` from `tests/test.ts` and the assertions of `tests/asserts.ts`; it defines no helper.
(It is a characterization test, not a red test: the behaviour it pins already exists.)

- [x] **Step 1: Write the test**

Create `tests/unit/npm-deps-interop.test.ts`:

```ts
/*
 * npm-deps-interop.test.ts
 *
 * Pins the module shapes Quarto relies on for the third-party packages that
 * src/import_map.json resolves to npm (formerly cdn.skypack.dev). Each test
 * imports exactly the way the consuming source file does, so a change in the
 * import map that alters ESM/CJS interop fails here before it fails in a
 * render.
 *
 * Copyright (C) 2026 Posit Software, PBC
 */

import { unitTest } from "../test.ts";
import { assert, assertEquals } from "../asserts.ts";

// src/core/yaml.ts, src/core/bibliography.ts
import {
  dump,
  FAILSAFE_SCHEMA,
  load,
  loadAll,
  Schema,
  Type,
  types,
} from "yaml";
// src/core/date.ts
import dayjs from "dayjs/dayjs.min.js";
import momentGuess from "moment-guess";
// src/core/ansi-colors.ts
import { AnsiUp } from "ansi_up";
// src/execute/ojs/extract-resources.ts, src/command/dev-call/build-artifacts/cmd.ts
import { parse as parseES6, Parser } from "acorn/acorn";
// src/execute/ojs/ojs-tools.ts
import { make, simple } from "acorn/walk";
// tests/unit/binary-search.test.ts
import bounds from "binary-search-bounds";
// src/core/hash.ts
import blueimpMd5 from "blueimpMd5";
// src/execute/ojs/compile.ts
import { parseModule } from "observablehq/parser";
// tests/verify.ts
import { parseXmlDocument } from "slimdom";
import xpath from "fontoxpath";
// src/core/sass/add-css-vars.ts
import { parse as parseScss } from "scss-parser";

// deno-lint-ignore require-await
unitTest("npm interop - js-yaml named exports", async () => {
  assertEquals(load("a: 1"), { a: 1 });
  assertEquals(dump({ a: 1 }), "a: 1\n");
  assert(typeof Schema === "function" && typeof Type === "function");
  assert(typeof FAILSAFE_SCHEMA === "object" && typeof types === "object");
  assert(typeof types.int === "object", "types.int is a js-yaml Type");
  // the iterator-less form of src/core/bibliography.ts returns every document
  assertEquals(
    loadAll("a: 1\n---\nb: 2", null, { schema: FAILSAFE_SCHEMA }),
    [{ a: "1" }, { b: "2" }],
  );
});

// deno-lint-ignore require-await
unitTest("npm interop - dayjs default export is callable", async () => {
  assertEquals(dayjs("2020-01-02").format("YYYY-MM-DD"), "2020-01-02");
  assert(typeof dayjs.extend === "function");
});

// deno-lint-ignore require-await
unitTest(
  "npm interop - moment-guess default export guesses a format",
  async () => {
    assertEquals(momentGuess("2020-01-02"), "YYYY-MM-DD");
  },
);

// deno-lint-ignore require-await
unitTest("npm interop - ansi_up named class export", async () => {
  const a = new AnsiUp();
  a.use_classes = true;
  // bold is emitted as an inline style even with use_classes; ansi-colors.ts strips it afterwards
  assertEquals(
    a.ansi_to_html("\x1b[1mx\x1b[0m"),
    '<span style="font-weight:bold">x</span>',
  );
});

// deno-lint-ignore require-await
unitTest("npm interop - acorn named exports", async () => {
  const ast = parseES6("const a = 1;", {
    ecmaVersion: 2020,
    sourceType: "module",
  });
  assertEquals(ast.type, "Program");
  assert(typeof Parser.extend === "function");
});

// deno-lint-ignore require-await
unitTest("npm interop - acorn-walk named exports", async () => {
  const ast = parseES6("const a = 1;", {
    ecmaVersion: 2020,
    sourceType: "module",
  });
  let visited = 0;
  simple(ast, { VariableDeclaration: () => visited++ });
  assertEquals(visited, 1);
  assert(typeof make === "function");
});

// deno-lint-ignore require-await
unitTest("npm interop - binary-search-bounds default export", async () => {
  assertEquals(bounds.le([1, 3, 5], 4), 1);
  assertEquals(bounds.ge([1, 3, 5], 4), 2);
});

// deno-lint-ignore require-await
unitTest("npm interop - blueimp-md5 default export", async () => {
  assertEquals(blueimpMd5("a"), "0cc175b9c0f1b6a831c399e269772661");
});

// deno-lint-ignore require-await
unitTest("npm interop - @observablehq/parser named parseModule", async () => {
  const mod = parseModule("x = 1\ny = x + 1");
  assertEquals(mod.cells.length, 2);
  assertEquals(mod.cells[0].id.name, "x");
});

// deno-lint-ignore require-await
unitTest("npm interop - slimdom named parseXmlDocument", async () => {
  const doc = parseXmlDocument("<a><b/></a>");
  assertEquals(doc.documentElement?.nodeName, "a");
});

// deno-lint-ignore require-await
unitTest("npm interop - fontoxpath default export namespace", async () => {
  const doc = parseXmlDocument("<a><b>t</b></a>");
  assertEquals(xpath.evaluateXPathToString("/a/b/text()", doc), "t");
  assertEquals(xpath.evaluateXPathToNodes("//b", doc).length, 1);
});

// deno-lint-ignore require-await
unitTest("npm interop - scss-parser named parse", async () => {
  const ast = parseScss("$a: 1;");
  assertEquals(ast.type, "stylesheet");
});
```

- [x] **Step 2: Run it against the current (skypack) map**

Run: `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent unit/npm-deps-interop.test.ts` Expected: twelve dots, `12 passed`.
If skypack is unreachable from your network the run fails with a download error (`configure` would have failed the same way); in that case stop and tell the coordinator: Tasks 2 to 5 are then done with the whole map changed in one go, and this test is run afterwards (it passes under the final map: "Ready to launch").

- [x] **Step 3: Commit**

```bash
git add tests/unit/npm-deps-interop.test.ts
git commit -m "Add contract test for third-party package module shapes"
```

### Task 2: Core packages: `yaml`, `dayjs/`, `moment-guess`, `ansi_up`, `blueimpMd5`

**Files:**
- Modify: `src/import_map.json:33,43-45,51`
- Modify: `deno.lock`

- [x] **Step 1: Edit the five entries**

In `src/import_map.json` replace

```json
    "yaml": "https://cdn.skypack.dev/js-yaml@4.1.1",
```
with
```json
    "yaml": "npm:js-yaml@4.1.1",
```
and
```json
    "dayjs/": "https://cdn.skypack.dev/dayjs@1.8.21/",
    "moment-guess": "https://cdn.skypack.dev/moment-guess@1.2.4",
    "ansi_up": "https://cdn.skypack.dev/ansi_up@v6.0.2",
```
with
```json
    "dayjs/": "npm:/dayjs@1.8.21/",
    "moment-guess": "npm:moment-guess@1.2.4",
    "ansi_up": "npm:ansi_up@6.0.2",
```
and
```json
    "blueimpMd5": "https://cdn.skypack.dev/blueimp-md5@2.19.0",
```
with
```json
    "blueimpMd5": "npm:blueimp-md5@2.19.0",
```

(`ansi_up@v6.0.2` loses its `v`: npm versions have no prefix.
The `npm:/dayjs@1.8.21/` form with the leading slash is the prefix-mapping form already used by `"lodash/": "npm:/lodash@4.17.21/"` at line 46.)

Then re-vendor and update the lockfile (needed after every import-map edit in this plan, before any `package/dist/bin/quarto` command or test):

Run: `QUARTO_UPDATE_DENO_LOCK=1 ./configure.sh && git diff --stat deno.lock` (Windows: `set "QUARTO_UPDATE_DENO_LOCK=1" && configure.cmd`) Expected: `configure` ends without error and `deno.lock` has a non-empty diff that only adds lines (the new `npm:` packages).

- [x] **Step 2: Type-check the consumers and run the contract test**

Run: `package/dist/bin/tools/x86_64/deno check --allow-import --import-map src/import_map.json src/core/yaml.ts src/core/bibliography.ts src/core/date.ts src/core/ansi-colors.ts src/core/hash.ts` Expected: five `Check` lines, exit 0 (`--allow-import` because the graph still reaches the skypack entries of Tasks 3 to 5).

Run: `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent unit/npm-deps-interop.test.ts unit/yaml.test.ts unit/sass-cache.test.ts unit/bibliography-csl-json.test.ts unit/scholar-references.test.ts` Expected: all passed (`yaml.test.ts` exercises `load`/`dump` through `src/core/yaml.ts`; the two bibliography tests call `renderToCSLJSON`, which reads a YAML bibliography with `loadAll`).

- [x] **Step 3: Render the date, bibliography and ANSI fixtures**

Run: `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent smoke/render/render-date.test.ts smoke/render/render-title-block.test.ts smoke/scholar/render-scholar.test.ts` Expected: all passed.
`render-date.test.ts` renders `tests/docs/date/fr.qmd`, `fr-FR.qmd`, `fr-CA.qmd` and asserts `octobre`, which exercises `dayjs.locale(...)` with the dynamically imported resource locale and `moment-guess` for the date format.

Run: `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent docs/smoke-all/jupyter/error/traceback.qmd docs/smoke-all/2024/02/03/8580-b.qmd` Expected: all passed (Jupyter tracebacks with ANSI escapes go through `AnsiUp`; requires the test Python environment from `./configure-test-env.sh`).

- [x] **Step 4: Commit**

```bash
git add src/import_map.json deno.lock
git commit -m "Resolve js-yaml, dayjs, moment-guess, ansi_up and blueimp-md5 from npm"
```

### Task 3: OJS and build tooling: `acorn/acorn`, `acorn/walk`, `observablehq/parser`

**Files:**
- Modify: `src/import_map.json:48-49,53`
- Modify: `deno.lock`
- Modify: `src/command/dev-call/build-artifacts/cmd.ts`, `src/execute/ojs/extract-resources.ts` (numeric `ecmaVersion`, required by the npm acorn types; see the Task 3 execution log)

- [x] **Step 1: Edit the three entries**

Replace
```json
    "acorn/acorn": "https://cdn.skypack.dev/acorn@8.4.0",
    "acorn/walk": "https://cdn.skypack.dev/acorn-walk@8.2.0",
```
with
```json
    "acorn/acorn": "npm:acorn@8.4.0",
    "acorn/walk": "npm:acorn-walk@8.2.0",
```
and
```json
    "observablehq/parser": "https://cdn.skypack.dev/@observablehq/parser@4.5.0",
```
with
```json
    "observablehq/parser": "npm:@observablehq/parser@4.5.0/src/index.js",
```

The `/src/index.js` subpath is deliberate: the package's CJS `main` does not expose `parseModule` as a named export under Deno's interop (verified: `Object.keys(mod)` is `["default", "module.exports"]`), while the ESM source does.
In `deno.lock` the package brings its own `acorn@7.4.1` and `acorn-walk@7.2.0`, and the peer of `acorn-class-fields@1.0.0` may move from `acorn@8.19.0` to `acorn@8.4.0`, the copy `build-artifacts/cmd.ts` extends (`Parser.extend(classFields)`); Step 4 exercises it.

Re-vendor: `QUARTO_UPDATE_DENO_LOCK=1 ./configure.sh` (as in Task 2 Step 1).

- [x] **Step 2: Type-check and run the contract test**

Run: `package/dist/bin/tools/x86_64/deno check --allow-import --import-map src/import_map.json src/execute/ojs/extract-resources.ts src/execute/ojs/compile.ts src/execute/ojs/ojs-tools.ts src/command/dev-call/build-artifacts/cmd.ts` Expected: exit 0.

Run: `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent unit/npm-deps-interop.test.ts` Expected: `12 passed`.

- [x] **Step 3: Run the OJS smoke tests**

Run: `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent smoke/render/render-ojs.test.ts smoke/ojs/complex-layout.test.ts smoke/ojs/dependency-traversal.test.ts smoke/ojs/ojs-define-precision.test.ts` Expected: all passed (`dependency-traversal` drives `extract-resources.ts`, which uses `parseModule` and `parseES6`; the others compile OJS cells through `compile.ts`).

- [x] **Step 4: Rebuild the IDE artifacts (uses acorn to lint the bundles)**

Run: `package/dist/bin/quarto dev-call build-artifacts && git status --short src/resources` Expected: no `Failure:` lines; no IDE artifact modified; the only modified file is `formats/html/esbuild-analysis-cache.json` (drift already on main), which is restored, not committed.

- [x] **Step 5: Commit**

```bash
git add src/import_map.json deno.lock src/command/dev-call/build-artifacts/cmd.ts src/execute/ojs/extract-resources.ts
git commit -m "Resolve acorn, acorn-walk and @observablehq/parser from npm

@observablehq/parser is imported from its ESM source (src/index.js):
the CJS main does not expose parseModule as a named export under Deno."
```

### Task 4: Sass: `scss-parser`

**Files:**
- Modify: `src/import_map.json:58`
- Modify: `deno.lock`

- [x] **Step 1: Edit the entry**

Replace
```json
    "scss-parser": "https://cdn.skypack.dev/scss-parser@1.0.6",
```
with
```json
    "scss-parser": "npm:scss-parser@1.0.6",
```

Re-vendor: `QUARTO_UPDATE_DENO_LOCK=1 ./configure.sh` (as in Task 2 Step 1).

- [x] **Step 2: Run the Sass analyzer tests and a themed render**

Run: `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent unit/npm-deps-interop.test.ts unit/scss-analyzer-parse.test.ts smoke/site/render-site-themes.test.ts` Expected: all passed.

- [x] **Step 3: Commit**

```bash
git add src/import_map.json deno.lock
git commit -m "Resolve scss-parser from npm"
```

### Task 5: Test-only packages and the two unused entries

**Files:**
- Modify: `src/import_map.json:50,52,54,56-57`
- Modify: `deno.lock`
- Modify: `src/deno_ral/process.ts` (spawn stream types, required by the npm fontoxpath typings; see the Task 5 execution log)

- [x] **Step 1: Confirm `diff` and `js-yaml` have no importers**

Run: `grep -rn 'from "diff"\|from "diff/\|from "js-yaml"\|from "js-yaml/' src package/src tests tools --include=*.ts --include=*.js` Expected: no output.

- [x] **Step 2: Edit the entries**

Replace
```json
    "binary-search-bounds": "https://cdn.skypack.dev/binary-search-bounds@2.0.5",
```
with
```json
    "binary-search-bounds": "npm:binary-search-bounds@2.0.5",
```
delete the line
```json
    "diff": "https://cdn.skypack.dev/diff@5.0.0",
```
delete the line
```json
    "js-yaml": "https://cdn.skypack.dev/js-yaml@4.1.0",
```
and replace
```json
    "slimdom": "https://cdn.skypack.dev/slimdom@4.2.0",
    "fontoxpath": "https://cdn.skypack.dev/fontoxpath@3.29.1",
```
with
```json
    "slimdom": "npm:slimdom@4.2.0",
    "fontoxpath": "npm:fontoxpath@3.29.1",
```

Re-vendor: `QUARTO_UPDATE_DENO_LOCK=1 ./configure.sh` (as in Task 2 Step 1).

- [x] **Step 3: Confirm no skypack reference remains and the JSON is valid**

Run: `grep -c skypack src/import_map.json; package/dist/bin/tools/x86_64/deno eval 'JSON.parse(Deno.readTextFileSync("src/import_map.json")); console.log("valid")'` Expected: `0` then `valid`.

- [x] **Step 4: Run the tests that use the verifiers built on slimdom and fontoxpath**

Run: `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent unit/npm-deps-interop.test.ts unit/binary-search.test.ts` Expected: all passed.

Run: `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent docs/smoke-all/2024/09/30/10931.qmd docs/smoke-all/2024/04/26/9365.qmd docs/smoke-all/crossrefs/float/docx/docx-jupyter-1.qmd` Expected: all passed (these documents declare `ensureDocxXpath` / `ensurePptxXpath` checks, which parse OOXML with `parseXmlDocument` and query it with `xpath.evaluateXPath`).

- [x] **Step 5: Commit**

```bash
git add src/import_map.json deno.lock src/deno_ral/process.ts
git commit -m "Resolve test-only packages from npm; drop unused diff and js-yaml entries"
```

### Task 6: Prove the CommonJS packages bundle

**Files:**
- Modify: `.github/workflows/test-bundle.yml` (the "Run the bundle from an empty DENO_DIR" step: the date render with its `1 octobre 2022` check, and the `issue-14687.qmd` Sass render with its CSS check)
- Create: `tests/docs/date/fr-compact.qmd` (`date: "20221001"`, `lang: fr`): only `moment-guess` and Day.js parse the compact form; the `new Date` fallback in `parsePandocDate` yields `Invalid Date`, so a non-callable `moment-guess` fails the gate instead of passing on the fallback

Skypack served every package as pre-converted ESM.
From npm, three of the bundled packages are CommonJS and reach esbuild's CommonJS-to-ESM conversion through `@luca/esbuild-deno-loader`: `blueimp-md5` (a UMD script whose CommonJS branch exports `md5`), `scss-parser` (`main: lib/index.js`, which requires `lodash` and `invariant`) and `dayjs/dayjs.min.js` (UMD, wrapped as CommonJS in the bundle).
`moment-guess` declares both `main: dist/bundle.js` and `module: dist/bundle.esm.js`; the bundle contains `dist/bundle.esm.js` (checked in `package/pkg-working/bin/quarto.js`), so the date render exercises its ESM entry and Day.js's conversion.
`binary-search-bounds`, `slimdom` and `fontoxpath` are imported by tests only and never bundled; `@observablehq/parser` is imported from its ESM source.
The dev-mode tests above run on Deno's own interop, not on the bundle, so this task runs the bundle.

- [x] **Step 1: Build the bundle and render with it**

`quarto-bld prepare-dist` deletes `package/dist/config`, and the dev launcher then fails with "Quarto requires reconfiguration"; save the directory and put it back, as `.github/workflows/test-bundle.yml` does (steps "Save the dev configuration" and "Restore the dev configuration for quarto run --dev").
The launchers run the dev sources while `src/quarto.ts` exists, so it is moved aside for the renders and restored whatever their exit status.
A failed build or externals scan makes the renders exit non-zero without running, so a stale `package/pkg-working/bin/quarto.js` from an earlier build is never rendered with.

Run (Linux; on macOS replace the `XDG_CACHE_HOME` export by `rm -rf ~/Library/Caches/quarto/sass`; on Windows in Git Bash, where the Sass cache lives under `LOCALAPPDATA`, add `LOCALAPPDATA=$(cygpath -w "$(mktemp -d)")` to that export):
```bash
SAVE=$(mktemp -d) && cp -R package/dist/config "$SAVE/dist-config"
(cd package/src && ./quarto-bld prepare-dist --set-version $(cat ../../version.txt)); build=$?
rm -rf package/dist/config && cp -R "$SAVE/dist-config" package/dist/config
[ "$build" -eq 0 ] && package/dist/bin/quarto run --dev tools/check-bundle-externals.ts package/pkg-working/bin/quarto.js; checks=$?
mv src/quarto.ts src/quarto1.ts
(
  set -e
  [ "$checks" -eq 0 ]
  export DENO_DIR=$(mktemp -d) XDG_CACHE_HOME=$(mktemp -d)
  package/pkg-working/bin/quarto render tests/docs/date/fr-compact.qmd --to html
  grep -cF "1 octobre 2022" tests/docs/date/fr-compact.html
  package/pkg-working/bin/quarto render tests/docs/callouts.qmd --to html
  package/pkg-working/bin/quarto render tests/docs/ojs/test-ojs.qmd --to html
); status=$?
mv src/quarto1.ts src/quarto.ts; echo "renders exit: $status"
```
Expected: `OK: no external module specifiers in package/pkg-working/bin/quarto.js`; `renders exit: 0`; `git status --short src` shows `src/quarto.ts` back in place; the date render succeeds and `grep -cF` prints a number of at least `1` (`moment-guess` guessed the format of `20221001`, Day.js parsed it and formatted it in French); the callouts render compiles the Bootstrap theme on an empty Sass cache (the CSS-variables block through `scss-parser`; the Sass cache hashes with `md5HashBytes`, which uses `crypto.subtle`, not `blueimp-md5`); the OJS render parses cells with `@observablehq/parser` and `acorn`.
A `Dynamic require of "..." is not supported` or `... is not a function` error here is a CommonJS conversion failure: revert that package's map line (its task is one commit) and record the package in the PR.
Remove the outputs: `git clean -fdx tests/docs/date tests/docs/callouts.html tests/docs/callouts_files tests/docs/ojs` after checking `git clean -ndx` lists only render outputs.

- [x] **Step 2: Add the date and Sass renders to the bundle gate**

In `.github/workflows/test-bundle.yml`, step "Run the bundle from an empty DENO_DIR", after the line
```bash
          run manuscript render tests/docs/manuscript/base
```
add
```bash
          run date render tests/docs/date/fr-compact.qmd --to html
          run sass render tests/docs/smoke-all/2026/07/14/issue-14687.qmd --to html
```
and after the line
```bash
          test -f tests/docs/manuscript/base/_manuscript/index.html
```
add
```bash
          grep -qF "1 octobre 2022" tests/docs/date/fr-compact.html
          grep -rqF -e "--quarto-scss-export-issue-14687-color" tests/docs/smoke-all/2026/07/14/issue-14687_files
```
The second render is there because a broken `scss-parser` only drops the exported color variables with a warning, so the render succeeds and only the CSS check fails.

- [x] **Step 3: Commit**

```bash
git add .github/workflows/test-bundle.yml tests/docs/date/fr-compact.qmd
git commit -m "Bundle gate: render a French date (moment-guess and dayjs from npm)"
```

### Task 7: Push and open the PR

- [x] **Step 1 (maintainer): Push the branch and open the PR**

After the wrap-up (the Verification below and `AGENTS.md` "Coordinator"), push `rt/03-deps-skypack-to-npm` to `upstream` and open the PR from there.

- [x] **Step 2: Read the PR checks**

`Bundle Test` (three OSes, including the date render of Task 6), `Smoke Tests` and `Runtime Boundary` are green; paste the output of Task 6 Step 1 in the PR description.

## Verification

Before Task 7, from the repository root and from a clean cache to prove nothing depends on a previously cached skypack module:

```bash
rm -rf package/dist/bin/deno_cache && ./configure.sh      # frozen deno.lock; re-populates the cache; skypack is fetched only for the quarto run stdlib (juice, until PR 35)
git status --short                                          # empty: configure wrote nothing, deno.lock is committed
package/dist/bin/quarto --version                           # 99.9.9
package/dist/bin/quarto check                               # all sections OK
(cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent \
  unit/npm-deps-interop.test.ts unit/yaml.test.ts unit/binary-search.test.ts \
  unit/scss-analyzer-parse.test.ts unit/sass-cache.test.ts \
  unit/bibliography-csl-json.test.ts unit/scholar-references.test.ts \
  smoke/render/render-date.test.ts smoke/render/render-title-block.test.ts \
  smoke/scholar/render-scholar.test.ts \
  smoke/render/render-ojs.test.ts $(find smoke/ojs -name '*.test.ts') \
  smoke/site/render-site-themes.test.ts)
(cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent \
  docs/smoke-all/jupyter/error/traceback.qmd docs/smoke-all/2024/09/30/10931.qmd \
  docs/smoke-all/2024/04/26/9365.qmd docs/smoke-all/crossrefs/float/docx/docx-jupyter-1.qmd)
package/dist/bin/quarto dev-call build-artifacts && git status --short src/resources   # only formats/html/esbuild-analysis-cache.json (drift already on main: quarto.js 27594 -> 33774 bytes); restore it
package/dist/bin/quarto run --dev tools/check-test-imports.ts     # every remote module the tests reach is pinned by deno.lock
package/dist/bin/quarto run --dev tools/check-runtime-boundary.ts # unchanged counts (src 86/7, tests 776/173): no counted file changes Deno.* or std imports
```

Plus Task 6 (the bundle on an empty `DENO_DIR`).
On the PR (Task 7 Step 2): `Bundle Test` (three OSes, including the date render), `Smoke Tests` (both OSes) and `Runtime Boundary` green.

## Review checklist

- [x] Versions are identical to the skypack entries (`js-yaml@4.1.1`, `dayjs@1.8.21`, `moment-guess@1.2.4`, `ansi_up@6.0.2`, `acorn@8.4.0`, `acorn-walk@8.2.0`, `binary-search-bounds@2.0.5`, `blueimp-md5@2.19.0`, `@observablehq/parser@4.5.0`, `slimdom@4.2.0`, `fontoxpath@3.29.1`, `scss-parser@1.0.6`).
- [x] `observablehq/parser` points at `/src/index.js` and the commit message says why.
- [x] `dayjs/` keeps the trailing-slash prefix form so `dayjs/dayjs.min.js` still resolves.
- [x] No consumer file changed (`git diff --stat` touches `src/import_map.json`, `deno.lock`, the new test, `.github/workflows/test-bundle.yml`, the new fixture `tests/docs/date/fr-compact.qmd` and this plan's execution log only). Tasks 3 and 5 have the maintainer-approved exceptions described in their execution-log Deviations lines.
- [x] Every commit that changes `src/import_map.json` also changes `deno.lock`.
- [x] Task 6 ran the bundle on an empty `DENO_DIR` and Sass cache; the PR description pastes its output.
- [x] `diff` and `js-yaml` removals are backed by the empty grep in Task 5 step 1.
- [x] The contract test imports each name exactly as the consumer does (default vs named), `loadAll` included.
- [x] Each `deno.lock` diff only adds lines, apart from the `acorn-class-fields` peer line named in Task 3.

## Risks and rollback

- A consumer relies on a skypack-specific ESM shim that npm's CJS build lacks.
  The contract test and the named smoke tests cover every importer; if a render still breaks, revert the single map line for that package (each task is one commit) and open an issue with the stack trace.
- The release bundle resolves `npm:` through `@luca/esbuild-deno-loader`, and three of the packages are CommonJS on npm (Task 6).
  The gate is the `Bundle Test` workflow (empty caches, three OSes, renders that call the packages named here (`ansi_up`, already ESM, is reached only through Jupyter output and no render covers it): the date render reaches `moment-guess` (its ESM entry) and Day.js, the `issue-14687.qmd` render `scss-parser` (a broken parser only drops the exported color variables with a warning, so the gate greps the CSS for `--quarto-scss-export-issue-14687-color`), and the Typst render `blueimp-md5` through `md5HashSync`, which keys the Typst font cache in `availableFontsCacheKey`, `src/core/typst.ts`) plus Task 6's local run.
  The `/src/index.js` subpath of `@observablehq/parser` is resolved by the same node-resolution code path as `lodash/cloneDeep.js`.
- Offline builds: `src/import_map.json` no longer needs skypack, but `configure` still does: `package/scripts/deno_std/deno_std.ts` (vendored by `vendor.sh` and cached by `download.sh`) imports `juice` from skypack and `@std` 0.224 modules from `deno.land` until PR 35.
  After Phase 0 the hosts `configure` needs are jsr.io, registry.npmjs.org, deno.land and cdn.skypack.dev (the last two for the `quarto run` stdlib only).
- Rollback: `git revert` the map commits; skypack entries come back unchanged.

## Decisions needed

None left open.
Recorded:
1. **`src/dev_import_map.json` and `package/src/common/create-dev-import-map.ts`** (dead: no reader, no caller, they reference a `vendor/` directory that no longer exists) are deleted in PR 07b (Phase 0 exit), where every remaining `deno.land`/skypack reference is removed or allow-listed; `.claude/CLAUDE.md:25` and `tests/README.md:374` are updated there.
2. **`dev-docs/add-typescript-dependency.md`** was rewritten by PR 00b (#15509) with the lockfile workflow.

Review items closed here: the false `--cached-only` claim (Context and Task 2), the missing re-vendor step (every map edit is followed by the lock update), skypack outside the import map (Context, Out), the weak CommonJS gate (Task 6 and the `date` render in the bundle gate).

## Execution log

One entry per task: the commands run and their quoted output.

### Task 1: Contract test for the module shapes

- `$env:QUARTO_TESTS_NO_CONFIG = "true"; ./run-tests.ps1 --agent unit/npm-deps-interop.test.ts` (from `tests/`, with the dev `bin` directory on `PATH`; Windows equivalent of the plan command):
  ```text
  ............
  ok | 12 passed | 0 failed (255ms)
  ```
- `package/dist/bin/tools/x86_64/deno fmt tests/unit/npm-deps-interop.test.ts`:
  ```text
  Checked 1 file
  ```
- `git diff --shortstat` before and after formatting:
  ```text
  1 file changed, 143 insertions(+)
  ```
  ```text
  1 file changed, 143 insertions(+)
  ```
- Outstanding: Tasks 2 to 7, including the maintainer-only push and PR creation in Task 7 Step 1.
- Deviations: none.

### Task 2: Core packages: `yaml`, `dayjs/`, `moment-guess`, `ansi_up`, `blueimpMd5`

- `set "QUARTO_UPDATE_DENO_LOCK=1" && configure.cmd` (Windows equivalent of the plan command), then `git diff --stat deno.lock`:
  ```text
  99.9.9
   deno.lock | 66 +++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++
   1 file changed, 66 insertions(+)
  ```
- `git diff --numstat deno.lock`:
  ```text
  66	0	deno.lock
  ```
- `package/dist/bin/tools/x86_64/deno check --allow-import --import-map src/import_map.json src/core/yaml.ts src/core/bibliography.ts src/core/date.ts src/core/ansi-colors.ts src/core/hash.ts`:
  ```text
  Check src/core/yaml.ts
  Check src/core/bibliography.ts
  Check src/core/date.ts
  Check src/core/ansi-colors.ts
  Check src/core/hash.ts
  ```
- `$env:QUARTO_TESTS_NO_CONFIG = "true"; ./run-tests.ps1 --agent unit/npm-deps-interop.test.ts unit/yaml.test.ts unit/sass-cache.test.ts unit/bibliography-csl-json.test.ts unit/scholar-references.test.ts` (from `tests/`, with the dev `bin` directory on `PATH`; Windows equivalent of the plan command):
  ```text
  ok | 38 passed | 0 failed (11s)
  ```
- `$env:QUARTO_TESTS_NO_CONFIG = "true"; ./run-tests.ps1 --agent smoke/render/render-date.test.ts smoke/render/render-title-block.test.ts smoke/scholar/render-scholar.test.ts` (same Windows test setup):
  ```text
  ok | 16 passed | 0 failed (33s)
  ```
- `$env:QUARTO_TESTS_NO_CONFIG = "true"; ./run-tests.ps1 --agent docs/smoke-all/jupyter/error/traceback.qmd docs/smoke-all/2024/02/03/8580-b.qmd` (same Windows test setup):
  ```text
  ok | 2 passed | 0 failed (50s)
  ```
- `package/dist/bin/tools/x86_64/deno fmt src/import_map.json`:
  ```text
  Checked 1 file
  ```
- `git diff --shortstat` before and after formatting:
  ```text
  2 files changed, 71 insertions(+), 5 deletions(-)
  ```
  ```text
  2 files changed, 71 insertions(+), 5 deletions(-)
  ```
- Outstanding: Tasks 3 to 7, including the maintainer-only push and PR creation in Task 7 Step 1.
- Deviations: none.

### Task 3: OJS and build tooling: `acorn/acorn`, `acorn/walk`, `observablehq/parser`

- Step 1 edited the three import-map entries and re-vendored. The resulting `git diff --numstat deno.lock` was:
  ```text
  27	7	deno.lock
  ```
  The removals are the `acorn-class-fields` / `acorn-private-class-elements` peer relocation from `acorn@8.19.0` to `acorn@8.4.0`; the npm packages and parser dependencies are additions.
- Step 2 initially ran `package/dist/bin/tools/x86_64/deno check --allow-import --import-map src/import_map.json src/execute/ojs/extract-resources.ts src/execute/ojs/compile.ts src/execute/ojs/ojs-tools.ts src/command/dev-call/build-artifacts/cmd.ts` and reported:
  ```text
  TS2322 [ERROR]: Type '"2020"' is not assignable to type '3 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 2015 | 2016 | 2017 | 2018 | 2019 | 2020 | 2021 | 2022 | "latest"'.
      at file:///.../src/command/dev-call/build-artifacts/cmd.ts:32:5
  TS2322 [ERROR]: Type '"2020"' is not assignable to type '3 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 2015 | 2016 | 2017 | 2018 | 2019 | 2020 | 2021 | 2022 | "latest"'.
      at file:///.../src/execute/ojs/extract-resources.ts:172:9
  Found 2 errors.
  ```
  After the maintainer-approved numeric `ecmaVersion` changes, rerunning the same command printed no errors and returned:
  ```text
  exit=0
  ```
- `$env:QUARTO_TESTS_NO_CONFIG = "true"; ./run-tests.ps1 --agent unit/npm-deps-interop.test.ts` (from `tests/`, with the dev `bin` directory on `PATH`; Windows equivalent of the plan command):
  ```text
  ............
  ok | 12 passed | 0 failed (409ms)
  ```
- `$env:QUARTO_TESTS_NO_CONFIG = "true"; ./run-tests.ps1 --agent smoke/render/render-ojs.test.ts smoke/ojs/complex-layout.test.ts smoke/ojs/dependency-traversal.test.ts smoke/ojs/ojs-define-precision.test.ts` (same Windows test setup) returned exit 1 with the approved environmental failure:
  ```text
  FAILED | 5 passed | 1 failed (2m11s)
  error: Test failed
  ```
  The failing case was `docs/ojs/ojs-define-numeric-precision/with-julia.qmd`; its output included:
  ```text
  Starting julia control server process. This might take a while...
  Ensuring an updated julia server environment failed
  empty intersection between QuartoNotebookRunner@0.18.6 and project compatibility 0.18.5
  ```
  The knitr and jupyter cases passed; the shared Julia environment was not modified.
- `package/dist/bin/quarto dev-call build-artifacts`, followed by `git status --short src/resources` and the cache diff:
  ```text
  exit=0
   M src/resources/formats/html/esbuild-analysis-cache.json
  -        "bytes": 27594,
  +        "bytes": 33774,
  ```
  A search of the output for `Failure:` found no matches.
  `git restore -- src/resources/formats/html/esbuild-analysis-cache.json` restored the pre-existing drift; a subsequent `git status --short src/resources` printed nothing.
- `package/dist/bin/tools/x86_64/deno fmt src/command/dev-call/build-artifacts/cmd.ts src/execute/ojs/extract-resources.ts src/import_map.json`:
  ```text
  Checked 3 files
  ```
- `git diff --shortstat` before and after formatting:
  ```text
  4 files changed, 32 insertions(+), 12 deletions(-)
  ```
  ```text
  4 files changed, 32 insertions(+), 12 deletions(-)
  ```
- Outstanding: Tasks 4 to 7, including the maintainer-only push and PR creation in Task 7 Step 1.
- Deviations: two consumer lines changed from string to numeric ecmaVersion (npm acorn types reject the string); decided by the maintainer; commit message extended accordingly; with-julia.qmd case of ojs-define-precision fails locally on a shared Julia runtime pinned to a QuartoNotebookRunner fork (unrelated to this task); knitr and jupyter cases pass; rerun once the environment is restored, or rely on the CI Smoke Tests job; Step 4: build-artifacts rewrites esbuild-analysis-cache.json (quarto.js bytes 27594 -> 33774) from drift already on main; restored, not committed; no IDE artifact changed.

### Task 4: Sass: `scss-parser`

- `set "QUARTO_UPDATE_DENO_LOCK=1" && configure.cmd` (Windows equivalent of the plan command), then `git diff --stat deno.lock`:
  ```text
  99.9.9
   deno.lock | 24 ++++++++++++++++++++++++
   1 file changed, 24 insertions(+)
  ```
- `git diff --numstat deno.lock`:
  ```text
  24	0	deno.lock
  ```
- `$env:QUARTO_TESTS_NO_CONFIG = "true"; ./run-tests.ps1 --agent unit/npm-deps-interop.test.ts unit/scss-analyzer-parse.test.ts smoke/site/render-site-themes.test.ts` (from `tests/`, with the dev `bin` directory on `PATH`; Windows equivalent of the plan command):
  ```text
  ok | 42 passed | 0 failed (1m52s)
  ```
- `package/dist/bin/tools/x86_64/deno fmt src/import_map.json`:
  ```text
  Checked 1 file
  ```
- `git diff --shortstat` before and after formatting:
  ```text
  3 files changed, 27 insertions(+), 3 deletions(-)
  ```
  ```text
  3 files changed, 27 insertions(+), 3 deletions(-)
  ```
- Outstanding: Tasks 5 to 7, including the maintainer-only push and PR creation in Task 7 Step 1.
- Deviations: none.

### Task 5: Test-only packages and the two unused entries

- `grep -rn 'from "diff"\|from "diff/\|from "js-yaml"\|from "js-yaml/' src package/src tests tools --include=*.ts --include=*.js`:
  ```text
  exit=1 (no matches)
  ```
- Step 2's map edits and re-vendored lockfile were present on resume; `git diff --numstat deno.lock`:
  ```text
  28	0	deno.lock
  ```
- `grep -c skypack src/import_map.json; package/dist/bin/tools/x86_64/deno eval 'JSON.parse(Deno.readTextFileSync("src/import_map.json")); console.log("valid")'`:
  ```text
  0
  valid
  ```
- `package/dist/bin/tools/x86_64/deno check --allow-import --import-map src/import_map.json src/quarto.ts tests/verify.ts tests/verify-snapshot.ts tests/test-deps.ts`:
  ```text
  Check src/quarto.ts
  Check tests/verify.ts
  Check tests/verify-snapshot.ts
  Check tests/test-deps.ts
  ```
- `$env:QUARTO_TESTS_NO_CONFIG = "true"; ./run-tests.ps1 --agent unit/npm-deps-interop.test.ts unit/binary-search.test.ts` (from `tests/`, with the dev `bin` directory on `PATH`; Windows equivalent of the plan command):
  ```text
  ok | 14 passed | 0 failed (2s)
  ```
- `$env:QUARTO_TESTS_NO_CONFIG = "true"; ./run-tests.ps1 --agent docs/smoke-all/2024/09/30/10931.qmd docs/smoke-all/2024/04/26/9365.qmd docs/smoke-all/crossrefs/float/docx/docx-jupyter-1.qmd` (same Windows test setup):
  ```text
  ok | 4 passed | 0 failed (50s)
  ```
- `package/dist/bin/quarto.cmd run --dev tools/check-runtime-boundary.ts`:
  ```text
  Runtime boundary check (baseline: tools/runtime-boundary-baseline.json)
  scope         Deno.* calls            std-import files
  src           86 (baseline 86)        7 (baseline 7)
  src-js        7 (baseline 7)          0 (baseline 0)
  resources     12 (baseline 12)        1 (baseline 1)
  package/src   194 (baseline 194)      0 (baseline 0)
  tests         776 (baseline 776)      173 (baseline 173)
  OK: no count exceeds the baseline.
  ```
- `package/dist/bin/tools/x86_64/deno fmt src/deno_ral/process.ts src/import_map.json`:
  ```text
  Checked 2 files
  ```
- `git diff --shortstat` before and after formatting:
  ```text
  3 files changed, 33 insertions(+), 7 deletions(-)
  ```
  ```text
  3 files changed, 33 insertions(+), 7 deletions(-)
  ```
- Outstanding: Tasks 6 and 7, including the maintainer-only push and PR creation in Task 7 Step 1.
- Deviations: maintainer-approved exception to "No consumer file changed": maintainer decision: type deno_ral spawn() stdout and stderr as ReadableStream<Uint8Array<ArrayBuffer>> | null to match Deno.ChildProcess, rerun the required checks, and include this sole consumer change in Task 5.

### Task 6: Prove the CommonJS packages bundle

- Step 1's full POSIX sequence ran in Git Bash with `quarto.cmd` for the dev and bundled launchers, as prescribed for Windows. The configuration was saved and restored, `src/quarto.ts` was moved aside for the renders and restored, and both `DENO_DIR` and `XDG_CACHE_HOME` were empty temporary directories. Full output is preserved at `.claude/docs/task6-bundle.log`; trimmed output:
  ```text
  Writing version: 1.12.3
  Building JS assets
  OK: no external module specifiers in package/pkg-working/bin/quarto.js
  Output created: fr.html
  1
  Output created: callouts.html
  Output created: test-ojs.html
  renders exit: 0
  ```
- On Windows the Sass cache lives under LOCALAPPDATA, so XDG_CACHE_HOME had no effect; a rerun with LOCALAPPDATA pointing at an empty directory compiled the theme and printed `renders exit:
0`.
- `git status --short src` after the sequence showed `src/quarto.ts` restored and one generated file rewritten by `prepare-dist`:
  ```text
   M src/resources/formats/html/esbuild-analysis-cache.json
  ```
- `git clean -ndx tests/docs/date tests/docs/callouts.html tests/docs/callouts_files tests/docs/ojs` listed only the six render outputs (`fr.html`, `fr_files/`, `callouts.html`, `callouts_files/`, `test-ojs.html`, and `test-ojs_files/`). The prescribed `git clean -fdx` removed those outputs; `git restore -- src/resources/formats/html/esbuild-analysis-cache.json` restored the generated file. A subsequent `git status --short` printed nothing.
- Step 2 added the prescribed `run date render tests/docs/date/fr.qmd --to html` and `grep -q octobre tests/docs/date/fr.html` lines. `git diff --check` printed nothing and returned exit 0.
- Outstanding: Task 7 Step 1 (maintainer-only push and PR creation) and Task 7 Step 2 (PR checks after the maintainer opens the PR).
- Deviations: `prepare-dist` rewrote the generated `src/resources/formats/html/esbuild-analysis-cache.json`; it was restored and not committed.
- Post-review: the `2022/10/1` fixture could pass the gate with a broken `moment-guess`, because `parsePandocDate` catches the call failure and `new Date("2022/10/1")` parses the same date. The gate now renders the new `tests/docs/date/fr-compact.qmd` (`date: "20221001"`) and checks `grep -qF "1 octobre 2022"`. With the dev build, the compact date rendered `<p class="date">1 octobre 2022`; with `momentGuess(dateRaw)` temporarily replaced by a non-callable value in `src/core/date.ts` (reverted), it rendered `<p class="date">Invalid Date` while `2022/10/1` still rendered `<p class="date">1 octobre 2022`. The bundled run of the new fixture is left to the `Bundle Test` workflow.
- Post-review: the gate's Typst render already exercises `blueimp-md5`. Every Typst render calls `getAvailableTypstFonts`, whose cache key comes from `md5HashSync`. With `blueimpMd5(content)` in `src/core/hash.ts` temporarily replaced by a non-callable value (reverted), a dev-build `--to typst` render of a one-line document failed with `ERROR: TypeError: 0 is not a function`.
- Post-review: the callouts render passes with a broken `scss-parser`, because `src/core/sass.ts` catches `SCSSParsingError`, warns, and compiles without the exported color variables. The gate now also renders `tests/docs/smoke-all/2026/07/14/issue-14687.qmd` and greps its `_files` directory for `--quarto-scss-export-issue-14687-color`. With a fresh Sass cache on the dev build, the render exits 0 and the grep finds the variable (exit 0); with `parse` in `src/core/sass/add-css-vars.ts` temporarily replaced by a non-callable value (reverted), the render still exits 0 and prints `Error adding css vars`, and the grep finds nothing (exit 1). The bundled run of this render is left to the `Bundle Test` workflow.
- Post-review: the built bundle contains `moment-guess`'s `dist/bundle.esm.js` (its `module` entry), not `dist/bundle.js`; `blueimp-md5`, `scss-parser` and `dayjs/dayjs.min.js` are the CommonJS-wrapped modules. Task 6's text and the Risks section say so; the acceptance criterion for `build-artifacts` allows the analysis-cache drift that Task 3 and the Verification section already record.

### Wrap-up

- Verification ran in full on Windows at `c88d6d399`, before the rebase onto `upstream/main`: `deno_cache` deleted and `configure.cmd` rebuilt it from the frozen lock (exit 0, `git status --short` empty); `quarto --version` printed `99.9.9`; `quarto check` all OK; the unit and smoke set gave 91 passed and 1 failed (`with-julia.qmd`, the shared Julia environment failure recorded in Task 3); the smoke-all set gave 5 passed.
- `git range-diff 9f63ae208..c88d6d399 upstream/main..b92e79a6d` shows every rebased commit unchanged (`=`). The commits after `b92e79a6d` change nothing outside `dev-docs/` except the Sass render and CSS grep in `.github/workflows/test-bundle.yml` (`git diff --stat b92e79a6d 819c408d9 -- . ':!dev-docs'`), so the branch's `src/` and `tests/` changes are the ones verified at `c88d6d399`. Reruns at `819c408d9`:
  ```text
  99.9.9
  OK: every remote module the tests reach is in the locked graph (714 remote modules, 373 test files)
  src           86 (baseline 86)        7 (baseline 7)
  tests         776 (baseline 776)      173 (baseline 173)
  OK: no count exceeds the baseline.
  ```
  `dev-call build-artifacts` exited 0 with no `Failure:` line; `git status --short src/resources` showed only `src/resources/formats/html/esbuild-analysis-cache.json`, restored.
- The three whole-branch checks of `AGENTS.md` against `upstream/main...HEAD` print nothing. Every commit that changes `src/import_map.json` (`6665011db`, `14aabb42b`, `229352338`, `c641a555e`) also changes `deno.lock`; `git diff --numstat upstream/main...HEAD -- deno.lock` gives `145 7`, and the 7 removed lines are the `acorn-class-fields` peer move of Task 3. No source file imports `diff` or `js-yaml`.
- Task 7 Step 1: the branch is on `upstream` and the PR is quarto-dev/quarto-cli#15535.
- Task 7 Step 2: all 51 checks on `819c408d9` passed (Bundle Test on three OSes, Smoke Tests, Runtime Boundary among them); the PR description carries the Task 6 Step 1 output.
- Merged as quarto-dev/quarto-cli#15535 (9099ab4fb, 2026-12-18); final PR head 8b46deb09. Closeout ran the scan and a premise review; the ratchet baseline did not change.
