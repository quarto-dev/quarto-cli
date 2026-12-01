---
paths:
  - "src/deno_ral/**/*.ts"
---

# Deno RAL (Runtime Abstraction Layer)

The `deno_ral/` directory provides a runtime abstraction layer over Deno's standard library. All code should import from here instead of directly from std.

## Available Modules

| Module        | Purpose                                  | Key exports                                                                                                                                                                                                                                                                                  |
| ------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `colors.ts`   | Terminal colors                          | re-exports `fmt/colors` (`red`, `bold`, ...)                                                                                                                                                                                                                                                |
| `encoding.ts` | Base64 and hex encoding                  | `decodeBase64`, `encodeBase64`, `decodeHex`, `encodeHex`                                                                                                                                                                                                                                    |
| `flags.ts`    | CLI argument parsing                     | `parse`; type `Args`                                                                                                                                                                                                                                                                        |
| `fs.ts`       | File system                              | `readTextFileSync`, `writeTextFileSync`, `statSync`, `readDirSync` (sorted), `removeSync`, `mkdirSync`, `copyFileSync`, `open`, `canonicalPathSync` (resolves symlinks), `existsSync`, `ensureDirSync`, `copySync`, `safeMoveSync`, `safeRemoveSync`; types `FileInfo`, `DirEntry`, `FsFile` |
| `temp.ts`     | Temp files/dirs (retry on AlreadyExists) | `makeTempDirSync`, `makeTempDir`, `makeTempFileSync`, `makeTempFile`; type `TempOptions`                                                                                                                                                                                                     |
| `errors.ts`   | Runtime-neutral error predicates         | `isNotFound`, `isAlreadyExists`, `isPermissionDenied`, `isAddrInUse`, `isConnectionRefused`, `isConnectionError`, `errorWithPath`                                                                                                                                                            |
| `env.ts`      | Process environment                      | `env.get`, `env.set`, `env.delete`, `env.toObject`                                                                                                                                                                                                                                           |
| `path.ts`     | Path utilities                           | `join`, `dirname`, `basename`, `extname`                                                                                                                                                                                                                                                     |
| `log.ts`      | Logging                                  | `debug`, `info`, `warning`, `error`                                                                                                                                                                                                                                                          |
| `kv.ts`       | Deno KV cache stores                     | `openKv`, `getKv`, `kvOp`, `KvDamagedError`                                                                                                                                                                                                                                                  |
| `platform.ts` | Platform detection                       | `isWindows`                                                                                                                                                                                                                                                                                  |
| `process.ts` | Process execution and process-level runtime | `spawn`, `exec`, `execSync`, `exit`, `cwd`, `chdir`, `args`, `execPath`, `pid`, `onSignal`, `killProcess`, `writeStdoutSync`, `writeStderrSync`, `isTerminal`, `readStdin`, `readStdinLines` |

## Why Use deno_ral

- Consistent API across the codebase
- Abstraction allows future runtime changes
- Import map resolution works correctly
- Avoids scattered `jsr:/@std/*` imports

Other std modules are imported by their import-map key (log, io/*, async, crypto, datetime, streams, dotenv/stringify, fmt/printf): the import map is their seam, and the runtime boundary ratchet (tools/check-runtime-boundary.ts, kStdAllowListed) does not count those specifiers. `media_types` is a deno.land/x package, also imported by its key; the ratchet does not scan it.

Do not add new uses of @std/log's `FileHandler` or @std/dotenv's `load`: both call `Deno.*` internally. The ratchet counts `log/file-handler` and `dotenv` imports, but not `FileHandler` imported from `log`, so this rule is not enforced. The existing users (`src/core/log.ts`, `src/quarto-core/dotenv.ts`, `src/core/quarto.ts`) are migration exceptions until `deno_ral/log.ts` gets its own `FileHandler` and `quarto-core/dotenv.ts` its own loader (PR 20b).

## Common Utilities

**Temp files** (`src/core/temp.ts`):

```typescript
import { createTempContext } from "../core/temp.ts";

const temp = createTempContext();
try {
  const tempFile = temp.createFile({ suffix: ".json" });
} finally {
  temp.cleanup();
}
```

**Process execution** (`src/core/process.ts`):

```typescript
import { execProcess } from "../core/process.ts";

const result = await execProcess({
  cmd: ["pandoc", "--version"],
  stdout: "piped",
});
```

Outside `deno_ral/process.ts`, whose wrappers are the one place these calls belong, never call `Deno.Command`, `Deno.exit`, `Deno.cwd` or `Deno.args` directly; import the equivalent from `deno_ral/process.ts`.
`execProcess` (`src/core/process.ts`) remains the API for running external tools with captured output.
Spawn with `detached: true` (POSIX) when the child must be stopped together with its own children through `killProcess(-pid)`.

## Safe File Operations

`deno_ral/fs.ts` provides safe wrappers over raw Deno APIs. Prefer these:

- **`safeMoveSync(src, dest)`** — Use instead of `Deno.renameSync`. Handles cross-device moves by falling back to copy+delete on `EXDEV` errors.
- **`safeRemoveSync(path, options)`** — Use instead of `Deno.removeSync`. Tolerates already-removed paths (no error if file doesn't exist).
- **`safeRemoveDirSync(path, boundary)`** — Safe recursive removal that refuses to delete outside the boundary directory.

## Module Loading Order

`src/quarto.ts` loads monkey patches first:

```typescript
import "./core/deno/monkey-patch.ts"; // Must be first!
```

This ensures compatibility shims load before any code runs.

## Moving code off `Deno.*`

Outside `deno_ral/`, never add new `Deno.*` calls; import the equivalent from `deno_ral/`. The `deno_ral/` modules themselves implement those functions with `Deno.*`. To migrate existing files mechanically:

    quarto run --dev tools/codemod-deno-ral.ts --rules fs,temp --dir src/<dir> --dry-run
    quarto run --dev tools/codemod-deno-ral.ts --rules fs,temp --dir src/<dir>

The tool reports local-name collisions (left as `Deno.*`; fix with an alias import such as `import { stat as fsStat } ...`, which later runs reuse) and skips files that assign to `Deno.*`, `src/core/lib` and the standalone scripts. Replace `instanceof Deno.errors.X` with the predicates in `deno_ral/errors.ts`. After a rebase conflict in a codemodded file, reset the file to `main` and re-run the codemod; never resolve by hand. `--reverse` produces the `Deno.*` form for backports (`dev-docs/checklist-backport-a-pr.md`).

Keep `Deno.*` calls in the paths below. The codemod skips them with `--dir`.
Leave them out of `--file` arguments because `--file` bypasses the exclusions.

These scripts and templates must work without Quarto's source import map:

- `src/resources/scripts/*.ts` (PR 35)
- The engine extension template under `src/resources/create/**/*.ejs.ts` (PR 36)
- `src/resources/tools/ast-diagram/main.ts` (PR 25 adds it to the allow-list and PR 35 ports it)
- `src/webui/quarto-preview/build.ts` (allow-listed until PR 33)

The Git subtrees under `src/resources/extension-subtrees/` are maintained upstream.
