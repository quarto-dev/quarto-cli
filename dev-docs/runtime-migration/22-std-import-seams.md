# PR 22: `colors`, `flags` and `encoding` seams in `src/deno_ral/`; the import map is the seam for the other std modules

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task.
> Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Route the three std modules that need a Quarto-owned seam (`fmt/colors`, `flags`, `encoding/base64`+`hex`) through `src/deno_ral/` in `src/` and `package/src`, add the `tools/rewrite-import-specifier.sh` tool PR 23 reuses, and record, for every other std module, why the import-map key is its seam and which plan reimplements the ones that call `Deno.*` internally.
**Phase:** 1 (lands right after PR 08).
**Depends on:** PR 04 (`src/deno_ral/semver.ts` and the semver importers), PR 02 (ratchet).
**Unblocks:** PR 10, 11, 12, 13 (landing order: the codemods run after the seams exist), PR 23 (rewrite tool), PR 24, PR 25.
**Branch:** `rt/22-std-import-seams`.
**Suggested executor:** Sonnet.
Two new re-export modules, one extended, a scripted specifier rewrite and a type-check; nothing to design.
**Size:** L by file count (about 50 files: 3 layer files, 1 tool script, 44 importer files, 2 docs); mechanical.
3 layer files, 1 tool script, 44 import lines in `src/` and `package/src` (29 `fmt/colors` including the two `jsr:` URLs, 3 `flags`, 12 `encoding`), the rules doc and the baseline.
**Ships on:** Deno; the existing test suite must stay green.

## Spec

### Context

Assessment section 11, module plan row "`colors.ts`, `semver.ts`, `base64` in `encoding.ts`, `flags.ts`, `asserts` (tests)".
The review (section 4, PR 22; S1) found the first draft's eleven re-export files of little value: the import map already maps every bare std specifier (`fmt/`, `log`, `io/`, …) in one place, and PR 26's resolver maps the same keys for Node.
A seam file is worth having only where Quarto expects to change the implementation or its behaviour on Node, and the real Phase 3 risk is std modules that call `Deno.*` at runtime, which no re-export fixes.

So this PR keeps three seams:

| Seam | Importers today (`main` at `b86f98d`) | Why a Quarto file |
|---|---|---|
| `src/deno_ral/colors.ts` (`fmt/colors`; PR 27b Task 4b adds `setColorEnabled(!noColor())`) | 26 in `src/`, `package/src/util/git.ts`; plus `package/src/common/import-report/find-bad-imports.ts:2` and `find-bad-types-constants.ts:2` through a pinned `jsr:/@std/fmt@^0.224.0/colors` URL | `@std/fmt/colors` decides colour from `globalThis.Deno?.noColor` (`colors.ts:58` at 1.0.6), which does not exist on Node: colours would ignore `NO_COLOR` there. PR 27b adds `setColorEnabled(!noColor())` in this one file. |
| `src/deno_ral/flags.ts` (`flags`) | `src/quarto-core/profile.ts`, `src/core/log.ts`, `src/core/main.ts` (and `src/command/render/latexmk/quarto-latexmk.ts`, deleted by PR 39, decision 9) | `@std/flags` is deprecated in favour of `@std/cli`'s `parseArgs`; one file to switch. |
| `src/deno_ral/encoding.ts` (`encoding/base64`, `encoding/hex`), already exists with base64 | 12 files in `src/` | Node has native base64/hex (`Buffer`, `Uint8Array.fromBase64`); one file to switch, and the unreferenced `src/core/encode-metadata.ts:6` imports a name (`encode`) that `@std/encoding` 1.x no longer has. |
| `src/deno_ral/semver.ts` | done by PR 04 | verified here only |

Every other std module stays behind its import-map key, which is its seam (PR 26's `tools/node-bundle/import-map.mjs` resolves the same keys to `@jsr/std__*` on Node).
The table below is the inventory PR 25's hidden-dependency check reads, and the source of the std boundary rule's allow-list: PR 02's scanner (`kStdAllowListed`, `02-runtime-boundary-check.md` "The std boundary rule") does not count a direct import of a row whose owner is "import map"; every other std import counts, including `log/file-handler` and `dotenv` (`load`).
A change to the "Owner" column of a row is mirrored in `kStdAllowListed` in the same PR.

| Import-map key | Runtime `Deno.*` inside the std module? | Owner |
|---|---|---|
| `log`, `log/logger`, `log/base-handler` | no | import map |
| `log/file-handler` | yes: `FileHandler.setup()` calls `Deno.openSync` | PR 20b (own `FileHandler` in `deno_ral/log.ts`) |
| `dotenv` (`load`) | yes: `Deno.readTextFile`, `Deno.errors.NotFound`, and `parse()`'s `${VAR}` expansion reads `Deno.env.get` | PR 20b (own `loadDotenv`/`parseDotenv` in `src/quarto-core/dotenv.ts`) |
| `dotenv/stringify` | no | import map |
| `io/read-lines` with `Deno.stdin` (`src/command/create/cmd.ts:259`) | the call site passes `Deno.stdin` | PR 08 (`readStdinLines()`) |
| `io/read-all`, `io/write-all`, `io/copy`, `io/read-lines` (other readers) | no (only JSDoc mentions `Deno`) | import map |
| `fmt/printf` | `Deno.inspect` for `%i`/`%I` and in its bad-argument message; Quarto's only use is `sprintf("%<n>d: ", …)` (`src/core/text.ts:79`) | import map; listed in PR 25's inventory as a known non-issue |
| `async`, `crypto/crypto`, `datetime/parse`, `streams/text-line-stream`, `media_types` | no | import map |
| `path`, `fs/*` | `fs/*` is all `Deno.*` | `src/deno_ral/path.ts`, `fs.ts` already; `fs.ts` on `node:fs` is PR 27 |
| `testing/asserts` | no | `tests/asserts.ts` (PR 02); the test tree migrates in PR 23; `src/core/cache/cache.ts:9` gets a local `assert` in PR 18; the other eight `src` importers have no owner yet (Decisions needed 1) |
| `@std/assert` (added by PR 02, `jsr:@std/assert@0.224.0`; PR 31 bumps it to 1.x) | no | `tests/asserts.ts` only (PR 02); counted everywhere else (`kStdModules`), so tests reach it through the seam |

### Scope

In: `src/deno_ral/colors.ts`, `src/deno_ral/flags.ts`, `encoding.ts` extended with hex; rewriting the 44 importers in `src/` and `package/src` (the two `jsr:` URLs included); fixing `encode-metadata.ts`; `tools/rewrite-import-specifier.sh`; rules doc; baseline.
Out: `tests/asserts.ts` and every test file (PR 02 adds the seam, PR 23 migrates the tests); seams for the import-map-only modules above; `quarto-latexmk.ts` (PR 39 deletes it); `yaml` (js-yaml, PR 03); the julia subtree; the `build-ts-extension` fixture.

### Interfaces

```ts
// src/deno_ral/colors.ts (new)
export * from "fmt/colors"; // bold, red, blue, dim, italic, brightGreen, rgb24, stripAnsiCode, setColorEnabled, ...

// src/deno_ral/flags.ts (new)
export { parse } from "flags";
export type { Args } from "flags";

// src/deno_ral/encoding.ts (extended)
export { decodeBase64, encodeBase64 } from "encoding/base64";
export { decodeHex, encodeHex } from "encoding/hex";
```

Rewrite tool:

```bash
# tools/rewrite-import-specifier.sh <old-specifier> <replacement-relative-to-repo-root> [dir...]
# Rewrites `from "<old-specifier>"` in every .ts under the given dirs (default: src package/src tests)
# to a relative import of the replacement file. Skips src/deno_ral, extension subtrees, and
# tests/smoke/build-ts-extension. Prints the files it changed.
```

### Files

- Create: `src/deno_ral/colors.ts`, `src/deno_ral/flags.ts`, `tools/rewrite-import-specifier.sh`.
- Modify: `src/deno_ral/encoding.ts`; `src/core/encode-metadata.ts:6`; the 44 importer files (import line only); `package/src/common/import-report/find-bad-imports.ts:2`, `find-bad-types-constants.ts:2`; `.claude/rules/typescript/deno-ral.md`; `tools/runtime-boundary-baseline.json`.

### Acceptance criteria

- `grep -rnE 'from "(fmt/colors|flags|encoding/base64|encoding/hex)"' src package/src --include=*.ts | grep -v '^src/deno_ral/' | grep -v extension-subtrees | grep -v 'render/latexmk/quarto-latexmk.ts'` prints nothing.
- `grep -rn 'from "jsr:\|from "https://deno.land/std' package/src --include=*.ts` prints nothing.
- `cd src && ../package/dist/bin/tools/x86_64/deno check --unstable-kv --import-map=import_map.json quarto.ts` → exit 0; `package/src/quarto-bld --help` → command list.
- `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent $(find unit/ -name '*.test.ts') smoke/render/render-html.test.ts` passes.
- Ratchet: `src` std-import files lower by the number of files whose only counted std imports were these three (the tool prints it; allow-listed imports such as `io/*` or `async` in the same file do not keep it counted), `package/src` std-import files from 3 to 0 (`find-bad-imports.ts`, `find-bad-types-constants.ts`, `util/git.ts`; `util/utils.ts`'s `io/write-all` is allow-listed and PR 24 converts it anyway); `Deno.` counts unchanged; baseline committed.

## Plan

### Task 1: The rewrite tool

**Files:**
- Create: `tools/rewrite-import-specifier.sh`

- [x] **Step 1: Write it**

```bash
#!/usr/bin/env bash
# rewrite-import-specifier.sh
#
# Copyright (C) 2026 Posit Software, PBC
#
# Usage: tools/rewrite-import-specifier.sh <old-specifier> <replacement-path> [dir ...]
#   old-specifier     exact module specifier as written in import statements, e.g. fmt/colors
#   replacement-path  repo-relative path of the module to import instead, e.g. src/deno_ral/colors.ts
#   dir ...           directories to scan (default: src package/src tests)
# Rewrites every `from "<old-specifier>"` into a relative import of <replacement-path>.
# Skips src/deno_ral, extension subtrees and the build-ts-extension fixture.
set -euo pipefail
old="$1"; shift
new="$1"; shift
dirs=("$@"); [[ ${#dirs[@]} -eq 0 ]] && dirs=(src package/src tests)

grep -rlF --include='*.ts' "from \"${old}\"" "${dirs[@]}" \
  | grep -v '^src/deno_ral/' \
  | grep -v 'extension-subtrees' \
  | grep -v '^tests/smoke/build-ts-extension/' \
  | sort -u \
  | while read -r f; do
      rel=$(python3 -c "import os,sys; print(os.path.relpath(sys.argv[1], os.path.dirname(sys.argv[2])))" "$new" "$f")
      case "$rel" in ../*) ;; *) rel="./$rel" ;; esac
      # GNU sed; on macOS install gsed or run with: sed -i '' ...
      sed -i "s#from \"${old}\"#from \"${rel}\"#g" "$f"
      echo "$f"
    done
```

```bash
chmod +x tools/rewrite-import-specifier.sh
```

(`grep -F` so specifiers with `/` or `.` match literally; the `sed` pattern uses `#` delimiters, so specifiers must not contain `#`.)

- [x] **Step 2: Dry check without writing**

Run: `grep -rlF --include='*.ts' 'from "flags"' src package/src | grep -v '^src/deno_ral/' | sort` Expected: `src/command/render/latexmk/quarto-latexmk.ts`, `src/core/log.ts`, `src/core/main.ts`, `src/quarto-core/profile.ts`.

- [x] **Step 3: Write check on one `src` and one `package/src` file**

```bash
tools/rewrite-import-specifier.sh flags src/deno_ral/flags.ts src/core/log.ts
tools/rewrite-import-specifier.sh fmt/colors src/deno_ral/colors.ts package/src/util/git.ts
git diff --stat -- src/core/log.ts package/src/util/git.ts
git diff -- src/core/log.ts package/src/util/git.ts
git checkout -- src/core/log.ts package/src/util/git.ts
```

Expected: each tool command prints its input file; the stat shows one changed line in each file and the diff shows only its import line. Restore both probe edits so Task 3 owns the importer rewrites.

- [x] **Step 4: Commit**

```bash
git add tools/rewrite-import-specifier.sh
git commit -m "tools: add rewrite-import-specifier.sh for routing std imports through deno_ral"
```

### Task 2: The three seams

**Files:** `src/deno_ral/colors.ts`, `src/deno_ral/flags.ts`, `src/deno_ral/encoding.ts`

- [x] **Step 1: Create `colors.ts` and `flags.ts`**

```ts
/*
 * colors.ts
 *
 * Copyright (C) 2026 Posit Software, PBC
 *
 * Terminal colours. @std/fmt/colors decides whether to colour from
 * globalThis.Deno?.noColor; PR 27b makes this file call
 * setColorEnabled(!noColor()) so NO_COLOR is honoured on Node too.
 */

export * from "fmt/colors";
```

```ts
/*
 * flags.ts
 *
 * Copyright (C) 2026 Posit Software, PBC
 *
 * Command-line flag parsing (@std/flags, deprecated upstream in favour of
 * @std/cli parseArgs; switch here).
 */

export { parse } from "flags";
export type { Args } from "flags";
```

- [x] **Step 2: Extend `encoding.ts`**

```ts
/*
 * encoding.ts
 *
 * Copyright (C) 2020-2024 Posit Software, PBC
 */

export { decodeBase64, encodeBase64 } from "encoding/base64";
export { decodeHex, encodeHex } from "encoding/hex";
```

(`fs.ts` and `io.ts` carry a copy-pasted `encoding.ts` title line in their headers; fix the title to the file name while here.)

- [x] **Step 3: Type-check the layer**

Run: `cd src && ../package/dist/bin/tools/x86_64/deno check --unstable-kv --import-map=import_map.json deno_ral/colors.ts deno_ral/flags.ts deno_ral/encoding.ts` Expected: exit 0.

- [x] **Step 4: Commit**

```bash
git add src/deno_ral/colors.ts src/deno_ral/flags.ts src/deno_ral/encoding.ts src/deno_ral/fs.ts src/deno_ral/io.ts
git commit -m "deno_ral: colors and flags seams; hex in encoding"
```

### Task 3: Rewrite `src/` and `package/src`

- [x] **Step 1: colors**

```bash
tools/rewrite-import-specifier.sh fmt/colors src/deno_ral/colors.ts src package/src
tools/rewrite-import-specifier.sh 'jsr:/@std/fmt@^0.224.0/colors' src/deno_ral/colors.ts package/src
```

Expected: 27 files printed by the first command (26 `src/` + `package/src/util/git.ts`), 2 by the second (`find-bad-imports.ts`, `find-bad-types-constants.ts`).
`src/core/text.ts` keeps `import { rgb24 } from "../deno_ral/colors.ts"`-style imports working since `colors.ts` re-exports everything.

- [x] **Step 2: flags**

```bash
tools/rewrite-import-specifier.sh flags src/deno_ral/flags.ts src
git checkout -- src/command/render/latexmk/quarto-latexmk.ts
```

Expected: 4 files printed; the standalone `quarto-latexmk.ts` entry is restored (PR 39 deletes it; decision 9).

- [x] **Step 3: base64 and hex**

```bash
tools/rewrite-import-specifier.sh encoding/base64 src/deno_ral/encoding.ts src
tools/rewrite-import-specifier.sh encoding/hex src/deno_ral/encoding.ts src
```

Expected: 11 + 1 files (`encode-metadata.ts` among the 11; `publish.ts` is the hex one).
Then fix the name in the unreferenced `src/core/encode-metadata.ts:6` by hand (`encode` does not exist in `@std/encoding` 1.x):

```ts
import { encodeBase64 as base64Encode } from "../deno_ral/encoding.ts";
```

- [x] **Step 4: semver (verification only)**: dropped (decided 2026-11-17, `OPEN-DECISIONS.md` row "PR 22, dependency on PR 04 and Decision 1"); PR 04 owns this check and the semver alternative of the first acceptance grep. `src` still imports `semver/mod.ts` until PR 04 lands.

- [x] **Step 5: Type-check and render**

Run: `cd src && ../package/dist/bin/tools/x86_64/deno check --allow-import --unstable-kv --import-map=import_map.json quarto.ts` → exit 0.
Run: `package/dist/bin/tools/x86_64/deno check --allow-import --unstable-kv --import-map=src/import_map.json package/src/bld.ts package/src/common/import-report/find-bad-imports.ts package/src/common/import-report/find-bad-types-constants.ts` → exits 1 with exactly these 4 known baseline errors (same files/lines); any other error is a failure: `dependencies.ts:100:183` TS18046, `update-html-dependencies.ts:1372:9` TS7053, `update-html-dependencies.ts:1373:7` TS7053, and `update-html-dependencies.ts:1373:18` TS7053.
Run: `package/src/quarto-bld --help | head -3` → command list.
Run: the first acceptance grep → nothing.
Run: `package/dist/bin/quarto render tests/docs/minimal.qmd --to html` → renders.

- [x] **Step 6: Commit**

```bash
git add src package/src
git commit -m "route fmt/colors, flags and encoding imports through src/deno_ral"
```

### Task 3b: Shared `assert` for the eight remaining `src` importers

**Files:** `src/core/lib/error.ts`, `tests/unit/core/lib/error.test.ts`, and the eight files named in Decisions needed 1.

- [x] **Step 1: Add the shared assertion and its unit test**

Add to `src/core/lib/error.ts`:

```ts
export function assert(
  condition: unknown,
  msg = "Assertion failed",
): asserts condition {
  if (!condition) {
    throw new InternalError(msg);
  }
}
```

The unit test calls `assert(true)` and checks that `assert(false)` throws `InternalError`. Run it with `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent unit/core/lib/error.test.ts`; expected: `ok | 1 passed | 0 failed`.

- [x] **Step 2: Rewrite exactly the eight importers**

```bash
tools/rewrite-import-specifier.sh testing/asserts src/core/lib/error.ts src/command/convert/jupyter.ts src/command/render/pandoc-html.ts src/command/render/pandoc.ts src/core/esbuild.ts src/format/dashboard/format-dashboard.ts src/format/html/format-html.ts src/project/project-shared.ts src/publish/huggingface/huggingface.ts
```

Expected: the eight input files are printed. `src/core/cache/cache.ts` is not passed to the tool and remains PR 18's importer.
Merge `assert` into the existing `error.ts` imports in `pandoc-html.ts`, `pandoc.ts` and `format-dashboard.ts` rather than leaving duplicate imports.

- [x] **Step 3: Verify**

Run the unit test again and `cd src && ../package/dist/bin/tools/x86_64/deno check --allow-import --unstable-kv --import-map=import_map.json quarto.ts`; both pass.
`grep -rn 'from "testing/asserts"' src --include=*.ts` prints only `src/core/cache/cache.ts:9`.
The `src` std-import count drops by eight more; Task 4 owns the baseline update.

- [x] **Step 4: Commit**

```bash
git add src/core/lib/error.ts tests/unit/core/lib/error.test.ts src/command/convert/jupyter.ts src/command/render/pandoc-html.ts src/command/render/pandoc.ts src/core/esbuild.ts src/format/dashboard/format-dashboard.ts src/format/html/format-html.ts src/project/project-shared.ts src/publish/huggingface/huggingface.ts dev-docs/runtime-migration/22-std-import-seams.md
git commit -m "core/lib: share assert with the remaining src importers"
```

### Task 4: Ratchet and docs

- [x] **Step 1:** `quarto run --dev tools/check-runtime-boundary.ts --update-baseline` → std-import counts lower for `src` and `package/src` (`package/src` to 0); `Deno.` counts unchanged.
- [x] **Step 2:** In `.claude/rules/typescript/deno-ral.md`, add rows for `colors.ts`, `flags.ts` (and `semver.ts` if PR 04 did not add it), extend the `encoding.ts` row with `decodeHex`, `encodeHex`, and add under "Why Use deno_ral": `Other std modules are imported by their import-map key (log, io/*, async, crypto, datetime, streams, dotenv/stringify, fmt/printf, media_types): the import map is their seam, and the runtime boundary ratchet (tools/check-runtime-boundary.ts, kStdAllowListed) does not count them. Do not import @std/log's FileHandler or @std/dotenv's load (they call Deno.* internally; the ratchet counts them): use deno_ral/log.ts FileHandler and quarto-core/dotenv.ts (PR 20b).`
- [x] **Step 3: Commit**

```bash
git add tools/runtime-boundary-baseline.json .claude/rules/typescript/deno-ral.md
git commit -m "ratchet after the std seams; document which std modules have a seam"
```

## Verification

- Acceptance greps → empty.
- `deno check --allow-import` of `src/quarto.ts` → exit 0; of the `package/src` entries → only the four baseline errors of Task 3 Step 5 (same files and lines); `quarto-bld --help` → works.
- `cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent $(find unit/ -name '*.test.ts') smoke/render/render-html.test.ts` → pass.
- `quarto run --dev tools/check-runtime-boundary.ts` → passes at the new baseline.

## Review checklist

- [ ] Only import lines changed in the rewritten files (`git diff -U0 upstream/main...HEAD -- src package/src | grep '^[-+]' | grep -v '^[-+][-+]' | grep -v 'import\|from \|^[-+]$'` prints only the expected non-import changes: the new `colors.ts` and `flags.ts` headers, the `io.ts` header line, `assert` in `src/core/lib/error.ts`, and the Hugging Face `throwUnableToPublish` replacing its `assert`; review those separately). The filter also drops any changed line containing `import` or `from `, so read the import lines in the full diff: `encode-metadata.ts` is the one whose imported name changes (`encode` to `encodeBase64`, alias `base64Encode` kept).
- [ ] Every import that changed keeps its original names and type-only status (an `import type` stays `import type`; PR 02b forbids value imports of types).
- Not checked here: "no semver importer outside `src/deno_ral/semver.ts`" moved to PR 04, which owns it (see Task 3 Step 4).
- [ ] `quarto-latexmk.ts`, the build-ts-extension fixture and the julia subtree are untouched.
- [ ] The inventory table in this plan matches what PR 20b and PR 08 actually replace, and its "import map" rows for modules in `kStdModules` equal PR 02's `kStdAllowListed` (`media_types` is a deno.land/x package, outside the scanner; with `log/file-handler` in `kStdCountedExceptions`).

## Risks and rollback

- Relative-path mistakes are caught by `deno check` of `src/quarto.ts` and the `package/src` entries.
- macOS `sed -i` syntax differs; run the tool on Linux or with GNU sed (`brew install gnu-sed`, use `gsed`).
- Rollback: revert the four commits; the tool is self-contained.

## Decisions needed

1. **Decided 2026-12-01 (found 2026-10-21 while amending PR 02): this PR owns them; see Task 3b, which rewrites the eight files by explicit path (a run over `src` would also rewrite `cache.ts`, left to PR 18). Question: who removes `testing/asserts` from the eight `src` files other than `cache.ts`.** Each one imports only `assert` from `"testing/asserts"`: `src/command/convert/jupyter.ts`, `src/command/render/pandoc-html.ts`, `src/command/render/pandoc.ts`, `src/core/esbuild.ts`, `src/format/dashboard/format-dashboard.ts`, `src/format/html/format-html.ts`, `src/project/project-shared.ts`, `src/publish/huggingface/huggingface.ts`.
   Verify on current `main` with `grep -rn 'from "testing/asserts"' src --include=*.ts`, which prints nine lines with `cache.ts`.
   `testing/*` is counted by PR 02's std boundary rule, `src` cannot import `tests/asserts.ts`, and no plan names these files, so PR 25's zero in `src` fails on them.
   Recommendation, written into Task 3b: this PR owns them, with one shared `assert(condition, msg)` that throws `InternalError` (`src/core/lib/error.ts`), the same body PR 18 gives `cache.ts` locally, and `tools/rewrite-import-specifier.sh` given the eight paths explicitly.
   The `src` std-import baseline then drops by 8 here.
   PR 18 could import the shared helper instead of its local copy if it lands after this PR.
   Decided by the plan coordinator at step 0.

Not changed because: the first draft's other eight seams (`dotenv`, `crypto`, `async`, `datetime`, `streams`, `fmt`, `media-types`, extended `io`/`log`) were re-exports that only moved specifiers across ~240 files; the import map already is that seam, and the two modules with internal `Deno.*` among them are reimplemented in PR 20b, not re-exported.

## Execution log

### Step 0 (2026-12-01, base `74b5e51ed`)

- Dependency: PR 08 merged as #15435. No `rt/22-*` PR, no open PR touching the migration docs.
- Importers on `main` (`grep -rlE 'from "<spec>"' src package/src`, `src/deno_ral` and `extension-subtrees` excluded): `fmt/colors` 27 (26 `src` + `package/src/util/git.ts`), `jsr:/@std/fmt@^0.224.0/colors` 2 (`package/src/common/import-report/find-bad-imports.ts:2`, `find-bad-types-constants.ts:2`), `flags` 4, `encoding/base64` and `encoding/hex` 12 together, `testing/asserts` 9. Same as the plan.
- `src/core/encode-metadata.ts:6` still imports `encode as base64Encode`: same. `src/deno_ral/fs.ts` has its own title; `io.ts` carries the `encoding.ts` title: same as the details row.
- `kStdAllowListed` in `tools/check-runtime-boundary.ts:82-92` equals the table's "import map" rows for std modules (`media_types` is deno.land/x, outside the scanner) (`async`, `crypto`, `datetime`, `streams`, `io/`, `log`, `fmt/printf`, `dotenv/stringify`); `log/file-handler` is in `kStdCountedExceptions`.
- No tool on `main` rewrites import specifiers (`tools/codemod-deno-ral.ts` rewrites `Deno.*` members only), so the shell tool of Task 1 stays.
- Audit of the plan's code blocks: no helper duplicates an existing one; no `Deno`/`globalThis` access in code; one code comment names a PR (`colors.ts` header, Task 2 step 1: state the current reason only, per the details row); no `Deno.*` call in code for `src`.
- Baseline: from `src`, `deno check --allow-import --unstable-kv --import-map=import_map.json quarto.ts` passes with no error; `quarto-bld.cmd --help | grep -c prepare-dist` prints 2.
- Amendments are the `OPEN-DECISIONS.md` rows for PR 22 (details, Task 1 step 1, Tasks 2–4). Decision 1 was decided 2026-12-01: PR 22 owns the eight `testing/asserts` importers (row "Decision 1 and a new Task 3b").

### Task 1 (2026-12-01)

- Step 1 created `tools/rewrite-import-specifier.sh` with the Task 1 `OPEN-DECISIONS.md` amendments: the `node:path` POSIX relative-path line and `sed -b -i`. `chmod +x tools/rewrite-import-specifier.sh` and `bash -n tools/rewrite-import-specifier.sh` both exited 0; the syntax check printed nothing. After staging, `git ls-files -s tools/rewrite-import-specifier.sh` showed mode `100755`.
- Step 2 ran `grep -rlF --include='*.ts' 'from "flags"' src package/src | grep -v '^src/deno_ral/' | sort`, which printed exactly:
  ```text
  src/command/render/latexmk/quarto-latexmk.ts
  src/core/log.ts
  src/core/main.ts
  src/quarto-core/profile.ts
  ```
- Step 3 ran the two single-file write probes added to this task by the Windows amendment. They printed `src/core/log.ts` and `package/src/util/git.ts`; `git diff --stat -- src/core/log.ts package/src/util/git.ts` printed:
  ```text
   package/src/util/git.ts | 2 +-
   src/core/log.ts         | 2 +-
   2 files changed, 2 insertions(+), 2 deletions(-)
  ```
  The full diff contained only these import-line changes:
  ```diff
  -import { Args } from "flags";
  +import { Args } from "../deno_ral/flags.ts";
  -import * as colors from "fmt/colors";
  +import * as colors from "../../../src/deno_ral/colors.ts";
  ```
  Both probe files were restored. `git status --short` then showed only the new rewrite tool before the plan updates.
- No formatter was run for the shell tool. No importer rewrite was retained in this task; Tasks 2, 3, 3b and 4 remain outstanding.

### Task 2 (2026-12-01)

- Steps 1–2 created `src/deno_ral/colors.ts` and `flags.ts`, added the hex re-exports to `encoding.ts`, and corrected the `io.ts` header title. As directed by the details amendment, the `colors.ts` header states the current reason without naming PR 27b, and `fs.ts` was left unchanged and out of the commit.
- Step 3 ran the Windows type-check with the required `--allow-import` amendment:
  ```bash
  cd src && ../package/dist/bin/tools/x86_64/deno.exe check --allow-import --unstable-kv --import-map=import_map.json deno_ral/colors.ts deno_ral/flags.ts deno_ral/encoding.ts
  ```
  It exited 0 and printed:
  ```text
  Check deno_ral/colors.ts
  Check deno_ral/flags.ts
  Check deno_ral/encoding.ts
  ```
- The conditional import-type codemod check does not apply: README "The sequence" marks PR 02b `planned` and `tools/codemod-import-type.ts` is absent. An exploratory invocation reported `ERROR: quarto run: script 'tools/codemod-import-type.ts' not found`; it changed no files.
- Formatting was scoped to the four TypeScript files changed by this task. Before and after `package/dist/bin/tools/x86_64/deno.exe fmt src/deno_ral/colors.ts src/deno_ral/flags.ts src/deno_ral/encoding.ts src/deno_ral/io.ts`, `git diff --shortstat -- <those four paths>` printed `4 files changed, 24 insertions(+), 1 deletion(-)`; the formatter printed `Checked 4 files`. `git diff --check` exited 0 with no output.
- Tasks 3, 3b and 4 remain outstanding.

### Task 3 (2026-12-01)

- Steps 1–3 ran the rewrite tool with the amended scope. The final `fmt/colors` invocation printed the expected 27 files; the pinned `jsr:` invocation printed `find-bad-imports.ts` and `find-bad-types-constants.ts`; base64 printed the expected 11 files; and hex printed only `src/publish/common/publish.ts`. The flags command used the three explicit amended paths and printed exactly:
  ```text
  src/core/log.ts
  src/core/main.ts
  src/quarto-core/profile.ts
  ```
  `src/command/render/latexmk/quarto-latexmk.ts` was not passed to the tool and remains unchanged. `src/core/encode-metadata.ts` now imports `encodeBase64 as base64Encode` from `../deno_ral/encoding.ts`.
- Step 4 was dropped by the PR 22 dependency decision; no semver command or rewrite was run.
- An initial `fmt/colors` invocation printed the same expected 27 files and made the expected 27 one-line edits, but the tool harness timed out after 120 seconds. `git diff --shortstat` then reported `27 files changed, 27 insertions(+), 27 deletions(-)`. The final rerun used a 600-second timeout, exited 0 and printed the same 27 files.
- Formatting was scoped with `package/dist/bin/tools/x86_64/deno.exe fmt $(git diff --name-only -- src package/src)`. Before formatting, `git diff --shortstat -- src package/src` printed `40 files changed, 46 insertions(+), 46 deletions(-)`; the formatter checked 40 files but changed unrelated code, after which the same command printed `40 files changed, 347 insertions(+), 336 deletions(-)`. All 40 files were restored and Steps 1–3 were rerun to discard every unrelated formatter hunk. The final shortstat returned to `40 files changed, 46 insertions(+), 46 deletions(-)`. `git diff --check` printed nothing, and the import-only diff filter printed nothing (its final grep exited 1 as expected).
- Step 5 ran the main source check with the Windows `--allow-import` amendment:
  ```bash
  cd src && ../package/dist/bin/tools/x86_64/deno.exe check --allow-import --unstable-kv --import-map=import_map.json quarto.ts
  ```
  It exited 0 and printed `Check quarto.ts`.
- The package check also used `--allow-import`. As now recorded in Step 5, it exited 1 with exactly the four accepted baseline errors and no others:
  ```text
  TS18046 package/src/common/dependencies/dependencies.ts:100:183
  TS7053 package/src/common/update-html-dependencies.ts:1372:9
  TS7053 package/src/common/update-html-dependencies.ts:1373:7
  TS7053 package/src/common/update-html-dependencies.ts:1373:18
  Found 4 errors.
  ```
  The baseline was verified separately on a clean detached checkout of HEAD `65bfcb162`: the identical command produced the same four errors at the same locations. Neither file is touched by Task 3.
- `package/src/quarto-bld.cmd --help | grep prepare-dist` exited 0 and listed `prepare-dist` plus `validate-bundle`. The acceptance grep without the dropped semver alternative printed nothing (exit 1 from the final grep, as expected).
- `package/dist/bin/quarto.cmd render tests/docs/minimal.qmd --to html` exited 0 and printed `Output created: minimal.html` after `Check src/quarto.ts`. The generated untracked `tests/docs/minimal.html` was removed.
- Step 6 stages only the 40 rewritten files named by the tool, including the hand-fixed `src/core/encode-metadata.ts`, plus this plan file; it does not use `git add src package/src`. Tasks 3b and 4, the full Verification suite and wrap-up remain outstanding.

### Task 3b (2026-12-01)

- Step 1 created `tests/unit/core/lib/error.test.ts` before adding the helper. The first `run-tests.ps1 --agent unit/core/lib/error.test.ts` invocation exited 1 at module type-checking with `TS2305: Module .../src/core/lib/error.ts has no exported member 'assert'`. This was the characterisation start, not a failing behaviour test. After adding the exported `assert(condition, msg = "Assertion failed"): asserts condition` helper, the same test passed.
- Step 2 ran the rewrite command with the eight explicit input paths. It exited 0 and printed exactly:
  ```text
  src/command/convert/jupyter.ts
  src/command/render/pandoc.ts
  src/command/render/pandoc-html.ts
  src/core/esbuild.ts
  src/format/dashboard/format-dashboard.ts
  src/format/html/format-html.ts
  src/project/project-shared.ts
  src/publish/huggingface/huggingface.ts
  ```
  The existing `error.ts` imports in `pandoc-html.ts`, `pandoc.ts` and `format-dashboard.ts` now include `assert`; none has a duplicate import.
- Formatting was scoped to the ten TypeScript files changed by this task. Tracked-diff `git diff --shortstat` before formatting printed `9 files changed, 17 insertions(+), 11 deletions(-)`; after `package/dist/bin/tools/x86_64/deno.exe fmt <those ten files>` it printed `9 files changed, 18 insertions(+), 12 deletions(-)`. The formatter's unrelated parentheses change in `pandoc-html.ts` was reverted, returning the tracked shortstat to `9 files changed, 17 insertions(+), 11 deletions(-)`; its change to the new test's own lines was kept. `git diff --check` exited 0 with no output.
- Step 3 reran `run-tests.ps1 --agent unit/core/lib/error.test.ts`, which exited 0 and printed `ok | 1 passed | 0 failed (243ms)`. The amended Windows source check
  ```bash
  cd src && ../package/dist/bin/tools/x86_64/deno.exe check --allow-import --unstable-kv --import-map=import_map.json quarto.ts
  ```
  exited 0 and printed `Check quarto.ts`. `grep -rn 'from "testing/asserts"' src --include=*.ts` printed only `src/core/cache/cache.ts:9:import { assert } from "testing/asserts";`.
- The optional pre-update ratchet measurement exposed a runner deviation: `package/dist/bin/quarto.cmd run --dev tools/check-runtime-boundary.ts` exited 1 after printing only `Check src/quarto.ts`, with no boundary diagnostic. Direct execution of the same tool with
  ```bash
  package/dist/bin/tools/x86_64/deno.exe run --allow-all --import-map=src/import_map.json tools/check-runtime-boundary.ts
  ```
  exited 0 and printed `src 85 (baseline 85) 8 (baseline 49)`, `package/src 207 (baseline 207) 0 (baseline 3)`, unchanged `Deno.*` counts in every other scope, and `OK: no count exceeds the baseline.` This confirms the expected additional eight-file `src` drop without updating the baseline; Task 4 owns that update and the wrapper deviation remains to be rechecked there.
- Step 4 stages the helper, its test, the eight explicit rewrites and this plan file. Task 4, the full Verification suite and wrap-up remain outstanding.

### Task 4 (2026-12-01)

- Step 1's `--update-baseline` result was already present on resume and was retained: `src.stdImportFiles` dropped from 49 to 8 and `package/src.stdImportFiles` from 3 to 0. The baseline diff left every `denoCalls` count unchanged.
- Step 2 added the `colors.ts`, `flags.ts` and `encoding.ts` rows and the import-map-seam paragraph. Two approved deviations from the step's wording were needed: no `encoding.ts` row existed, so one was added rather than extended; the `semver.ts` row was skipped because `src/deno_ral/semver.ts` is absent and PR 04 has not landed. Every listed export was checked against its source module.
- The wrapper that failed without a diagnostic in Task 3b now passed. `package/dist/bin/quarto.cmd run --dev tools/check-runtime-boundary.ts` exited 0 and printed:
  ```text
  scope         Deno.* calls            std-import files
  src           85 (baseline 85)        8 (baseline 8)
  src-js        7 (baseline 7)          0 (baseline 0)
  resources     12 (baseline 12)        1 (baseline 1)
  package/src   207 (baseline 207)      0 (baseline 0)
  tests         775 (baseline 775)      176 (baseline 176)
  OK: no count exceeds the baseline.
  ```
- No formatter was run: this task changed no code files. The full Verification suite and coordinator wrap-up remain outstanding.

### Review fixes (2026-12-01)

- `src/publish/huggingface/huggingface.ts` no longer calls `assert`. `publish` is reached without `authorizeToken` for the anonymous account, so an origin without a Hugging Face Space path reached the assertion, and the shared `assert` reports it as a Quarto bug (`InternalError`). It now throws `throwUnableToPublish` with the message `authorizeToken` uses. Task 3b's shared helper has seven `src` callers.
- `tools/rewrite-import-specifier.sh` exits 0 with no output when no file imports the specifier (PR 23 runs it after the importers are gone); a grep error (exit 2, e.g. a missing directory) still fails.
- The "Why Use deno_ral" paragraph of `deno-ral.md` no longer points at a `deno_ral/log.ts` `FileHandler` and a `quarto-core/dotenv.ts` loader that do not exist yet: their current users are migration exceptions until PR 20b. It also lists `media_types` (deno.land/x) apart from the std modules and states that `FileHandler` imported from `log` is not counted by the ratchet.
- The `--allow-import` flag was added to the Task 3 Step 5 commands, and the Verification gate for the `package/src` entries now matches Task 3 Step 5's four baseline errors.
