## Adding or updating a TypeScript dependency

We vendor all external dependencies to avoid downloads during the execution of quarto in installed environments.

1. Add or change the entry in `src/import_map.json`. A new entry is an `npm:` or `jsr:` specifier pinned to an exact version, not a `deno.land` URL, a CDN URL (`cdn.skypack.dev`, `esm.sh`, `dev.jspm.io`) or a version range. If the dependency comes from the Deno standard library, match the version the import map already uses for it (otherwise two versions of the same module end up in the bundle).
2. If only tests use it, also import it in `tests/test-deps.ts`. The tests run with `--no-lock`, so the lockfile covers a test dependency only while one of the vendored entrypoints reaches it.
3. If scripts run with `quarto run` need it, add it to `package/scripts/deno_std/deno_std.ts` (notice the slightly different syntax there) and to `src/resources/deno_std/run_import_map.json`, then run `package/scripts/deno_std/lock.sh` (Windows: `package\scripts\deno_std\download.bat --update-lock`) and commit `src/resources/deno_std/deno_std.lock`. The download of that cache is frozen too.
4. Update `deno.lock` as described below and commit it with the import-map change. `configure`, the development `quarto` launcher, `quarto-bld` and the release bundle build fail with `The lockfile is out of date` until you do.

## Checks in CI

The `Bundle Test` workflow (`.github/workflows/test-bundle.yml`) runs on Linux, macOS and Windows, from an empty Deno cache:

- `quarto run --dev tools/check-bundle-externals.ts package/pkg-working/bin/quarto.js` fails when the release bundle still imports an `npm:`, `jsr:` or `http(s):` module at run time. Installed Quarto runs with `--cached-only`, so such an import fails on users' machines.
- `quarto run --dev tools/check-test-imports.ts` fails when a test reaches a remote module that none of the vendored entrypoints reaches, and names the importing files. Fix it by importing through an in-tree module (`tests/asserts.ts`, `src/`) or by adding the import to `tests/test-deps.ts`.
- The bundle then runs from an empty `DENO_DIR` through `quarto check` and five renders.

Both scripts run locally with the same commands, the first one after `quarto-bld prepare-dist`. `prepare-dist` deletes `package/dist/config`, which `quarto run --dev` needs: copy that directory aside before `prepare-dist` and back afterwards, as the workflow does, or rerun `configure`.

## The Deno lockfile

`deno.lock` at the repository root pins the exact version and integrity hash of every remote (`jsr:`, `npm:`, `https:`) module reachable from the vendored entrypoints (`src/quarto.ts`, `src/vendor_deps.ts`, `tests/test-deps.ts`, `package/scripts/deno_std/deno_std.ts`, `package/src/bld.ts`, `tools/deno-esbuild-bundle.ts`). It is committed so that builds, including downstream packaging (e.g. Homebrew), are reproducible and verified.

The lockfile is only used where it is passed explicitly, and there it is frozen: `vendor.sh` / `vendor.cmd` run `deno install --frozen`, and `quarto-bld`, the bundler, and the development `quarto` launcher run with `--lock=deno.lock --frozen`, so they fail with `The lockfile is out of date` instead of silently adding entries to it. Since `configure.sh` / `configure.cmd` run `quarto-bld` first, a stale lockfile stops `configure`. `deno.jsonc` sets `"lock": false`, so other Deno commands run in the repository (e.g. `quarto run` scripts and test helpers, which use modules outside the vendored entrypoints) neither use nor modify `deno.lock`. After changing `src/import_map.json` or adding an import to one of the entrypoints, update the lockfile and commit it with your change:

```
QUARTO_UPDATE_DENO_LOCK=1 ./configure.sh
```

On Windows (the quotes matter, otherwise the value includes the trailing space before `&&`):

```
set "QUARTO_UPDATE_DENO_LOCK=1" && configure.cmd
```

and then `set "QUARTO_UPDATE_DENO_LOCK="` to clear it again in that shell.

Updating only adds entries; it never removes ones that are no longer used. For example, after changing a version in the import map, `deno.lock` contains both the old and the new version. To get rid of stale entries, delete `deno.lock` before running the update. Note that this re-resolves *all* dependencies, so transitive dependencies with version ranges may move to newer versions; review the resulting diff.

This is separate from `src/resources/deno_std/deno_std.lock`, which pins the standard library modules offered to `quarto run` scripts.
