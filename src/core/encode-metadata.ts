/*
 * encode-metadata.ts
 *
 * Copyright (C) 2022 Posit Software, PBC
 */
import { encodeBase64 as base64Encode } from "../deno_ral/encoding.ts";

export function encodeMetadata(
  metadata: Record<string, unknown>,
): string {
  const encoded = base64Encode(JSON.stringify(metadata));
  return `\n\n\`<!-- quarto-file-metadata: ${encoded} -->\`{=html}\n\n\`\`\`{=html}\n<!-- quarto-file-metadata: ${encoded} -->\n\`\`\`\n\n`;
}
