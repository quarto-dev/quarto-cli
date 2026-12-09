/*
 * deno.ts
 *
 * Copyright (C) 2020-2022 Posit Software, PBC
 */

import {
  existsSync,
  expandGlobSync,
  isSubdir,
  readTextFileSync,
} from "../../deno_ral/fs.ts";
import { extname, join, normalize } from "../../deno_ral/path.ts";
import { quartoCacheDir } from "../appdirs.ts";
import { execProcess } from "../process.ts";
import { architectureToolsPath, resourcePath } from "../resources.ts";
import { RunHandler, RunHandlerOptions } from "./types.ts";
import { removeIfExists } from "../path.ts";
import { copyTo } from "../copy.ts";
import { quartoConfig } from "../quarto.ts";
import { showDenoRunNotice } from "./deno-notice.ts";
import { env } from "../../deno_ral/env.ts";

export const denoRunHandler: RunHandler = {
  canHandle: (script: string) => {
    return [".js", ".ts"].includes(extname(script).toLowerCase());
  },
  run: async (
    script: string,
    args: string[],
    stdin?: string,
    options?: RunHandlerOptions,
  ) => {
    // user scripts move to Node in 1.13; repository tooling run with --dev and
    // Quarto's own scripts (e.g. juice.ts) are not the user's to migrate
    if (!options?.dev && !isSubdir(resourcePath(), script)) {
      showDenoRunNotice(script);
    }

    // add deno std library (one time initialize cache on demand)
    const denoDir = initDenoCache();
    options = {
      ...options,
      env: {
        ...options?.env,
        DENO_DIR: denoDir,
      },
    };

    // Choose import map based on --dev flag
    let importMap: string;
    if (options?.dev) {
      // Use main dev import map for internal development tools
      const srcDir = env.get("QUARTO_SRC_PATH") ||
        join(quartoConfig.sharePath(), "../../src");
      importMap = normalize(join(srcDir, "import_map.json"));
    } else {
      // Use user-facing run import map
      importMap = normalize(join(denoDir, "../run_import_map.json"));
    }

    const noNet = env.get("QUARTO_RUN_NO_NETWORK") === "true";

    // --cached-only can only be used in bundles as vendoring is not done anymore in dev mode
    const cachedOnly = noNet;

    return await execProcess(
      {
        cmd: architectureToolsPath("deno"),
        args: [
          "run",
          "--import-map",
          importMap,
          ...(cachedOnly ? ["--cached-only"] : []),
          "--allow-all",
          "--unstable-kv",
          "--unstable-ffi",
          script,
          ...args,
        ],
        ...options,
      },
      stdin,
      undefined,
      undefined,
      true,
    );
  },
};

function directoryListing(path: string): Set<string> {
  return new Set(
    [...expandGlobSync(path + "/**")].map((x) => x.path.slice(path.length)),
  );
}

// Deno may leave these in the seed and delete them from the user copy on a clean close
const kSqliteSidecar = /_cache_v2-(shm|wal|journal)$/;

// Deno's transpile output, regenerated on demand; gen/file/ entries are keyed by
// the absolute path of the checkout that built the seed, so they differ per build
const kGenOutput = /^[\\/]cache[\\/]gen([\\/]|$)/;

export function directoryListingsMatch(path1: string, path2: string): boolean {
  const listing1 = directoryListing(path1),
    listing2 = directoryListing(path2);
  for (const path of listing1) {
    if (kSqliteSidecar.test(path) || kGenOutput.test(path)) {
      continue;
    }
    if (!listing2.has(path)) {
      return false;
    }
  }
  return true;
}

function initDenoCache() {
  // see if we need to create the cache
  const distDenoStd = resourcePath("deno_std");
  const cacheDenoStd = quartoCacheDir("deno_std");

  const filesDiffer = (file: string) => {
    const file1 = join(distDenoStd, file);
    const file2 = join(cacheDenoStd, file);
    if (!existsSync(file2)) {
      return true;
    }
    return readTextFileSync(file1) !== readTextFileSync(file2);
  };
  const fileList = ["deno_std.lock", "import_map.json", "run_import_map.json"];
  if (
    fileList.some(filesDiffer) ||
    // perf: don't check contents; instead only look at filenames, since they're all hashed anyway
    !directoryListingsMatch(distDenoStd, cacheDenoStd)
  ) {
    removeIfExists(cacheDenoStd);
    copyTo(distDenoStd, cacheDenoStd);
  }

  return join(cacheDenoStd, "cache");
}
