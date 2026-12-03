import { test, expect, Page, Browser, BrowserContext } from '@playwright/test';
import { createHash, randomBytes } from 'node:crypto';
import { multiplexServerUrl } from '../src/utils';

async function getRevealState(page: Page) {
  return await page.evaluate(() => {
    const reveal = (window as any).Reveal;
    return reveal ? reveal.getState() : null;
  });
}

const SOCKET_PROPAGATION_DELAY = 500;
const MULTIPLEX_URL = '"url":"http://127.0.0.1:1948/"';
const MULTIPLEX_SECRET = '"secret":"c04998070a4ec17940ab3c52101daefd"';
const MULTIPLEX_ID = '"id":"52d3aedefbff55dbe54e1fa5229df99b849a33951c7c09afb6bcf7e6f33233c7"';

function newMultiplexSocket(): { secret: string; id: string } {
  const secret = randomBytes(16).toString('hex');
  const id = createHash('sha256').update(secret).digest('hex');
  return { secret, id };
}

// Parallel projects and other checkouts would otherwise share multiplex.qmd's fixed id.
async function routeMultiplexConfig(
  context: BrowserContext,
  socket: { secret: string; id: string }
): Promise<void> {
  const pages = [
    {
      name: 'revealjs/multiplex.html',
      pattern: '**/revealjs/multiplex.html',
      replacements: [
        [MULTIPLEX_URL, `"url":"${multiplexServerUrl}/"`],
        [MULTIPLEX_ID, `"id":"${socket.id}"`],
      ],
    },
    {
      name: 'revealjs/multiplex-speaker.html',
      pattern: '**/revealjs/multiplex-speaker.html',
      replacements: [
        [MULTIPLEX_URL, `"url":"${multiplexServerUrl}/"`],
        [MULTIPLEX_SECRET, `"secret":"${socket.secret}"`],
        [MULTIPLEX_ID, `"id":"${socket.id}"`],
      ],
    },
  ];

  for (const page of pages) {
    await context.route(page.pattern, async (route) => {
      const response = await route.fetch();
      let body = await response.text();
      for (const [original, replacement] of page.replacements) {
        if (!body.includes(original)) {
          throw new Error(`Expected ${original} in ${page.name}`);
        }
        body = body.replace(original, replacement);
      }
      const status = response.status();
      const headers = response.headers();
      delete headers['content-length'];
      await route.fulfill({ status, headers, body });
    });
  }
}

async function createMultiplexPage(
  browser: Browser,
  url: string,
  socket: { secret: string; id: string }
) {
  // A routed page has no remote address, so Chromium's Local Network Access check
  // blocks its socket to the loopback relay unless the context allows it.
  const context = await browser.newContext(
    browser.browserType().name() === 'chromium' ? { permissions: ['local-network-access'] } : {}
  );
  await routeMultiplexConfig(context, socket);
  const page = await context.newPage();
  await page.goto(url);
  // The plugin connects from a load handler, after goto returns; a master move sent
  // before the client is connected never reaches it.
  await expect.poll(() => page.evaluate(() =>
    Object.values((window as any).io.managers).some((manager: any) =>
      Object.values(manager.nsps).some((nsp: any) => nsp.connected)
    )
  )).toBe(true);
  return { context, page };
}

/**
 * Helper to create both master and client pages for multiplex testing
 */
async function createMultiplexPages(browser: Browser) {
  const socket = newMultiplexSocket();
  const master = await createMultiplexPage(browser, './revealjs/multiplex-speaker.html', socket);
  const client = await createMultiplexPage(browser, './revealjs/multiplex.html', socket);
  return { master, client };
}

async function expectSlidePositions(
  master: Page,
  client: Page,
  expectedMasterH: number,
  expectedClientH: number,
  expectedMasterV?: number,
  expectedClientV?: number
) {
  const expected = { masterH: expectedMasterH, clientH: expectedClientH, masterV: expectedMasterV, clientV: expectedClientV };
  // Polled: the client follows the master over the relay, so it lags by a variable delay.
  await expect.poll(async () => {
    const masterState = await getRevealState(master);
    const clientState = await getRevealState(client);
    return {
      masterH: masterState.indexh,
      clientH: clientState.indexh,
      masterV: expectedMasterV === undefined ? undefined : masterState.indexv,
      clientV: expectedClientV === undefined ? undefined : clientState.indexv,
    };
  }).toEqual(expected);
}

async function expectFragmentPositions(
  master: Page,
  client: Page,
  expectedMasterF: number,
  expectedClientF: number
) {
  await expect.poll(async () => {
    const masterState = await getRevealState(master);
    const clientState = await getRevealState(client);
    return { masterF: masterState.indexf, clientF: clientState.indexf };
  }).toEqual({ masterF: expectedMasterF, clientF: expectedClientF });
}

/**
 * Test the multiplex feature where a master presentation controls client presentations.
 * Tests: slide synchronization, fragment synchronization, and unidirectional control.
 */
test('multiplex: master controls client, fragments sync, and client cannot control master', async ({ browser }) => {
  const { master, client } = await createMultiplexPages(browser);

  try {
    // Both should start on title slide
    await expectSlidePositions(master.page, client.page, 0, 0, 0, 0);

    // Test 1: Basic slide synchronization
    await master.page.keyboard.press('ArrowRight');
    await expectSlidePositions(master.page, client.page, 1, 1);

    await master.page.keyboard.press('ArrowRight');
    await expectSlidePositions(master.page, client.page, 2, 2);

    // Test 2: Fragment synchronization on slide 3
    await master.page.keyboard.press('ArrowRight'); // slide 2 -> slide 3
    await expectSlidePositions(master.page, client.page, 3, 3);

    // Show first fragment
    await master.page.keyboard.press('ArrowRight');
    await expectFragmentPositions(master.page, client.page, 0, 0);

    // Show second fragment
    await master.page.keyboard.press('ArrowRight');
    await expectFragmentPositions(master.page, client.page, 1, 1);

    // Test 3: Client cannot control master
    // Navigate back to title slide
    await master.page.goto('./revealjs/multiplex-speaker.html#/');
    await expectSlidePositions(master.page, client.page, 0, 0);

    // Client tries to navigate (should not affect master)
    await client.page.keyboard.press('ArrowRight');
    // Polling cannot show that nothing arrives, so give a leak time to reach the master.
    await client.page.waitForTimeout(SOCKET_PROPAGATION_DELAY);
    await expectSlidePositions(master.page, client.page, 0, 1);

    // Master overrides client's position
    await master.page.keyboard.press('ArrowRight');
    await master.page.keyboard.press('ArrowRight');
    await expectSlidePositions(master.page, client.page, 2, 2);

  } finally {
    await master.context.close();
    await client.context.close();
  }
});
