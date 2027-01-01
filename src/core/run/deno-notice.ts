/*
 * deno-notice.ts
 *
 * One-time notice that TypeScript and JavaScript scripts run by `quarto run`,
 * project pre-render/post-render steps and ipynb-filters run on Deno today and
 * on Node from Quarto 1.13.
 *
 * Copyright (C) 2026 Posit Software, PBC
 */

import { warning } from "../../deno_ral/log.ts";
import { getenv } from "../env.ts";

export const kRunDenoNoticeEnv = "QUARTO_RUN_DENO_NOTICE";

export const kRunDenoMigrationUrl =
  "https://quarto.org/docs/projects/scripts-deno-to-node.html";

export function denoRunNoticeEnabled(value: string | undefined): boolean {
  if (value === undefined) {
    return true;
  }
  const normalized = value.trim().toLowerCase();
  return normalized !== "0" && normalized !== "false";
}

export function denoRunNoticeLines(script: string): string[] {
  return [
    `Script '${script}' runs on Deno. Starting with Quarto 1.13, TypeScript and JavaScript scripts run on Node by default.`,
    `Scripts that use the Deno API (Deno.*) or 'stdlib/*' imports may need changes; see ${kRunDenoMigrationUrl}`,
    `Set ${kRunDenoNoticeEnv}=0 to hide this notice.`,
  ];
}

export function makeDenoRunNotice(
  readEnv: () => string | undefined,
  log: (line: string) => void,
): (script: string) => void {
  let shown = false;
  return (script: string) => {
    if (shown || !denoRunNoticeEnabled(readEnv())) {
      return;
    }
    shown = true;
    for (const line of denoRunNoticeLines(script)) {
      log(line);
    }
  };
}

export const showDenoRunNotice = makeDenoRunNotice(
  () => {
    const value = getenv(kRunDenoNoticeEnv, "");
    return value === "" ? undefined : value;
  },
  (line) => warning(line),
);
