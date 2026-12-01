/*
 * colors.ts
 *
 * Copyright (C) 2026 Posit Software, PBC
 *
 * Terminal colours. @std/fmt/colors decides whether to colour from
 * globalThis.Deno?.noColor, which does not exist on Node; this seam keeps
 * the runtime-specific colour handling in one place.
 */

export * from "fmt/colors";
