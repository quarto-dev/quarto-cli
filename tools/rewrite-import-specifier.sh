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

# grep exits 1 when nothing matches (no importers left is a valid no-op); 2 is a real error.
{ grep -rlF --include='*.ts' "from \"${old}\"" "${dirs[@]}" || [[ $? -eq 1 ]]; } \
  | sed 's#^\./##' \
  | sort -u \
  | while read -r f; do
      case "$f" in src/deno_ral/*|*extension-subtrees*|tests/smoke/build-ts-extension/*) continue ;; esac
      rel=$(node -p "const p=require('node:path').posix; p.relative(p.dirname(process.argv[2]), process.argv[1])" "$new" "$f")
      case "$rel" in ../*) ;; *) rel="./$rel" ;; esac
      # Literal string replacement; keeps CRLF line endings and works without GNU sed.
      node -e 'const fs = require("node:fs"); const [f, o, n] = process.argv.slice(1);
        fs.writeFileSync(f, fs.readFileSync(f, "utf8").split(`from "${o}"`).join(`from "${n}"`));' "$f" "$old" "$rel"
      echo "$f"
    done
