/**
 * cri.ts
 *
 * Chrome Remote Interface
 *
 * Copyright (c) 2022 Posit Software, PBC.
 */

import { decodeBase64 as decode } from "../../deno_ral/encoding.ts";
import cdp from "./deno-cri/index.js";
import { connectCdp, launchChrome } from "./launch.ts";
import { Semaphore } from "../lib/semaphore.ts";
import { findOpenPort } from "../port.ts";
import { raceTimeout } from "../async.ts";
import { getNamedLifetime, ObjectWithLifetime } from "../lifetimes.ts";
import { InternalError } from "../lib/error.ts";
import { kRenderFileLifetime } from "../../config/constants.ts";
import { debug } from "../../deno_ral/log.ts";

const criSemaphore = new Semaphore(1);

// How long closing the DevTools WebSocket may take before Chrome is killed
// regardless. A normal close takes a few milliseconds.
const kClientCloseTimeoutMs = 2000;

// Closes a deno-cri client, giving up after kClientCloseTimeoutMs. Never
// throws: the caller kills Chrome next, which ends the connection anyway.
// deno-lint-ignore no-explicit-any
async function closeClient(client: any) {
  if (!client) {
    return;
  }
  try {
    // The catch is attached before racing so that a close() failure that
    // arrives after the timeout won still reaches the debug log.
    const closing = Promise.resolve(client.close()).catch((e: unknown) => {
      debug(`[CRI] closing the DevTools connection failed: ${e}`);
    });
    const outcome = await raceTimeout(
      closing,
      kClientCloseTimeoutMs,
      "timeout" as const,
    );
    if (outcome === "timeout") {
      debug(
        `[CRI] DevTools connection did not close within ${kClientCloseTimeoutMs} ms`,
      );
    }
  } catch (e) {
    // client.close() threw synchronously
    debug(`[CRI] closing the DevTools connection failed: ${e}`);
  }
}

export type CriClient = Awaited<ReturnType<typeof criClient>>;

export function withCriClient<T>(
  fn: (client: CriClient) => Promise<T>,
  appPath?: string,
  port?: number,
): Promise<T> {
  if (port === undefined) {
    port = findOpenPort(9222);
  }

  return criSemaphore.runExclusive(async () => {
    const lifetime = getNamedLifetime(kRenderFileLifetime);
    if (lifetime === undefined) {
      throw new InternalError("named lifetime render-file not found");
    }
    let client: CriClient;
    if (lifetime.get("cri-client") === undefined) {
      client = await criClient(appPath, port);
      lifetime.attach({
        client,
        async cleanup() {
          await client.close();
        },
      } as ObjectWithLifetime, "cri-client");
    } else {
      // deno-lint-ignore no-explicit-any
      client = (lifetime.get("cri-client") as any).client as CriClient;
    }

    // this must be awaited since we're in runExclusive.
    return await fn(client);
  });
}

// This is the mermaid half of quarto's Chrome use: the facade below exposes
// navigate / querySelector / screenshot, and nothing else. The axe scanner
// (src/command/call/axe/scan.ts) drives Chrome with a different command set
// through a client of its own. What the two share is the launcher —
// launchChrome() in ./launch.ts — so launch flags and discovery only ever
// change in one place.
export async function criClient(appPath?: string, port?: number) {
  const browser = await launchChrome({
    appPath,
    port,
    // One diagram is rendered at a time, so a renderer per tab buys nothing.
    args: ["--renderer-process-limit=1"],
    // connectCdp() below faces the same page-target race the axe scanner
    // does (see ChromeLaunchOptions.awaitPageTarget) — neither caller passes
    // deno-cri a target, so both rely on its default target creation.
    // awaitPageTarget needs an actual target to wait for, though: verified
    // against the real chrome-headless-shell binary that with no url to
    // open, it launches with zero targets at all -- open()'s own
    // Page.navigate() below replaces this placeholder immediately.
    url: "about:blank",
    awaitPageTarget: true,
    logPrefix: "CHROMIUM",
  });
  port = browser.port;

  // deno-lint-ignore no-explicit-any
  let client: any;

  const result = {
    // Kills Chrome even when the DevTools WebSocket close never completes:
    // the socket close is bounded, and Chrome's exit closes it anyway.
    close: async () => {
      try {
        await closeClient(client);
      } finally {
        client = undefined;
        await browser.close();
      }
    },

    rawClient: () => client,

    open: async (url: string) => {
      // a second open() would otherwise leave the first WebSocket open
      await closeClient(client);
      client = await connectCdp(port, async (p) => await cdp({ port: p }));
      const { Network, Page } = client;
      await Network.enable();
      await Page.enable();
      await Page.navigate({ url });
      return new Promise((fulfill, _reject) => {
        Page.loadEventFired(() => {
          fulfill(null);
        });
      });
    },

    docQuerySelectorAll: async (cssSelector: string): Promise<number[]> => {
      await client.DOM.enable();
      const doc = await client.DOM.getDocument();
      const nodeIds = await client.DOM.querySelectorAll({
        nodeId: doc.root.nodeId,
        selector: cssSelector,
      });
      return nodeIds.nodeIds;
    },

    contents: async (cssSelector: string): Promise<string[]> => {
      const nodeIds = await result.docQuerySelectorAll(cssSelector);
      return Promise.all(
        // deno-lint-ignore no-explicit-any
        nodeIds.map(async (nodeId: any) => {
          return (await client.DOM.getOuterHTML({ nodeId })).outerHTML;
        }),
      );
    },

    // defaults to screenshotting at 4x scale = 392dpi.
    screenshots: async (
      cssSelector: string,
      scale = 4,
    ): Promise<{ nodeId: number; data: Uint8Array }[]> => {
      const nodeIds = await result.docQuerySelectorAll(cssSelector);
      const lst: { nodeId: number; data: Uint8Array }[] = [];
      for (const nodeId of nodeIds) {
        // the docs say that inline elements might return more than one box
        // TODO what do we do in that case?
        let quad;
        try {
          quad = (await client.DOM.getContentQuads({ nodeId })).quads[0];
        } catch (_e) {
          // TODO report error?
          continue;
        }
        const minX = Math.min(quad[0], quad[2], quad[4], quad[6]);
        const maxX = Math.max(quad[0], quad[2], quad[4], quad[6]);
        const minY = Math.min(quad[1], quad[3], quad[5], quad[7]);
        const maxY = Math.max(quad[1], quad[3], quad[5], quad[7]);
        try {
          const screenshot = await client.Page.captureScreenshot({
            clip: {
              x: minX,
              y: minY,
              width: maxX - minX,
              height: maxY - minY,
              scale,
            },
            fromSurface: true,
            captureBeyondViewport: true,
          });
          const buf = decode(screenshot.data);
          lst.push({ nodeId, data: buf });
        } catch (_e) {
          // TODO report error?
          continue;
        }
      }
      return lst;
    },
  };
  return result;
}
