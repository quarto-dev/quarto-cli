/*
 * control-request.test.ts
 *
 * Preview control requests (terminate, render) are accepted only from
 * server-side callers on a loopback host: no Origin, no Sec-Fetch-Site.
 * Subresource loads from another origin (an <img> on another site) are
 * detected, so the preview server does not render for them.
 *
 * Copyright (C) 2026 Posit Software, PBC
 */

import { unitTest } from "../../test.ts";
import { assertEquals } from "../../asserts.ts";
import {
  isCrossSiteSubresourceRequest,
  isTrustedControlRequest,
} from "../../../src/command/preview/preview.ts";

const request = (url: string, headers: Record<string, string> = {}) =>
  new Request(url, { headers: new Headers(headers) });

const loopbackUrls = [
  "http://localhost:4200/x",
  "http://127.0.0.1:4200/x",
  "http://[::1]:4200/x",
  "http://[0:0:0:0:0:0:0:1]:4200/x",
  "http://LOCALHOST:4200/x",
  // render request shapes sent by Positron and RStudio
  "http://127.0.0.1:4200/token?path=c%3A%5Cdocs%5Cdoc.qmd",
  "http://localhost:4200/token/?path=C%3A%2Fdocs%2Fdoc.qmd&format=default",
];

// deno-lint-ignore require-await
unitTest("control request - loopback host without browser headers is trusted", async () => {
  for (const url of loopbackUrls) {
    assertEquals(isTrustedControlRequest(request(url)), true, url);
  }
});

// deno-lint-ignore require-await
unitTest("control request - Origin or Sec-Fetch-Site makes it untrusted", async () => {
  const headerSets: Record<string, string>[] = [
    { Origin: "null" },
    { Origin: "http://localhost:4200" },
    { "Sec-Fetch-Site": "same-origin" },
    { "Sec-Fetch-Site": "none" },
  ];
  for (const url of loopbackUrls) {
    for (const headers of headerSets) {
      assertEquals(
        isTrustedControlRequest(request(url, headers)),
        false,
        `${url} ${JSON.stringify(headers)}`,
      );
    }
  }
});

// deno-lint-ignore require-await
unitTest("cross-site subresource - cross-site non-navigation loads are detected", async () => {
  const headerSets: Record<string, string>[] = [
    {
      "Sec-Fetch-Site": "same-site",
      "Sec-Fetch-Mode": "no-cors",
      "Sec-Fetch-Dest": "image",
    },
    { "Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "no-cors" },
    {
      "Sec-Fetch-Site": "cross-site",
      "Sec-Fetch-Mode": "cors",
      "Sec-Fetch-Dest": "empty",
    },
  ];
  for (const headers of headerSets) {
    assertEquals(
      isCrossSiteSubresourceRequest(request("http://localhost:4200/x", headers)),
      true,
      JSON.stringify(headers),
    );
  }
});

// deno-lint-ignore require-await
unitTest("cross-site subresource - navigations, same-origin and header-less requests are not", async () => {
  const headerSets: Record<string, string>[] = [
    { "Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "navigate" },
    // an IDE viewer loading the preview in an iframe
    {
      "Sec-Fetch-Site": "cross-site",
      "Sec-Fetch-Mode": "navigate",
      "Sec-Fetch-Dest": "iframe",
    },
    { "Sec-Fetch-Site": "same-origin", "Sec-Fetch-Mode": "cors" },
    { "Sec-Fetch-Site": "none", "Sec-Fetch-Mode": "navigate" },
    {},
  ];
  for (const headers of headerSets) {
    assertEquals(
      isCrossSiteSubresourceRequest(request("http://localhost:4200/x", headers)),
      false,
      JSON.stringify(headers),
    );
  }
});

// deno-lint-ignore require-await
unitTest("control request - non-loopback host is untrusted", async () => {
  for (
    const url of [
      "http://192.168.1.20:4200/x",
      "http://localhost.:4200/x",
      "http://127.0.0.2:4200/x",
      "http://other.example:4200/x",
    ]
  ) {
    assertEquals(isTrustedControlRequest(request(url)), false, url);
  }
});
