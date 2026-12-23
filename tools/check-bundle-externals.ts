/*
 * check-bundle-externals.ts
 *
 * Release-bundle self-containment check: the bundle runs with --cached-only
 * from the user's DENO_DIR, so any npm:, jsr: or http(s): import left in it
 * fails at runtime (often only when a lazily loaded chunk is reached).
 *
 * Usage: quarto run --dev tools/check-bundle-externals.ts package/pkg-working/bin/quarto.js
 *
 * Copyright (C) 2026 Posit Software, PBC
 */

import { readTextFileSync } from "../src/deno_ral/fs.ts";
import { args, exit } from "../src/deno_ral/process.ts";

export interface ExternalSpecifier {
  specifier: string;
  line: number;
}

/** Specifiers allowed to stay external, each with the reason. */
export const kAllowedExternalSpecifiers: ReadonlyMap<string, string> = new Map([
  [
    "http://${host}:${port}/json/version",
    "https://deno.land/x/puppeteer@9.0.2/vendor/puppeteer-core/puppeteer/common/Browser.js: JSDoc, not code Deno executes",
  ],
  [
    String.raw`https:\/\/code\.jquery\.com\/jquery\-.*`,
    "src/format/dashboard/format-dashboard-tables.ts: regular expression for a browser-script import, not code Deno executes",
  ],
  [
    String.raw`https:\/\/cdn\.datatables\.net\/.*\.mjs`,
    "src/format/dashboard/format-dashboard-tables.ts: regular expression for a browser-script import, not code Deno executes",
  ],
]);

const kImportRe =
  /(?:\bfrom|\bimport)\s*\(?\s*["'`]((?:npm|jsr|https?):[^"'`]+)["'`]/g;

export function findExternalSpecifiers(code: string): ExternalSpecifier[] {
  const found: ExternalSpecifier[] = [];
  const lines = code.split("\n");
  for (let i = 0; i < lines.length; i++) {
    for (const match of lines[i].matchAll(kImportRe)) {
      found.push({ specifier: match[1], line: i + 1 });
    }
  }
  return found;
}

if (import.meta.main) {
  const bundle = args()[0];
  if (!bundle) {
    console.error(
      "usage: quarto run --dev tools/check-bundle-externals.ts <bundle.js>",
    );
    exit(2);
  }
  const findings = findExternalSpecifiers(readTextFileSync(bundle))
    .filter((f) => !kAllowedExternalSpecifiers.has(f.specifier));
  for (const f of findings) {
    console.log(
      `::error::${bundle}:${f.line}: external module specifier ${f.specifier}`,
    );
  }
  if (findings.length > 0) {
    exit(1);
  }
  console.log(`OK: no external module specifiers in ${bundle}`);
}
