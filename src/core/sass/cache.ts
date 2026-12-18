/*
 * cache.ts
 *
 * A persistent cache for sass compilation based partly on Deno.KV.
 *
 * Copyright (C) 2024 Posit Software, PBC
 */

import { InternalError } from "../lib/error.ts";
import { md5HashAsync } from "../hash.ts";
import { join } from "../../deno_ral/path.ts";
import { ensureDirSync, existsSync } from "../../deno_ral/fs.ts";
import { v8Branch } from "../../deno_ral/platform.ts";
import { TempContext } from "../temp.ts";
import { safeRemoveIfExists } from "../path.ts";
import * as log from "../../deno_ral/log.ts";
import { onCleanup } from "../cleanup.ts";
import { Cloneable } from "../safe-clone-deep.ts";
import { getKv, kvOp, openKv } from "../../deno_ral/kv.ts";

class SassCache implements Cloneable<SassCache> {
  kv: Deno.Kv;
  path: string;
  kvFile: string;

  clone() {
    return this;
  }

  constructor(kv: Deno.Kv, path: string, kvFile: string) {
    this.kv = kv;
    this.path = path;
    this.kvFile = kvFile;
  }

  async getFromHash(
    hash: string,
    inputHash: string,
    force?: boolean,
  ): Promise<string | null> {
    log.debug(
      `SassCache.getFromHash(hash=${hash}, inputHash=${inputHash}, force=${force})`,
    );
    // verify that the hash is a valid md5 hash
    if (hash.length !== 32 || !/^[0-9a-f]{32}$/.test(hash)) {
      throw new InternalError(`Invalid hash length: ${hash.length}`);
    }

    const value = await getKv<unknown>(this.kv, this.kvFile, ["entry", hash]);
    if (value === null) {
      log.debug(`  cache miss`);
      return null;
    }
    if (typeof value !== "object") {
      throw new InternalError(
        `Unsupported SassCache entry type\nExpected SassCacheEntry, got ${typeof value}`,
      );
    }
    const v = value as Record<string, unknown>;
    if (typeof v.key !== "string" || typeof v.hash !== "string") {
      throw new InternalError(
        `Unsupported SassCache entry type\nExpected SassCacheEntry, got ${typeof value}`,
      );
    }
    const outputFilePath = join(this.path, `${hash}.css`);

    // if the hash doesn't match the key, return null
    if ((v.hash !== inputHash && !force) || !existsSync(outputFilePath)) {
      if (v.hash !== inputHash) {
        log.debug(`  hash mismatch: ${v.hash} !== ${inputHash}`);
      } else if (force) {
        log.debug(`  forcing recomputation`);
      } else {
        log.debug(`  output file missing: ${outputFilePath}`);
      }
      return null;
    }

    log.debug(`  cache hit`);
    return outputFilePath;
  }

  async setFromHash(
    identifierHash: string,
    inputHash: string,
    cacheIdentifier: string,
    compilationThunk: (outputFilePath: string) => Promise<void>,
  ): Promise<string> {
    log.debug(`SassCache.setFromHash(${identifierHash}, ${inputHash}), ...`);
    const outputFilePath = join(this.path, `${identifierHash}.css`);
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
    await kvOp(this.kvFile, () =>
      this.kv.set(["entry", identifierHash], {
        key: cacheIdentifier,
        hash: inputHash,
      }));
    return outputFilePath;
  }

  async set(
    input: string,
    cacheIdentifier: string,
    compilationThunk: (outputFilePath: string) => Promise<void>,
  ): Promise<string> {
    const identifierHash = await md5HashAsync(cacheIdentifier);
    const inputHash = await md5HashAsync(input);
    return this.setFromHash(
      identifierHash,
      inputHash,
      cacheIdentifier,
      compilationThunk,
    );
  }

  async getOrSet(
    input: string,
    cacheIdentifier: string,
    compilationThunk: (outputFilePath: string) => Promise<void>,
  ): Promise<string> {
    log.debug(`SassCache.getOrSet(...)`);
    const identifierHash = await md5HashAsync(cacheIdentifier);
    const inputHash = await md5HashAsync(input);
    const existing = await this.getFromHash(identifierHash, inputHash);
    if (existing !== null) {
      log.debug(`  cache hit`);
      return existing;
    }
    log.debug(`  cache miss, setting`);
    return this.setFromHash(
      identifierHash,
      inputHash,
      cacheIdentifier,
      compilationThunk,
    );
  }

  // add a cleanup method to register a cleanup handler
  // registryKey is the path the cache was requested with, which differs from
  // this.path (the per-V8-branch store dir under it).
  cleanup(temp: TempContext | undefined, registryKey: string) {
    const registerCleanup = temp ? temp.onCleanup : onCleanup;
    const cachePath = this.path;
    registerCleanup(() => {
      // closeSassCaches() already closed this instance; the registry entry may
      // now hold a newer one with its own cleanup.
      if (_sassCache[registryKey] !== this) return;
      log.debug(`SassCache cleanup executing for ${cachePath}`);
      try {
        this.kv.close();
        if (temp) safeRemoveIfExists(this.path);
      } catch (error) {
        log.info(
          `Error occurred during sass cache cleanup for ${this.path}: ${error}`,
        );
      } finally {
        // Drop the registry entry so a later resolve of the same path opens a
        // fresh KV handle instead of reusing this now-closed one (#14594, #13955).
        delete _sassCache[registryKey];
      }
    });
  }
}

const currentSassCacheVersion = 1;

const requiredQuartoVersions: Record<number, string> = {
  1: "1.6.0",
};

async function checkVersion(kv: Deno.Kv, path: string) {
  const version = await getKv<unknown>(kv, path, ["version"]);
  if (version === null) {
    await kvOp(path, () => kv.set(["version"], 1));
  } else {
    if (typeof version !== "number") {
      throw new Error(
        `Unsupported SassCache version type in ${path}\nExpected number, got ${typeof version}`,
      );
    }
    if (version < currentSassCacheVersion) {
      // in the future we should clean this automatically, but this is v1 and there should be
      // no old data anywhere.
      throw new Error(
        `Found outdated SassCache version. Please clear ${path}.`,
      );
    }
    if (version > currentSassCacheVersion) {
      throw new Error(
        `Found a SassCache version that's newer than supported. Please clear ${path} or upgrade Quarto to ${
          requiredQuartoVersions[currentSassCacheVersion]
        } or later.`,
      );
    }
  }
}

const _sassCache: Record<string, SassCache> = {};

export async function sassCache(
  path: string,
  temp: TempContext | undefined,
): Promise<SassCache> {
  if (!_sassCache[path]) {
    const storeDir = join(path, `v8-${v8Branch}`);
    log.debug(`Creating SassCache at ${storeDir}`);
    ensureDirSync(storeDir);
    const kvFile = join(storeDir, "sass.kv");
    const kv = await openKv(kvFile);
    try {
      await checkVersion(kv, kvFile);
    } catch (e) {
      kv.close();
      throw e;
    }
    _sassCache[path] = new SassCache(kv, storeDir, kvFile);
    // register cleanup for this cache
    _sassCache[path].cleanup(temp, path);
  }
  log.debug(`Returning SassCache at ${path}`);
  const result = _sassCache[path];
  return result;
}

// Closes every open Sass cache store before the process exits; the next
// sassCache() call for a path opens it again. The test harness calls this after
// each test, because the stores otherwise stay open for the whole process.
export function closeSassCaches() {
  for (const [key, cache] of Object.entries(_sassCache)) {
    delete _sassCache[key];
    cache.kv.close();
  }
}
