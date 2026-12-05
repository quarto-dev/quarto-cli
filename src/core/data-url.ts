import { encodeBase64 as base64Encode } from "../deno_ral/encoding.ts";

export function asDataUrl(
  content: string | ArrayBuffer,
  mimeType: string,
) {
  const b64Src = base64Encode(content);
  return `data:${mimeType};base64,${b64Src}`;
}

export function isDataUrl(href: string) {
  return /^data:/i.test(href);
}
