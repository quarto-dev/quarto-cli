/*
* deno.ts
*
* Copyright (C) 2020-2022 Posit Software, PBC
*
*/
import { execProcess } from "../../../src/core/process.ts";
import { Configuration } from "../common/config.ts";

// TODO in we only use the bundler for quarto.ts
// so we hardcode it in the new esbuild-based bundler
export async function bundle(
  configuration: Configuration,
) {
  // Bundle source code
  const denoBundleCmd: string[] = [];
  const denoExecPath = Deno.env.get("QUARTO_DENO");
  if (!denoExecPath) {
    throw Error("QUARTO_DENO is not defined");
  }
  denoBundleCmd.push("run");
  // deno.jsonc disables the lockfile, so pass it explicitly (frozen).
  denoBundleCmd.push("--lock=../deno.lock");
  denoBundleCmd.push("--frozen");
  denoBundleCmd.push("--allow-all");
  denoBundleCmd.push("../tools/deno-esbuild-bundle.ts");
  /*
  denoBundleCmd.push("--log-level");
  denoBundleCmd.push("debug");
  */
  // denoBundleCmd.push(input);
  // denoBundleCmd.push(output);

  const status = await execProcess({
    cmd: denoExecPath,
    args: denoBundleCmd,
    cwd: configuration.directoryInfo.src,
  });
  if (status.code !== 0) {
    throw Error(`Failure to bundle src/quarto.ts`);
  }
}
