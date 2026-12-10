# PR 05: deno_dom from `deno.land/x` to `jsr:@b-fuze/deno-dom`, and the `parseHtml` baseline

> **For agentic workers:** execute this plan task by task as `AGENTS.md` says; any agent tool will do (superpowers:subagent-driven-development and superpowers:executing-plans are two options, neither is required).
> Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Resolve `deno_dom/` from JSR (`@b-fuze/deno-dom@0.1.56`) with `deno.lock` updated, keep the native FFI plugin path working on all three launchers and prove it in the release bundle, make `src/core/deno-dom.ts` the only file that imports the package, and record the `parseHtml` function-time baseline on the native plugin that PR 20's WASM gate compares against.
**Phase:** 0; targets Quarto 1.12, on Deno.
**Depends on:** PR 02 (ratchet, `tests/asserts.ts`; merged), PR 00b (planned; its lockfile half is on `main` since #15259).
This plan needs the rest of 00b merged first: `tools/check-bundle-externals.ts`, and the three-OS `Bundle Test` whose step `Run the bundle from an empty DENO_DIR` exports `QUARTO_LOG_LEVEL=debug` and writes the HTML render's output to `$LOGS/html.log`.
**Unblocks:** PR 20 (drops the FFI path from this one file; gates on the baseline recorded here), PR 26, PR 07b (PR 07 Task 6).
**Branch:** `rt/05-deps-deno-dom-jsr`.
**Suggested executor:** Opus.
The import rewrite is mechanical, but the native-plugin initialisation changes shape (JSR does not export the `register` function Quarto's copy of `deno-dom-native.ts` relies on), the HTML post-processing code is the most DOM-heavy part of Quarto, and the 0.1.41 → 0.1.56 behaviour differences must be read and judged.
**Size:** M (17 files: import map, `deno.lock`, `src/core/deno-dom.ts`, 8 importer files, `package/scripts/windows/quarto.cmd`, 1 unit test, `tools/parsehtml-timing.sh`, 2 workflows, the ratchet baseline, the changelog).
**Ships on:** Deno; the existing test suite must stay green.

This text was consolidated on 2026-12-09 against `main` at `9230683`.
It folds in the `OPEN-DECISIONS.md` rows that named it (retired on 2026-12-09): "PR 05 code blocks", "PR 05 Task 3 and Task 8 (from PR 10, #15418)", "PR 05 Task 7 and PR 20's gate", and the PR 05 part of the rows on `update-lock.sh` steps, maintainer actions, status steps and `--allow-import`.
Step 0 re-checks the symbols named below against `main` and reads any row added after that date.

Commands are written for a POSIX shell (Git Bash on Windows).
On Windows: the Deno binary is `package/dist/bin/tools/x86_64/deno.exe` (Apple Silicon: `tools/aarch64/deno`), the launcher is `package/dist/bin/quarto.cmd`, configure is `configure.cmd`, and tests run from `tests` in PowerShell with `$env:QUARTO_TESTS_NO_CONFIG="true"; .\run-tests.ps1 --agent <files>`.
Format only the files a task touched (`deno fmt <files>`), and stage by path.
If `tools/codemod-import-type.ts` exists (PR 02b merged), run `quarto run --dev tools/codemod-import-type.ts --check` on the task's files before each commit.
Scratch output goes under `package/pkg-working/` (gitignored), never a system temp directory; a file a later task reads is named in the execution log.

## Spec

### Context

`00-assessment.md` sections 3.3 (`Deno.dlopen` row), 3.4 (deno_dom row) and 11 ("`ffi` remove" row); `REVIEW-2026-10-15.md` Phase 0 "05" and decision 6.
deno_dom is the DOM implementation behind every HTML post-processor.
The package moved to JSR; `deno.land/x` is frozen at 0.1.41 and the Node bundle (PR 26) resolves JSR packages natively.
Keeping the same DOM implementation means no DOM call site changes.

Facts verified when this plan was written (Deno 2.7.14, `https://jsr.io/@b-fuze/deno-dom/meta.json`, `0.1.56_meta.json`, and a run through an import map); Task 4 re-checks the ones that matter on the current Deno:

- Latest JSR version: **0.1.56** (versions 0.1.48 … 0.1.56 exist; 0.1.41 is not on JSR).
  There is no changelog file in the package; Task 1 reads the GitHub releases between v0.1.41 and v0.1.56.
  0.1.56 ships `src/dom/elements/html-template-element.ts`: if 0.1.41 did not implement `HTMLTemplateElement`, template children moved from the element's child list into its `content` fragment, so `querySelector` no longer finds nodes inside a `<template>`.
  Quarto emits one: the dashboard card's expand button (`kExpandBtnHtml` in `src/format/dashboard/format-dashboard-card.ts`, `<bslib-tooltip ...><template>Expand</template>...`).
- JSR exports (the only importable subpaths): `.` (`deno-dom-wasm.ts`, auto-initialising), `./wasm` (same), `./wasm-legacy`, `./wasm-noinit` (`initParser()` plus `export * from "./src/api.ts"`), `./native`.
  `src/parser.ts`, `src/dom/dom-parser.ts`, `src/api.ts` and `src/dom/node.ts` are not exported, so the three imports at the top of `src/core/deno-dom.ts` and the three re-exports at its end cannot be kept.
- `./wasm-noinit` exports everything `src/core/deno-dom.ts` re-exports today (`Document`, `HTMLDocument`, `Element`, `Node`, `NodeType`, `NodeList`, `HTMLCollection`, `Comment`, `Text`, `Attr`, `CharacterData`, `DocumentFragment`, `DOMParser`, `nodesFromString`, …) plus `initParser`; it type-checked and ran through `"deno_dom/": "jsr:/@b-fuze/deno-dom@0.1.56/"`.
- `./native` is the upstream version of the code Quarto copied into `initDenoDom()`: at module evaluation it reads `DENO_DOM_PLUGIN`, runs a top-level `await` of `dlopen(path, symbols)` with the same five symbols and calls `register(parse, parseFrag)`.
  If the variable is **unset** it downloads a plugin from GitHub (`v0.1.41-alpha-artifacts`) through `jsr:@denosaurs/plug@1.1.0`.
  If `dlopen` fails, module evaluation throws, so a dynamic `import("deno_dom/native")` rejects and the caller can fall back to WASM (seen with `DENO_DOM_PLUGIN=/nonexistent/libplugin.so`).
- No Quarto code constructs DOM nodes directly (`rg -n 'new Node\(|new Element\(|new HTMLDocument\(' src` is empty), so the non-constructible exports of `api.ts` suffice.

State of `main`:

- `src/core/deno-dom.ts` already uses the layer for everything but the plugin: `writeTextFile` from `src/deno_ral/fs.ts`, `env.get("DENO_DOM_PLUGIN")` from `src/deno_ral/env.ts`.
  Its one ratchet-counted call is `Deno.dlopen`.
- deno_dom has two parts with separate versions. The TypeScript code comes from the import map (`deno.land/x/deno_dom@v0.1.41` today, `jsr:@b-fuze/deno-dom` 0.1.56 after this PR). The native plugin comes from `DENO_DOM` in `configuration`, which is the name of a GitHub release of binaries (`v0.1.41-alpha-artifacts`), not the library version.
  `deno-dom-native.ts` of 0.1.56 on JSR downloads from that same release (checked on jsr.io on 2026-12-10), so `DENO_DOM` stays unchanged when the import map moves to 0.1.56. PR 20 removes the plugin and the variable.
- Three launchers set `DENO_DOM_PLUGIN`, so the package's download branch is never reached: `package/scripts/common/quarto` (`tools/<arch>/deno_dom/libplugin.so|.dylib`), `package/launcher/src/main.rs` (the Windows release `quarto.exe`: `tools\x86_64\deno_dom\plugin.dll`) and `package/scripts/windows/quarto.cmd`, whose line `set "DENO_DOM_PLUGIN=!QUARTO_BIN_PATH!\tools\deno_dom\plugin.dll"` points at a directory nothing fills.
  Packaging installs the plugin at `tools\<arch>\deno_dom\` (`targetPath` in `package/src/common/dependencies/deno_dom.ts`), so on Windows the `.cmd` launcher (dev mode, and the release `quarto.cmd`) never loads the native plugin today and silently falls back to WASM.
  Pre-existing; fixed in Task 5 because this PR's acceptance checks the native path on Windows.
- The native module sits behind a dynamic `import()`, so neither `deno check` nor `quarto check` exercises it, and in the release bundle it is whatever esbuild makes of a dynamic import of a module with a top-level `await`.
  PR 00b's bundle gate scans `quarto.js` for external `jsr:` specifiers; Task 6 adds the runtime proof: the bundled HTML render's debug log must say `Loaded deno-dom-native`.
  In dev mode the launcher passes `--cached-only` and a frozen `deno.lock`, so Task 4 also proves that the lock update (`deno install --entrypoint`, `package/scripts/vendoring/vendor.sh`) caches the dynamic import and its `jsr:@denosaurs/plug` dependencies.
- Importers: `src/core/deno-dom.ts` and eight files that bypass it with `from "deno_dom/deno-dom-wasm-noinit.ts"`.
  After this PR the eight go through the seam too.

`parseHtml` is wrapped by `makeTimedFunctionAsync("parseHtml", …)` (`src/core/performance/function-times.ts`): with `QUARTO_REPORT_PERFORMANCE_METRICS=functionTimes` and `QUARTO_REPORT_PERFORMANCE_METRICS_FILE=<file>`, a render writes `{"functionTimes": {"parseHtml": {"min", "max", "count", "mean", "variance", "total"}, …}}` (milliseconds; `src/core/performance/metrics.ts`).
The largest HTML targets in `tests/docs`: the website `tests/docs/smoke-all/typst/margin-layout` (86 documents; formats `html` and `typst`, rendered `--to html`) and the book `tests/docs/books/visualization-curriculum` (9 chapters, 8 of them `.ipynb` with stored Altair outputs).
Decision 6 makes PR 20 gate on `parseHtml` time for these two, per OS including arm64 macOS and Windows, at most 2× the native plugin; this PR records the native numbers (and, for information, the WASM numbers the fallback already gives).
Decided 2026-11-17: both targets render with `--no-execute` (`margin-layout` has R and Python cells and no `_freeze`, the timing workflow sets up neither language, and `parseHtml` still runs on every page).

### Scope

In:
- import map entry and `deno.lock`; `src/core/deno-dom.ts` rewritten on the JSR exports with the native path delegated to `deno_dom/native`;
- the eight direct importers routed through `src/core/deno-dom.ts`;
- the plugin path in `package/scripts/windows/quarto.cmd`;
- a unit test for the seam, including `<template>` round-trip;
- the release notes review (Task 1) recorded in the execution log and the PR description;
- the bundle gate asserts the native plugin loads (all three OSes);
- `tools/parsehtml-timing.sh` and a workflow that runs it on three OSes; the baseline numbers in the PR description;
- one line under `## Dependencies` of `news/changelog-1.12.md` (README "How to execute a plan": a dependency bump gets a line).

Out:
- removing the native plugin (PR 20: `Deno.dlopen`, `package/src/common/dependencies/deno_dom.ts`, launcher env, `configuration`'s `DENO_DOM`);
- changing any DOM call site;
- the Rust launcher (`package/launcher/src/main.rs`; its Windows path is already right);
- `src/dev_import_map.json` (dead file with `deno_dom` entries; PR 07 deletes it);
- pruning the 0.1.41 entries from `deno.lock` (the update only adds entries; deleting the lock would re-resolve every range);
- the PR 20 gate itself.

### Interfaces

`src/core/deno-dom.ts` keeps its public surface:

```ts
export async function getDomParser(): Promise<DOMParser>;
export const parseHtml: (src: string) => Promise<HTMLDocument>;   // timed, initialises on first use
export async function writeDomToHtmlFile(doc: HTMLDocument, path: string, doctype?: string): Promise<void>;
export async function initDenoDom(): Promise<void>;                // native plugin if DENO_DOM_PLUGIN loads, else WASM; idempotent
export * from "deno_dom/wasm-noinit";                               // Document, Element, Node, NodeType, NodeList, DOMParser, ... (and initParser, which callers must not use)
```

Initialisation contract (unchanged behaviour, new mechanism):

1. If `DENO_DOM_PLUGIN` is set, `await import("deno_dom/native")`: success registers the native parser and logs `debug("Loaded deno-dom-native")`; failure logs `debug("Error loading deno-dom-native: <message>")` and continues.
2. Otherwise, or on failure, `await initParser()` from `deno_dom/wasm-noinit`.
3. A module-level flag makes repeated calls no-ops.

`tools/parsehtml-timing.sh <quarto-command> <label> [runs]`: renders the two targets `runs` times (default 3) with `--no-execute` and function timing on, and prints one tab-separated line per render: `label`, `target`, `run`, `parseHtml count`, `parseHtml total ms`, `parseHtml max ms`; the JSON files go to `$PARSEHTML_TIMING_OUT` (default `package/pkg-working/parsehtml-timing`).

### Files

- Modify: `src/import_map.json` (the `"deno_dom/"` entry); `deno.lock` (regenerated)
- Modify: `src/core/deno-dom.ts` (whole file)
- Modify: `src/core/pandoc/self-contained.ts`, `src/project/types/website/about/website-about.ts`, `src/project/types/website/listing/website-listing-categories.ts`, `website-listing-feed.ts`, `website-listing-shared.ts`, `website-listing-template.ts`, `website-listing.ts`, `src/project/types/website/util/discover-meta.ts` (one import each)
- Modify: `package/scripts/windows/quarto.cmd` (the `DENO_DOM_PLUGIN` default)
- Modify: `.github/workflows/test-bundle.yml` (native-plugin assertion)
- Create: `tools/parsehtml-timing.sh`, `.github/workflows/parsehtml-timing.yml`
- Test: `tests/unit/core/deno-dom.test.ts` (new)
- Modify: `tools/runtime-boundary-baseline.json` (`src` −1)
- Modify: `news/changelog-1.12.md`

### Acceptance criteria

- `rg -n 'from "deno_dom/|import\("deno_dom/' src tests package/src -g '*.ts'` lists only `src/core/deno-dom.ts` (the static `deno_dom/wasm-noinit` imports and the dynamic `deno_dom/native`).
- `rg -n deno_dom src/import_map.json` prints `"deno_dom/": "jsr:/@b-fuze/deno-dom@0.1.56/",`.
- Dev mode (`--cached-only`, frozen lockfile): `QUARTO_LOG_LEVEL=debug package/dist/bin/quarto render tests/docs/minimal.qmd --to html 2>&1 | rg deno-dom-native` prints `Loaded deno-dom-native` on Linux x86_64, macOS (x86_64 and arm64) and Windows x86_64 (the last needs Task 5).
- With `QUARTO_DENO_DOM=/nonexistent/libplugin.so` the same command prints `Error loading deno-dom-native: ...` and the render succeeds (WASM fallback).
- `Bundle Test` (PR 00b gate) is green on three OSes and its HTML render log contains `Loaded deno-dom-native` on each.
- `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent unit/core/deno-dom.test.ts` → `4 passed`; the HTML smoke tests in Verification pass.
- The PR description contains the 0.1.41 → 0.1.56 release-notes summary and the `parseHtml` baseline table (native, three OSes, both targets; WASM for information).
- `package/dist/bin/quarto run --dev tools/check-runtime-boundary.ts` passes after `--update-baseline`: `src.denoCalls` −1 relative to the branch base (`Deno.dlopen` moved into the package); `tests` unchanged.
- `rg -nP '\bDeno\b' src/core/deno-dom.ts` prints nothing.

## Plan

### Task 1: Read what changed between 0.1.41 and 0.1.56

**Files:** none (the result goes into the execution log, then the PR description)

- [ ] **Step 1: List the releases**

Run: `gh release list --repo b-fuze/deno-dom --limit 40` and `gh api repos/b-fuze/deno-dom/compare/v0.1.41...v0.1.56 --jq '.commits[].commit.message'`
Expected: the release tags between v0.1.41 and v0.1.56 and the commit messages.

- [ ] **Step 2: Read each release's notes and record the behaviour changes**

Run: `for t in $(gh release list --repo b-fuze/deno-dom --limit 40 --json tagName -q '.[].tagName' | rg '^v0\.1\.(4[2-9]|5[0-6])'); do echo "== $t"; gh release view "$t" --repo b-fuze/deno-dom --json body -q .body; done`
Expected: release notes text.
In the execution log, list every change that touches parsing, serialization (`outerHTML`, `innerHTML`), selectors (`querySelector*`), `<template>` (`HTMLTemplateElement`, `content`), attribute handling or the WASM/native loaders, one line each with its version.

- [ ] **Step 3: Check Quarto's exposure to `<template>` handling**

Run: `rg -n 'template' src --type ts | rg -i 'querySelector|children|childNodes|innerHTML|\.content\b'; rg -n '<template' src --type ts`
Expected: no Quarto code queries into a `<template>`; the only emitted `<template>` is in `kExpandBtnHtml` (`src/format/dashboard/format-dashboard-card.ts`; its text `Expand` must survive serialization, which Task 2's test pins).
If the first command lists a call site that reads template children, add a test for that call site in Task 2 and record it in the execution log.

- [ ] **Step 4: Commit the execution log**

```bash
git add dev-docs/runtime-migration/05-deps-deno-dom-jsr.md
git commit -m "runtime-migration: PR 05 release-notes review of deno_dom 0.1.41 to 0.1.56"
```

### Task 2: Unit test for the seam

**Files:**
- Test: `tests/unit/core/deno-dom.test.ts`

- [ ] **Step 1: Write the test**

Create `tests/unit/core/deno-dom.test.ts` (it is the contract of the seam; it runs against the current code first):

```ts
/*
 * deno-dom.test.ts
 *
 * Contract of src/core/deno-dom.ts, the single entry point for deno_dom:
 * initialisation is idempotent, parseHtml returns a queryable document, the
 * re-exported DOM types/values are the ones callers use, <template> content
 * survives serialization, and writeDomToHtmlFile round-trips.
 *
 * Copyright (C) 2026 Posit Software, PBC
 */

import { unitTest } from "../../test.ts";
import { assert, assertEquals } from "../../asserts.ts";
import { join } from "../../../src/deno_ral/path.ts";
import { readTextFileSync } from "../../../src/deno_ral/fs.ts";
import { createTempContext } from "../../../src/core/temp.ts";
import {
  DOMParser,
  Element,
  getDomParser,
  initDenoDom,
  Node,
  NodeType,
  parseHtml,
  writeDomToHtmlFile,
} from "../../../src/core/deno-dom.ts";

unitTest("deno-dom - initDenoDom is idempotent and parseHtml queries", async () => {
  await initDenoDom();
  await initDenoDom();
  const doc = await parseHtml(
    `<html><body><p id="a">hi <b>there</b></p><div class="x"></div></body></html>`,
  );
  const p = doc.querySelector("#a");
  assert(p !== null, "querySelector found #a");
  assertEquals(p!.textContent, "hi there");
  assertEquals(p!.nodeType, NodeType.ELEMENT_NODE);
  assertEquals(p!.nodeType, Node.ELEMENT_NODE);
  assert(p instanceof Element);
  assertEquals(doc.querySelectorAll("body > *").length, 2);
  assertEquals((doc.querySelector(".x") as Element).tagName, "DIV");
});

unitTest("deno-dom - getDomParser returns a working DOMParser", async () => {
  const parser = await getDomParser();
  assert(parser instanceof DOMParser);
  const doc = parser.parseFromString("<ul><li>1</li><li>2</li></ul>", "text/html");
  assert(doc !== null);
  assertEquals(doc!.querySelectorAll("li").length, 2);
});

unitTest("deno-dom - <template> content survives a parse and serialize round trip", async () => {
  // the dashboard card's expand button (src/format/dashboard/format-dashboard-card.ts)
  const html =
    `<html><head></head><body><bslib-tooltip placement="auto"><template>Expand</template><span class="badge">e</span></bslib-tooltip></body></html>`;
  const doc = await parseHtml(html);
  assertEquals(doc.documentElement!.outerHTML, html);
  assertEquals(doc.querySelectorAll("bslib-tooltip > span.badge").length, 1);
});

unitTest("deno-dom - writeDomToHtmlFile writes doctype and documentElement", async () => {
  const temp = createTempContext();
  try {
    const doc = await parseHtml("<html><head></head><body><p>x</p></body></html>");
    const out = join(temp.createDir(), "out.html");
    await writeDomToHtmlFile(doc, out, "<!DOCTYPE html>");
    assertEquals(
      readTextFileSync(out),
      "<!DOCTYPE html>\n<html><head></head><body><p>x</p></body></html>",
    );
  } finally {
    temp.cleanup();
  }
});
```

- [ ] **Step 2: Run it against the current code (0.1.41)**

Run: `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent unit/core/deno-dom.test.ts`
Expected: `4 passed`.
The assertions were checked against 0.1.56 when this plan was written; if one fails on 0.1.41, record it in the execution log as a 0.1.41 → 0.1.56 behaviour difference, keep the 0.1.56 expectation and check it against Task 1's notes.
(The test runner does not set `DENO_DOM_PLUGIN`, so this exercises the WASM path.)

- [ ] **Step 3: Format and commit**

```bash
package/dist/bin/tools/x86_64/deno fmt tests/unit/core/deno-dom.test.ts
git add tests/unit/core/deno-dom.test.ts dev-docs/runtime-migration/05-deps-deno-dom-jsr.md
git commit -m "Add contract test for the deno-dom seam"
```

### Task 3: Route the eight direct importers through the seam

This runs before the version change: it is a pure refactor on 0.1.41 (the seam already re-exports every name the eight files import), and it has to come first because the lock update of Task 4 resolves the whole module graph and stops on any remaining `deno_dom/deno-dom-wasm-noinit.ts` import.

**Files:**
- Modify: the eight files below

- [ ] **Step 1: Rewrite the specifier**

Run: `tools/rewrite-import-specifier.sh deno_dom/deno-dom-wasm-noinit.ts src/core/deno-dom.ts src/core/pandoc src/project`
(not all of `src`: `src/core/deno-dom.ts` itself imports that specifier until Task 4.)
Expected: it prints these eight paths, each now importing the relative path of `src/core/deno-dom.ts` (`"../deno-dom.ts"` in the first, `"../../../../core/deno-dom.ts"` in the others):

```
src/core/pandoc/self-contained.ts
src/project/types/website/about/website-about.ts
src/project/types/website/listing/website-listing-categories.ts
src/project/types/website/listing/website-listing-feed.ts
src/project/types/website/listing/website-listing-shared.ts
src/project/types/website/listing/website-listing-template.ts
src/project/types/website/listing/website-listing.ts
src/project/types/website/util/discover-meta.ts
```

In `src/core/pandoc/self-contained.ts`, merge the two imports from `"../deno-dom.ts"` into one: `import { Element, HTMLDocument, parseHtml } from "../deno-dom.ts";`.
If another of the files already imported from `core/deno-dom.ts`, merge there too.

- [ ] **Step 2: Confirm the seam is the only importer, then type-check the CLI**

Run: `rg -n 'from "deno_dom/|import\("deno_dom/' src tests package/src -g '*.ts'`
Expected: lines of `src/core/deno-dom.ts` only.
Any other file is an importer that appeared since this plan was written: rewrite it the same way and name it in the execution log.

Run: `cd src && ../package/dist/bin/tools/x86_64/deno check --allow-import --unstable-kv --import-map=import_map.json quarto.ts`
Expected: exit 0.

- [ ] **Step 3: Lint and format the touched files**

Run:
```bash
for c in lint fmt; do package/dist/bin/tools/x86_64/deno $c src/core/pandoc/self-contained.ts src/project/types/website/about/website-about.ts src/project/types/website/listing/website-listing-categories.ts src/project/types/website/listing/website-listing-feed.ts src/project/types/website/listing/website-listing-shared.ts src/project/types/website/listing/website-listing-template.ts src/project/types/website/listing/website-listing.ts src/project/types/website/util/discover-meta.ts; done
git diff --stat
```
Expected: `Checked 8 files` twice, no diagnostics; the diff lists only the eight files.

- [ ] **Step 4: Run the listing/about/self-contained tests (the eight files' callers)**

Run: `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent smoke/site/render-listings.test.ts smoke/site/render-blog.test.ts smoke/site/render-listing-feed-image.test.ts smoke/site/render-listing-contents-file.test.ts smoke/site/render-website-image-base.test.ts smoke/self-contained/stdout.test.ts smoke/render/render-html.test.ts`
Expected: `0 failed`.

- [ ] **Step 5: Commit**

```bash
git add src/core/pandoc/self-contained.ts src/project/types/website/about/website-about.ts src/project/types/website/listing/website-listing-categories.ts src/project/types/website/listing/website-listing-feed.ts src/project/types/website/listing/website-listing-shared.ts src/project/types/website/listing/website-listing-template.ts src/project/types/website/listing/website-listing.ts src/project/types/website/util/discover-meta.ts dev-docs/runtime-migration/05-deps-deno-dom-jsr.md
git commit -m "Import DOM types through core/deno-dom.ts everywhere"
```

### Task 4: Import map, lockfile and `src/core/deno-dom.ts` on the JSR exports

**Files:**
- Modify: `src/import_map.json`, `deno.lock`
- Modify: `src/core/deno-dom.ts`

- [ ] **Step 1: Change the import-map entry**

In `src/import_map.json` replace
```json
    "deno_dom/": "https://deno.land/x/deno_dom@v0.1.41/",
```
with
```json
    "deno_dom/": "jsr:/@b-fuze/deno-dom@0.1.56/",
```

- [ ] **Step 2: See the seam fail to resolve**

Run: `cd src && ../package/dist/bin/tools/x86_64/deno check --allow-import --unstable-kv --import-map=import_map.json core/deno-dom.ts`
Expected: errors of the form `Unknown export './deno-dom-wasm-noinit.ts' for '@b-fuze/deno-dom@0.1.56'` (JSR only resolves exported subpaths).

- [ ] **Step 3: Rewrite `src/core/deno-dom.ts`**

Replace the whole file with the listing below.
It keeps the layer calls the file has on `main` (`writeTextFile`, `env.get`); the only change of substance is `initDenoDom()` and the imports.

```ts
/*
 * deno-dom.ts
 *
 * Single entry point for deno_dom. Application code imports DOM types and
 * parseHtml/initDenoDom from here, never from the package, so the choice of
 * parser backend (native plugin, WASM fallback) is made in one file.
 *
 * Copyright (C) 2020-2022 Posit Software, PBC
 */

import { debug } from "../deno_ral/log.ts";

import {
  DOMParser,
  type HTMLDocument,
  initParser,
} from "deno_dom/wasm-noinit";
import { makeTimedFunctionAsync } from "./performance/function-times.ts";
import { writeTextFile } from "../deno_ral/fs.ts";
import { env } from "../deno_ral/env.ts";

export async function getDomParser() {
  await initDenoDom();
  return new DOMParser();
}

export const parseHtml = makeTimedFunctionAsync(
  "parseHtml",
  async function parseHtml(src: string): Promise<HTMLDocument> {
    await initDenoDom();
    const result = (new DOMParser()).parseFromString(src, "text/html");
    if (!result) {
      throw new Error("Couldn't parse string into HTML");
    }
    return result;
  },
);

export async function writeDomToHtmlFile(
  doc: HTMLDocument,
  path: string,
  doctype?: string,
) {
  if (doc.documentElement === null) {
    throw new Error("Document has no root element");
  }
  const output = doctype
    ? doctype + "\n" + doc.documentElement.outerHTML
    : doc.documentElement.outerHTML;
  await writeTextFile(path, output);
}

// The native backend lives in the package ("deno_dom/native"). Importing that
// module reads DENO_DOM_PLUGIN, opens the library and registers the native
// parser; if the plugin cannot be opened the import rejects and we fall back
// to WASM. All three launchers set DENO_DOM_PLUGIN
// (package/scripts/common/quarto, package/scripts/windows/quarto.cmd,
// package/launcher/src/main.rs), so the module's own "download the plugin
// from GitHub" branch for an unset variable is never reached: initDenoDom
// only imports it when the variable is set.

let s_DenoDomInitialized = false;
export async function initDenoDom() {
  if (s_DenoDomInitialized) {
    return;
  }

  if (env.get("DENO_DOM_PLUGIN")) {
    try {
      await import("deno_dom/native");
      debug("Loaded deno-dom-native");
      s_DenoDomInitialized = true;
      return;
    } catch (e) {
      if (!(e instanceof Error)) {
        throw e;
      }
      debug("Error loading deno-dom-native: " + e.message);
    }
  }

  // didn't successfully load deno-dom-native, load the wasm version
  await initParser();
  s_DenoDomInitialized = true;
}

// Everything callers need: Document, HTMLDocument, Element, Node, NodeType,
// NodeList, HTMLCollection, Comment, Text, Attr, CharacterData,
// DocumentFragment, DOMParser, nodesFromString. (initParser is exported too;
// callers must use initDenoDom instead.)
export * from "deno_dom/wasm-noinit";
```

- [ ] **Step 4: Update the lockfile, type-check the CLI and run the unit test**

Run (Windows: `set "QUARTO_UPDATE_DENO_LOCK=1" && configure.cmd`, then `set "QUARTO_UPDATE_DENO_LOCK="`):

```bash
QUARTO_UPDATE_DENO_LOCK=1 ./configure.sh
git diff --stat deno.lock
rg -n 'b-fuze/deno-dom|denosaurs/plug' deno.lock
(cd src && ../package/dist/bin/tools/x86_64/deno check --allow-import --unstable-kv --import-map=import_map.json quarto.ts)
(cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent unit/core/deno-dom.test.ts)
```

Expected: `configure` completes (it stops with an `Unknown export` error if a file still imports a subpath JSR does not export: Task 3 missed it); `deno.lock` only gains lines, among them `@b-fuze/deno-dom@0.1.56` and `@denosaurs/plug@1.1.0` (and plug's `@std` dependencies), which shows that `deno install --entrypoint` followed the dynamic `import("deno_dom/native")`; the check exits 0; `4 passed`.
The 0.1.41 `deno.land/x` entries stay in the lock (Scope, Out).
If `@denosaurs/plug` is missing from the lock, the dynamic import was not cached and the dev launcher (`--cached-only`) cannot load it: stop and report.

- [ ] **Step 5: Prove both initialisation paths through the dev launcher (`--cached-only`, frozen lockfile)**

Run: `QUARTO_LOG_LEVEL=debug package/dist/bin/quarto render tests/docs/minimal.qmd --to html 2>&1 | rg -i 'deno-dom-native'`
Expected on Linux and macOS: `Loaded deno-dom-native` (the launcher exported `DENO_DOM_PLUGIN=package/dist/bin/tools/<arch>/deno_dom/libplugin.so|.dylib`; on Apple Silicon the plugin comes from `quarto-dev/deno-dom-apple-silicon`, `deno_dom_release_quarto_dev` in `package/src/common/dependencies/deno_dom.ts`, and the message is the same).
On Windows this prints `Error loading deno-dom-native: …` until Task 5.

Run: `QUARTO_DENO_DOM=/nonexistent/libplugin.so QUARTO_LOG_LEVEL=debug package/dist/bin/quarto render tests/docs/minimal.qmd --to html 2>&1 | rg -i 'deno-dom-native'`
Expected: `Error loading deno-dom-native: Could not open library: ...`, and `tests/docs/minimal.html` exists (WASM fallback).
Then remove the render output: `git status --short tests/docs` lists only `tests/docs/minimal.html` (and `minimal_files/` if present); delete them.

- [ ] **Step 6: Format and commit**

```bash
package/dist/bin/tools/x86_64/deno lint src/core/deno-dom.ts
package/dist/bin/tools/x86_64/deno fmt src/core/deno-dom.ts
git add src/import_map.json deno.lock src/core/deno-dom.ts dev-docs/runtime-migration/05-deps-deno-dom-jsr.md
git commit -m "Resolve deno_dom from jsr:@b-fuze/deno-dom

JSR exposes only the wasm/wasm-noinit/native entry points, so the native
plugin is loaded by importing deno_dom/native (which reads DENO_DOM_PLUGIN
and registers the parser) instead of a copy of that code; a failed import
falls back to the WASM parser as before."
```

### Task 5: Windows `.cmd` launcher plugin path

**Files:**
- Modify: `package/scripts/windows/quarto.cmd`

Steps 1 and 3 need a Windows dev build.
An executor that is not on Windows skips them, says so in the execution log, and the `windows-latest` job of the timing workflow (its step `Native plugin is loaded`, Task 9) is the evidence.

- [ ] **Step 1: See it fail (Windows)**

Run (PowerShell, dev build): `$env:QUARTO_LOG_LEVEL="debug"; package\dist\bin\quarto.cmd render tests\docs\minimal.qmd --to html 2>&1 | Select-String deno-dom-native`
Expected: `Error loading deno-dom-native: Could not open library: ...\tools\deno_dom\plugin.dll ...` (the file is at `tools\x86_64\deno_dom\plugin.dll`).

- [ ] **Step 2: Fix the path**

In `package/scripts/windows/quarto.cmd` replace the line
```bat
set "DENO_DOM_PLUGIN=!QUARTO_BIN_PATH!\tools\deno_dom\plugin.dll"
```
with
```bat
REM packaging installs the plugin under tools\<arch>\deno_dom (package/src/common/dependencies/deno_dom.ts); Windows ships x86_64 only
set "DENO_DOM_PLUGIN=!QUARTO_BIN_PATH!\tools\x86_64\deno_dom\plugin.dll"
```

The dev launcher is a copy made by `configure`: run `configure.cmd` again (or copy the file to `package\dist\bin\quarto.cmd`) before Step 3.

- [ ] **Step 3: Run it again (Windows)**

Run: the command of Step 1.
Expected: `Loaded deno-dom-native`.
Remove `tests\docs\minimal.html` afterwards.

- [ ] **Step 4: Commit**

```bash
git add package/scripts/windows/quarto.cmd dev-docs/runtime-migration/05-deps-deno-dom-jsr.md
git commit -m "Point quarto.cmd at the packaged deno_dom plugin (tools\x86_64\deno_dom)

The .cmd launcher looked in tools\deno_dom, where packaging never puts
the plugin, so Windows dev builds and quarto.cmd always fell back to WASM."
```

### Task 6: The bundle loads the native plugin

**Files:**
- Modify: `.github/workflows/test-bundle.yml`

- [ ] **Step 1: Build and run the bundle locally (Linux or macOS)**

Before starting, `git status --short src` prints nothing.

Run:
```bash
(cd package/src && ./quarto-bld prepare-dist --set-version "$(cat ../../version.txt)")
package/dist/bin/quarto run --dev tools/check-bundle-externals.ts package/pkg-working/bin/quarto.js
mkdir -p package/pkg-working/empty-deno-dir
mv src/quarto.ts src/quarto1.ts
DENO_DIR="$PWD/package/pkg-working/empty-deno-dir" QUARTO_LOG_LEVEL=debug package/pkg-working/bin/quarto render tests/docs/callouts.qmd --to html 2>&1 | rg -i 'deno-dom-native'
mv src/quarto1.ts src/quarto.ts
git status --short src
```
Expected: `OK: no external module specifiers ...` (the `jsr:` native module and `@denosaurs/plug` were bundled, not left external), then `Loaded deno-dom-native` from the bundle running on an empty `DENO_DIR` with `--cached-only`, then an empty `git status --short src` (the launchers run dev sources while `src/quarto.ts` exists, hence the rename; it must be undone even when the render fails).
A `Specifier not found in cache` or `Dynamic require` error here is the bundling failure the review predicted: stop and report it with the log.
Remove `tests/docs/callouts.html` and `tests/docs/callouts_files` afterwards.
On Windows the build is `quarto-bld.cmd prepare-dist` and the launcher `package\pkg-working\bin\quarto.cmd`; an executor that cannot build the bundle locally says so in the execution log and relies on the gate of Step 2.

- [ ] **Step 2: Assert it in the gate**

In `.github/workflows/test-bundle.yml`, step `Run the bundle from an empty DENO_DIR`, after the last `test -f` line (`test -f tests/docs/manuscript/base/_manuscript/index.html`) add:
```bash
          # the release bundle must load the native deno_dom plugin
          if ! grep -q 'Loaded deno-dom-native' "$LOGS/html.log"; then
            grep -i 'deno-dom-native' "$LOGS/html.log" || true
            echo "::error::the bundled render did not load the native deno_dom plugin"
            exit 1
          fi
```
If the step or the log name differs from this description, PR 00b landed differently: put the assertion after the HTML render of that step, on that render's captured output, and record the difference in the execution log.

- [ ] **Step 3: Commit**

```bash
git add .github/workflows/test-bundle.yml dev-docs/runtime-migration/05-deps-deno-dom-jsr.md
git commit -m "Bundle gate: the release bundle loads the native deno_dom plugin"
```

### Task 7: `parseHtml` timing script and workflow

**Files:**
- Create: `tools/parsehtml-timing.sh`
- Create: `.github/workflows/parsehtml-timing.yml`

- [ ] **Step 1: Write the timing script**

Create `tools/parsehtml-timing.sh` and mark it executable (`git update-index --chmod=+x tools/parsehtml-timing.sh` after `git add`, so the mode is recorded on Windows too):

```bash
#!/usr/bin/env bash
#
# parsehtml-timing.sh
#
# Time parseHtml (src/core/deno-dom.ts) over the largest website and book in
# tests/docs, without executing code cells.
#
# Usage: tools/parsehtml-timing.sh <quarto-command> <label> [runs]
# Output: one tab-separated line per render:
#   label  target  run  parseHtml-count  parseHtml-total-ms  parseHtml-max-ms
# The metrics files go to $PARSEHTML_TIMING_OUT.
#
# Copyright (C) 2026 Posit Software, PBC

set -euo pipefail
QUARTO="$1"
LABEL="$2"
RUNS="${3:-3}"
OUT="${PARSEHTML_TIMING_OUT:-package/pkg-working/parsehtml-timing}"
mkdir -p "$OUT"

time_render() {
  local name="$1"; shift
  for i in $(seq 1 "$RUNS"); do
    local file="$OUT/$LABEL-$name-$i.json"
    QUARTO_REPORT_PERFORMANCE_METRICS=functionTimes \
      QUARTO_REPORT_PERFORMANCE_METRICS_FILE="$file" \
      "$QUARTO" render "$@" --quiet
    jq -r --arg l "$LABEL" --arg n "$name" --arg i "$i" \
      '[$l, $n, $i, .functionTimes.parseHtml.count, (.functionTimes.parseHtml.total | floor), (.functionTimes.parseHtml.max | floor)] | @tsv' \
      "$file"
  done
}

time_render website tests/docs/smoke-all/typst/margin-layout --to html --no-execute
time_render book tests/docs/books/visualization-curriculum --to html --no-execute
```

- [ ] **Step 2: Run it locally on the native plugin and on WASM**

Needs `jq` on the path.
Run:
```bash
mkdir -p package/pkg-working/parsehtml-timing
tools/parsehtml-timing.sh package/dist/bin/quarto native 3 | tee package/pkg-working/parsehtml-timing/native.tsv
QUARTO_DENO_DOM=/nonexistent tools/parsehtml-timing.sh package/dist/bin/quarto wasm 3 | tee package/pkg-working/parsehtml-timing/wasm.tsv
git status --short tests/docs
```
Expected: six lines per label, each with a `parseHtml-count` above `0` (above `80` for the website) and a total in milliseconds; copy both tables into the execution log.
The renders leave `_site/`, `docs/` and `.quarto/` in the two targets; remove them with `git clean -fdx tests/docs/smoke-all/typst/margin-layout tests/docs/books/visualization-curriculum` after checking that `git clean -ndx` on the same two paths lists only render outputs.

- [ ] **Step 3: The same on three OSes in CI**

Create `.github/workflows/parsehtml-timing.yml`.
A `workflow_dispatch` workflow that exists only on a PR branch cannot be dispatched, so the file carries a temporary `pull_request` trigger limited to its own two paths (Decision 1); Task 9 removes it.

```yaml
# parseHtml timing on the largest website and book in tests/docs, per OS:
# the native deno_dom plugin, and the WASM parser for comparison.
# See dev-docs/runtime-migration/05-deps-deno-dom-jsr.md.
name: parseHtml timing
on:
  workflow_dispatch:
    inputs:
      runs:
        description: "Renders per target"
        required: false
        default: "3"
  # temporary: lets the pull request that adds this workflow run it
  pull_request:
    paths:
      - "tools/parsehtml-timing.sh"
      - ".github/workflows/parsehtml-timing.yml"

permissions:
  contents: read

jobs:
  timing:
    name: parseHtml timing (${{ matrix.os }})
    strategy:
      fail-fast: false
      matrix:
        os: [ubuntu-latest, macos-latest, windows-latest]
    runs-on: ${{ matrix.os }}
    steps:
      - name: Checkout Repo
        uses: actions/checkout@v6

      - name: Set Path
        shell: bash
        run: |
          echo "$HOME/bin" >> $GITHUB_PATH

      - uses: ./.github/workflows/actions/quarto-dev

      - name: Make quarto available in bash (Windows)
        if: runner.os == 'Windows'
        shell: bash
        run: |
          quarto_cmd=$(command -v quarto.cmd)
          dir=$(dirname "$quarto_cmd")
          printf '#!/bin/bash\nexec "%s" "$@"\n' "$quarto_cmd" > "$dir/quarto"
          chmod +x "$dir/quarto"

      - name: Native plugin is loaded
        shell: bash
        run: |
          QUARTO_LOG_LEVEL=debug quarto render tests/docs/minimal.qmd --to html 2>&1 | grep 'Loaded deno-dom-native'

      - name: Time parseHtml (native plugin)
        shell: bash
        env:
          PARSEHTML_TIMING_OUT: ${{ runner.temp }}/parsehtml-timing
        run: |
          tools/parsehtml-timing.sh quarto native "${{ inputs.runs }}" | tee "$PARSEHTML_TIMING_OUT-native.tsv"

      - name: Time parseHtml (WASM, for information)
        shell: bash
        env:
          PARSEHTML_TIMING_OUT: ${{ runner.temp }}/parsehtml-timing
          QUARTO_DENO_DOM: /nonexistent
        run: |
          tools/parsehtml-timing.sh quarto wasm "${{ inputs.runs }}" | tee "$PARSEHTML_TIMING_OUT-wasm.tsv"

      - name: Upload timings
        if: always()
        uses: actions/upload-artifact@v7
        with:
          name: parsehtml-timing-${{ matrix.os }}
          path: ${{ runner.temp }}/parsehtml-timing*
```

On a `pull_request` run `inputs.runs` is empty and the script falls back to 3.

- [ ] **Step 4: Commit**

```bash
git add tools/parsehtml-timing.sh .github/workflows/parsehtml-timing.yml dev-docs/runtime-migration/05-deps-deno-dom-jsr.md
git update-index --chmod=+x tools/parsehtml-timing.sh
git commit -m "Add parseHtml timing script and workflow (native baseline for the WASM gate)"
```

### Task 8: Ratchet baseline

**Files:**
- Modify: `tools/runtime-boundary-baseline.json`

- [ ] **Step 1: Update the baseline**

Run: `package/dist/bin/quarto run --dev tools/check-runtime-boundary.ts --update-baseline`, then `git diff tools/runtime-boundary-baseline.json`.
Expected: `src.denoCalls` falls by 1 (`Deno.dlopen` moved into the package; 85 → 84 if no other PR moved it); nothing else changes.
If `src` did not fall, or the tool reports a covered API, a listing restored a direct call the layer replaces: `rg -n 'Deno\.' src/core/deno-dom.ts` must print nothing.

- [ ] **Step 2: Commit**

```bash
git add tools/runtime-boundary-baseline.json dev-docs/runtime-migration/05-deps-deno-dom-jsr.md
git commit -m "runtime-migration: lower src boundary count (Deno.dlopen left src/core/deno-dom.ts)"
```

### Task 9: Draft PR, timing baseline, changelog

**Files:**
- Modify: `.github/workflows/parsehtml-timing.yml`, `news/changelog-1.12.md`

- [ ] **Step 1 (maintainer): Push**

`git push -u upstream rt/05-deps-deno-dom-jsr`

- [ ] **Step 2 (maintainer): Open the draft PR**

`gh pr create --draft --repo quarto-dev/quarto-cli --base main --head rt/05-deps-deno-dom-jsr --title "Resolve deno_dom from jsr:@b-fuze/deno-dom 0.1.56" --body "Draft: runtime-migration PR 05; description follows after the timing run."`
Opening the PR starts `parseHtml timing` (the temporary trigger) and `Bundle Test`.

- [ ] **Step 3: Read the timing run and the bundle gate**

First check the two maintainer steps: `git fetch upstream && git rev-parse HEAD upstream/rt/05-deps-deno-dom-jsr` prints the same SHA twice, and `gh pr view rt/05-deps-deno-dom-jsr --repo quarto-dev/quarto-cli --json number,isDraft` names the PR.

Run: `gh run list --repo quarto-dev/quarto-cli --workflow parsehtml-timing.yml --branch rt/05-deps-deno-dom-jsr --limit 5 --json databaseId,headSha,event,status,conclusion`
Expected: a completed `pull_request` run whose `headSha` is that SHA, with conclusion `success`.
Download its artifacts with `gh run download <databaseId> --repo quarto-dev/quarto-cli --dir package/pkg-working/parsehtml-timing-ci`.

In the execution log, write a table with one row per OS (`ubuntu-latest` x86_64, `macos-latest` arm64, `windows-latest` x86_64) and target: the median `parseHtml-total-ms` of the three native runs, the median of the three WASM runs, their ratio, the `parseHtml-count`, and the run URL.
These native medians are the baseline PR 20's gate compares against.

Run: `gh pr checks rt/05-deps-deno-dom-jsr --repo quarto-dev/quarto-cli`
Expected: the three `Bundle Test` jobs pass (each asserts `Loaded deno-dom-native`).

A failed job is a finding, not something to retry: fix it in a new commit, stop for the maintainer to push it (a repeat of Step 1), and read the run of the new head.
The `windows-latest` step `Native plugin is loaded` is the evidence for Task 5 when Steps 1 and 3 of that task were skipped.

- [ ] **Step 4: Changelog, and remove the temporary trigger**

In `news/changelog-1.12.md`, under `## Dependencies`, in ascending PR-number order, add (`<PR>` is the number from Step 3):

```markdown
- ([#<PR>](https://github.com/quarto-dev/quarto-cli/pull/<PR>)): Update `deno_dom`, the HTML parser used to post-process HTML output, to 0.1.56. On Windows, `quarto.cmd` now loads its native plugin, as `quarto.exe` already did.
```

If Task 1 or Task 2 recorded a behaviour difference that changes rendered HTML, name it in the entry.

In `.github/workflows/parsehtml-timing.yml`, delete the comment line `# temporary: lets the pull request that adds this workflow run it` and the `pull_request:` block under it (four lines), leaving `workflow_dispatch` as the only trigger.

- [ ] **Step 5: Commit**

```bash
git add news/changelog-1.12.md .github/workflows/parsehtml-timing.yml dev-docs/runtime-migration/05-deps-deno-dom-jsr.md
git commit -m "Changelog: deno_dom 0.1.56; parseHtml timing workflow is manual only"
```

- [ ] **Step 6 (maintainer): Push**

`git push upstream rt/05-deps-deno-dom-jsr`

- [ ] **Step 7 (maintainer): Mark the PR ready**

After the coordinator's wrap-up (`AGENTS.md`) has put the release-notes summary and the timing table in the PR description: `gh pr ready rt/05-deps-deno-dom-jsr --repo quarto-dev/quarto-cli`

## Verification

Local, in the wrap-up (the DOM code is exercised by every HTML render):

```bash
./configure.sh                                                                # frozen deno.lock: completes without "The lockfile is out of date"
git status --short                                                            # empty
package/dist/bin/quarto check                                                 # all sections OK
cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent \
  unit/core/deno-dom.test.ts \
  smoke/render/render-html.test.ts smoke/render/render-reveal.test.ts smoke/render/render-callout.test.ts \
  smoke/render/render-code-tools.test.ts smoke/render/render-page-layout.test.ts \
  smoke/site/ smoke/website/ smoke/book/ smoke/crossref/ smoke/self-contained/ smoke/search/ smoke/axe/
cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent 'docs/smoke-all/dashboard/**/*.qmd'   # the <template> in dashboard cards (quoted: smoke-all expands the glob)
cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent 'docs/smoke-all/2024/**/*.qmd'        # one year of the corpus; CI runs it all
QUARTO_LOG_LEVEL=debug package/dist/bin/quarto render tests/docs/callouts.qmd --to html 2>&1 | rg 'Loaded deno-dom-native'
QUARTO_DENO_DOM=/nonexistent QUARTO_LOG_LEVEL=debug package/dist/bin/quarto render tests/docs/callouts.qmd --to html 2>&1 | rg 'Error loading deno-dom-native'
package/dist/bin/quarto run --dev tools/check-runtime-boundary.ts            # OK against Task 8's baseline
```

On the PR: `Smoke Tests` on Linux and Windows, `Parallel Smokes Tests`, `Bundle Test` on three OSes (with the native-plugin assertion), `Runtime Boundary`, and the `parseHtml timing` run linked in the description.

## Review checklist

- [ ] `src/core/deno-dom.ts` is the only file matching `deno_dom/`; the static import is `deno_dom/wasm-noinit`, the dynamic one `deno_dom/native`.
- [ ] `src/core/deno-dom.ts` has no `Deno` token: it writes with `writeTextFile` from `deno_ral/fs.ts` and reads the variable with `env.get` from `deno_ral/env.ts`, as on `main`.
- [ ] `initDenoDom` keeps the two debug messages (`Loaded deno-dom-native`, `Error loading deno-dom-native: ...`) that the gate and the Verification commands rely on.
- [ ] The native branch is only attempted when `DENO_DOM_PLUGIN` is non-empty (so the package never tries to download a plugin).
- [ ] `deno.lock` contains `@b-fuze/deno-dom@0.1.56` and `@denosaurs/plug@1.1.0` (the dynamic import is cached for `--cached-only`), and the diff only adds lines.
- [ ] `quarto.cmd` points at `tools\x86_64\deno_dom\plugin.dll`; the Rust launcher is untouched.
- [ ] `export *` re-exports from `deno_dom/wasm-noinit`; no caller imports `initParser`.
- [ ] The eight importer edits only change the module path (and merge duplicate imports); no DOM call site changed.
- [ ] `parsehtml-timing.yml` on the final head has `workflow_dispatch` as its only trigger; both targets render with `--no-execute`.
- [ ] The PR description has the release-notes summary (Task 1) and the per-OS `parseHtml` table (Task 9).
- [ ] `configuration`'s `DENO_DOM=v0.1.41-alpha-artifacts` is untouched: it names the native plugin release, which `deno-dom-native.ts` in 0.1.56 still targets.
- [ ] The JSR version is pinned exactly (`@0.1.56`), not a range.
- [ ] No new helper duplicates an existing one (`tests/utils.ts`, `tests/verify.ts`, `tests/unit/**/utils.ts`, `src/`); a helper needed by two new test files lives in one shared file.
- [ ] No code outside `src/deno_ral/` reaches `Deno` indirectly (through `globalThis`, `self` or `window`, by destructuring, or through an alias such as `const d = Deno`) to stay out of the ratchet count; a needed `Deno.` access is written as such and the baseline increase is accepted.
- [ ] Comments in `src/` and `tests/` state the current reason only: no plan or PR numbers, no description of what a later PR will change.

## Risks and rollback

- Behaviour differences between deno_dom 0.1.41 and 0.1.56 (selector engine, serialisation, `<template>`) could change HTML output.
  Task 1 lists them; the smoke suites compare rendered output extensively (`ensureHtmlElements`, `ensureHtmlSelectorSatisfies`, snapshots).
  Mitigation if something regresses: pin an intermediate version (0.1.48 is the oldest on JSR) and bisect.
- The native module in the bundle: esbuild handles a dynamically imported module with a top-level `await` either by inlining it behind a lazy initializer or by emitting a chunk.
  Task 6 and the gate run it from an empty `DENO_DIR`; if the bundle cannot load it, renders still work on WASM (slower on large documents) and the gate fails loudly instead of the regression shipping silently.
- `jsr:@denosaurs/plug` enters the release bundle (a few KB never executed, because `DENO_DOM_PLUGIN` is always set).
  PR 20 removes the native path and this dependency.
- Windows dev builds and `quarto.cmd` users switch from WASM (the silent fallback) to the native plugin with Task 5.
  That is the intended configuration; if a Windows-specific native problem appears, `QUARTO_DENO_DOM` pointing at a non-existent path restores WASM per process.
- The timing numbers vary between CI runners; the medians of three runs per OS are the baseline, and PR 20 compares like with like (same workflow, same runner labels).
- Rollback: revert the commits; the `deno.land/x` entry and the inline FFI code return, and the lock entries added here become unused.

## Decisions needed

1. **How the timing workflow first runs** (the executor's to settle, `OPEN-DECISIONS.md` row "PR 05 Task 7 and PR 20's gate"). A `workflow_dispatch` workflow that exists only on the PR branch cannot be dispatched.
   - **A (recommended; Tasks 7 and 9 as written):** a temporary `pull_request` trigger limited to the workflow's own two paths, removed in the PR's last commit.
     One PR; every push while the trigger exists starts three timing jobs.
   - **B:** land `tools/parsehtml-timing.sh` and the workflow first in a small PR of their own (Task 7 without the `pull_request` block; on `main` its step `Native plugin is loaded` fails on Windows until Task 5, so that PR also carries Task 5).
     Task 9 then gains a `Step (maintainer): Dispatch` (`gh workflow run parsehtml-timing.yml --repo quarto-dev/quarto-cli --ref rt/05-deps-deno-dom-jsr -f runs=3`) in place of the trigger, and its Step 3 looks for a `workflow_dispatch` run on the head SHA.

Not changed because (review items closed here): the native path is exercised in the bundle and in dev mode with `--cached-only` (Tasks 4 and 6, gate assertion); the 0.1.41 → 0.1.56 differences are read and `<template>` is pinned (Tasks 1 and 2); the `quarto.cmd` path is fixed (Task 5; it was pre-existing); the `parseHtml` baseline on the native plugin is recorded per OS (Tasks 7 and 9, decision 6); the importers move to the seam before the map edit, and the lock update follows it (Tasks 3 and 4).

## Execution log
