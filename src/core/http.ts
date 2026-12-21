/*
 * http.ts
 *
 * Copyright (C) 2020-2023 Posit Software, PBC
 */

import { existsSync } from "../deno_ral/fs.ts";
import { basename, extname, join, normalize, posix } from "../deno_ral/path.ts";
import { error, info } from "../deno_ral/log.ts";
import { isWindows } from "../deno_ral/platform.ts";

import * as colors from "fmt/colors";

import {
  contentType,
  isHtmlContent,
  isPdfContent,
  isTextContent,
  kTextHtml,
} from "./mime.ts";
import { logError } from "./log.ts";
import { pathWithForwardSlashes } from "./path.ts";
import { FileResponse, HttpFileRequestOptions } from "./http-types.ts";

export function isAbsoluteRef(href: string) {
  return /^(?:http|https)\:\/\/.+/.test(href);
}

export function isFileRef(href: string) {
  return !/^\w+:/.test(href) && !href.startsWith("#");
}

export function httpFileRequestHandler(
  options: HttpFileRequestOptions,
) {
  async function serveFile(
    filePath: string,
    req: Request,
  ): Promise<Response> {
    // read file (allow custom handler first shot at html files)
    let fileResponse: FileResponse | undefined;
    if (options.onFile) {
      fileResponse = await options.onFile(filePath, req);
    }
    if (!fileResponse) {
      fileResponse = {
        contentType: contentType(filePath),
        body: Deno.readFileSync(filePath),
      };
    }

    return httpContentResponse(fileResponse.body, fileResponse.contentType);
  }

  function serveFallback(
    req: Request,
    e: Error,
    fsPath?: string,
  ): Promise<Response> {
    const encoder = new TextEncoder();
    if (e instanceof URIError) {
      return Promise.resolve(
        new Response(encoder.encode("BadRequest"), { status: 400 }),
      );
    } else if (e instanceof Deno.errors.NotFound) {
      const url = normalizeURL(req.url);
      const handle404 = options.on404
        ? options.on404(url, req)
        : { print: true, response: { body: encoder.encode("Not Found") } };

      // Ignore 404s from specific files
      const ignoreFileNames = [
        "favicon.ico",
        "listings.json",
        /jupyter-.*.js/,
        /apple-touch-icon-/,
      ];

      handle404.print = handle404.print &&
        !!options.printUrls &&
        (!fsPath || (
          !ignoreFileNames.find((name) => {
            return basename(fsPath).match(name);
          }) &&
          extname(fsPath) !== ".map"
        ));
      if (handle404.print) {
        printUrl(url, false);
      }
      return Promise.resolve(
        new Response(handle404.response.body as BodyInit, {
          status: 404,
          headers: {
            "Content-Type": kTextHtml,
            "Cache-Control": "no-store, max-age=0",
          },
        }),
      );
    } else {
      error(`500 (Internal Error): ${(e as Error).message}`, { bold: true });
      return Promise.resolve(
        new Response(encoder.encode("Internal server error"), {
          status: 500,
        }),
      );
    }
  }

  return async (req: Request): Promise<Response> => {
    // custom request handler
    if (options.onRequest) {
      const response = await options.onRequest(req);
      if (response) {
        return response;
      }
    }

    // handle file requests
    let response: Response | undefined;
    let fsPath: string | undefined;
    try {
      // establish base dir and fsPath (w/ slashes normalized to /)
      const baseDir = pathWithForwardSlashes(options.baseDir)
        .replace(/(?<=.)\/+$/, "");
      const normalizedUrl = normalizeURL(req.url);

      // a decoded path with a backslash or NUL is never a valid request
      // path, and a path outside the serveDir is never served
      if (/[\\\0]/.test(normalizedUrl)) {
        throw notFoundError();
      }
      fsPath = pathWithForwardSlashes(baseDir + normalizedUrl);
      if (!isWithinDir(fsPath, baseDir)) {
        throw notFoundError();
      }
      const fileInfo = existsSync(fsPath) ? Deno.statSync(fsPath) : undefined;
      if (fileInfo && fileInfo.isDirectory) {
        fsPath = join(fsPath, options.defaultFile || "index.html");
      }
      if (fileInfo?.isDirectory && !normalizedUrl.endsWith("/")) {
        response = serveRedirect(normalizedUrl + "/");
      } else {
        response = await serveFile(fsPath, req);

        // if we are serving the default file and its not html
        // then provide content-disposition: attachment
        if (
          normalizedUrl === "/" && !isBrowserPreviewable(fsPath)
        ) {
          response.headers.append(
            "content-disposition",
            'attachment; filename="' + options.defaultFile + '"',
          );
        }
        if (options.printUrls === "all") {
          printUrl(normalizedUrl);
        }
      }
    } catch (e) {
      if (!(e instanceof Error)) throw e;
      // it's possible for an exception to occur before we've normalized the path
      // so we need to renormalize it here
      if (fsPath) {
        fsPath = normalize(fsPath);
      }
      response = await serveFallback(
        req,
        e,
        fsPath,
      );
    }
    return response!;
  };
}

// A handler for a listener that answers only what onRequest handles: any
// other request gets a 404 and no file is read.
export function httpControlRequestHandler(
  onRequest: (req: Request) => Promise<Response | undefined>,
) {
  return async (req: Request): Promise<Response> => {
    return (await onRequest(req)) ??
      new Response("Not Found", { status: 404 });
  };
}

export function httpContentResponse(
  content: Uint8Array | string,
  contentType?: string,
): Response {
  if (typeof content === "string") {
    content = new TextEncoder().encode(content);
  }
  // content headers
  const headers = new Headers();
  headers.set("Content-Length", content.byteLength.toString());
  if (contentType) {
    headers.set("Content-Type", contentType);
  }
  headers.set("Cache-Control", "no-store, max-age=0");
  return new Response(content as BodyInit, {
    status: 200,
    headers,
  });
}

// The decoded, normalized path of a request URL, without query or fragment.
// The path is decoded exactly once: decoding again would turn an encoded
// "%25" in a file name, or an encoded "%5c", into something else.
export function normalizeURL(url: string): string {
  let path: string;
  try {
    //allowed per https://www.w3.org/Protocols/rfc2616/rfc2616-sec5.html
    path = new URL(url).pathname;
  } catch (e) { //wasn't an absoluteURI
    if (!(e instanceof TypeError)) {
      throw e;
    }
    path = url.split(/[?#]/)[0];
  }

  if (path[0] !== "/") {
    throw new URIError("The request URI is malformed.");
  }

  return posix.normalize(decodeURI(path));
}

function notFoundError() {
  return new Deno.errors.NotFound("Not Found");
}

// path equals dir or is inside it (both with forward slashes)
function isWithinDir(path: string, dir: string) {
  if (isWindows) {
    path = path.toLowerCase();
    dir = dir.toLowerCase();
  }
  return path === dir || path.startsWith(dir.endsWith("/") ? dir : dir + "/");
}

export function isBrowserPreviewable(file?: string) {
  return (
    isHtmlContent(file) ||
    isPdfContent(file) ||
    isTextContent(file)
  );
}

export function maybeDisplaySocketError(e: unknown) {
  if (
    !(e instanceof Deno.errors.NotFound) &&
    !(e instanceof Deno.errors.BrokenPipe) &&
    !(e instanceof Deno.errors.NotConnected) &&
    !(e instanceof Deno.errors.ConnectionAborted) &&
    !(e instanceof Deno.errors.ConnectionReset) &&
    !(e instanceof Deno.errors.ConnectionRefused) &&
    !(e instanceof DOMException)
  ) {
    logError(e as Error);
  }
}

export function serveRedirect(url: string): Response {
  const headers = new Headers();
  headers.set("Cache-Control", "no-store, max-age=0");
  headers.set("Location", url);
  return new Response(null, {
    status: 301,
    headers,
  });
}

function printUrl(url: string, found = true) {
  const format = !found ? colors.red : undefined;
  const urlDisplay = url + (found ? "" : " (404: Not Found)");
  if (
    isHtmlContent(url) || url.endsWith("/") || extname(url) === ""
  ) {
    info(`GET: ${urlDisplay}`, {
      bold: false,
      format: format || colors.green,
    });
  } else if (!found) {
    info(urlDisplay, { dim: found, format, indent: 2 });
  }
}
