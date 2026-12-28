import { test, expect } from '@playwright/test';
import { tabKey } from '../src/utils';

const dashboard = '/dashboard/hash-navigation.html';

const heatPane = (page) => page.locator('#heat.dashboard-page');
const coolPane = (page) => page.locator('#cool.dashboard-page');

// https://github.com/quarto-dev/quarto-cli/issues/14818
test.describe('a hash that names no page leaves the pages alone', () => {
  test('on load', async ({ page }) => {
    await page.goto(`${dashboard}#no-such-thing`);
    await expect(heatPane(page)).toHaveClass(/active/);
    await expect(coolPane(page)).not.toHaveClass(/active/);
    await expect(page.locator('html')).not.toHaveClass(/hidden/);
  });

  test('on a hash change', async ({ page }) => {
    await page.goto(dashboard);
    await expect(heatPane(page)).toHaveClass(/active/);
    // an in-page anchor that exists but is not a page, such as a footnote
    await page.evaluate(() => { window.location.hash = '#fn1'; });
    await expect(heatPane(page)).toHaveClass(/active/);
  });

  // isPage used to build a selector from the hash, which throws for a hash
  // that is not a valid CSS selector and left the whole dashboard hidden
  test('when the hash is not a valid CSS selector', async ({ page }) => {
    await page.goto(`${dashboard}#1foo`);
    await expect(page.locator('html')).not.toHaveClass(/hidden/);
    await expect(heatPane(page)).toHaveClass(/active/);
  });

  // decodeURIComponent throws for malformed percent-encoding, which aborted
  // the DOMContentLoaded handler before the hidden class was removed
  test('when the hash is malformed percent-encoding', async ({ page }) => {
    await page.goto(`${dashboard}#%`);
    await expect(page.locator('html')).not.toHaveClass(/hidden/);
    await expect(heatPane(page)).toHaveClass(/active/);
  });
});

test('page navigation and history still work', async ({ page }) => {
  await page.goto(dashboard);
  await expect(heatPane(page)).toHaveClass(/active/);

  await page.locator('.navbar .nav-link[data-bs-target="#cool"]').click();
  await expect(coolPane(page)).toHaveClass(/active/);
  await expect(heatPane(page)).not.toHaveClass(/active/);

  await page.goBack();
  await expect(heatPane(page)).toHaveClass(/active/);

  await page.goForward();
  await expect(coolPane(page)).toHaveClass(/active/);
});

// https://github.com/quarto-dev/quarto-cli/issues/14829
test('arrow keys update the page URL and scrolling layout', async ({ page }) => {
  await page.goto(dashboard);
  const content = page.locator('.quarto-dashboard-content');
  await expect(page.locator('body')).toHaveClass(/dashboard-fill/);

  await page.locator('#tab-heat').press('ArrowRight');
  await expect(coolPane(page)).toBeVisible();
  await expect(page).toHaveURL(`${dashboard}#cool`);
  await expect(content).toHaveClass(/dashboard-scrolling/);
  await expect(page.locator('body')).not.toHaveClass(/dashboard-fill/);

  await page.goBack();
  await expect(heatPane(page)).toBeVisible();
  await expect(page).toHaveURL(dashboard);
  await expect(page.locator('body')).toHaveClass(/dashboard-fill/);
  await expect(content).not.toHaveClass(/dashboard-scrolling/);

  await page.goForward();
  await expect(coolPane(page)).toBeVisible();
  await expect(page).toHaveURL(`${dashboard}#cool`);
  await expect(content).toHaveClass(/dashboard-scrolling/);
});

test('holding an arrow key updates the layout on every tab but adds one history entry', async ({ page }) => {
  await page.goto(dashboard);
  await page.locator('#tab-heat').focus();
  await page.keyboard.down('ArrowRight');
  await expect(page).toHaveURL(`${dashboard}#cool`);

  // Repeated keydowns without a keyup simulate holding the key.
  const content = page.locator('.quarto-dashboard-content');
  await page.keyboard.down('ArrowRight');
  await expect(content).not.toHaveClass(/dashboard-scrolling/);
  // Replacing the URL on every repeat also hits the browser's rate limit.
  await expect(page).toHaveURL(`${dashboard}#cool`);
  await page.keyboard.down('ArrowRight');
  await expect(content).toHaveClass(/dashboard-scrolling/);
  await page.keyboard.down('ArrowRight');
  await page.keyboard.up('ArrowRight');
  await expect(page).toHaveURL(`${dashboard}#heat`);
  await expect(heatPane(page)).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(dashboard);
  await page.goForward();
  await expect(page).toHaveURL(`${dashboard}#heat`);
});

test('releasing an arrow key does not undo Back', async ({ page }) => {
  await page.goto(dashboard);
  await page.locator('#tab-heat').focus();
  await page.keyboard.down('ArrowRight');
  await page.keyboard.down('ArrowRight');
  await expect(heatPane(page)).toBeVisible();

  await page.goBack();
  await page.keyboard.up('ArrowRight');
  await expect(page).toHaveURL(dashboard);
  await expect(heatPane(page)).toBeVisible();
});

test('holding an arrow after Back preserves the entry we returned to', async ({ page }) => {
  await page.goto(dashboard);
  await page.locator('#tab-heat').press('ArrowRight');
  await page.goBack();
  await expect(heatPane(page)).toBeVisible();

  // After Back, focus can still be on Cool. The first keydown then moves
  // focus to the already active Heat tab without activating a new page.
  await page.locator('#tab-cool').focus();
  await page.keyboard.down('ArrowRight');
  await expect(heatPane(page)).toBeVisible();
  await page.keyboard.down('ArrowRight');
  await page.keyboard.up('ArrowRight');
  await expect(page).toHaveURL(`${dashboard}#cool`);

  await page.goBack();
  await expect(page).toHaveURL(dashboard);
  await expect(heatPane(page)).toBeVisible();
});

test('following a footnote while holding an arrow preserves the page in history', async ({ page }) => {
  await page.goto(dashboard);
  await page.locator('#tab-heat').focus();
  await page.keyboard.down('ArrowRight');
  await page.keyboard.down('ArrowRight');
  await expect(heatPane(page)).toBeVisible();
  await page.locator('#fnref1').click();
  await page.keyboard.up('ArrowRight');
  await expect(page).toHaveURL(`${dashboard}#fn1`);

  await page.goBack();
  await expect(page).toHaveURL(`${dashboard}#heat`);
  await expect(heatPane(page)).toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL(`${dashboard}#fn1`);
  await expect(heatPane(page)).toBeVisible();
});

test('a rejected history write still leaves the selected page usable', async ({ page }) => {
  await page.goto(dashboard);
  await page.evaluate(() => {
    history.pushState = () => { throw new DOMException('Rate limit', 'SecurityError'); };
  });
  await page.locator('#tab-heat').press('ArrowRight');
  await expect(coolPane(page)).toBeVisible();
  await expect(page.locator('.quarto-dashboard-content')).toHaveClass(/dashboard-scrolling/);
  await expect(page).toHaveURL(`${dashboard}#cool`);
  await expect(page.locator('#tab-cool')).toBeFocused();
});

// https://github.com/quarto-dev/quarto-cli/issues/14819
test('landing on a page hash starts tabbing at the top of the document', async ({ page, browserName }) => {
  await page.goto(`${dashboard}#cool`);
  await expect(coolPane(page)).toHaveClass(/active/);

  // the browser would otherwise start sequential focus inside the target
  // pane, which puts the navbar out of reach of a forward Tab
  await page.keyboard.press(tabKey(browserName));
  const firstStop = await page.evaluate(() => ({
    isBody: document.activeElement === document.body,
    insideAPage: document.activeElement?.closest('.dashboard-page') !== null,
  }));
  expect(firstStop.isBody).toBe(false);
  expect(firstStop.insideAPage).toBe(false);

  // the navbar tab for the current page is reachable by tabbing forward.
  // the exact number of stops before it depends on what else the format
  // puts at the top of the body, so tab forward a bounded number of times
  // rather than assuming a fixed position.
  let reachedNavbarTab = false;
  for (let i = 0; i < 5 && !reachedNavbarTab; i++) {
    reachedNavbarTab = await page.evaluate(
      () => document.activeElement?.id === 'tab-cool'
    );
    if (!reachedNavbarTab) {
      await page.keyboard.press(tabKey(browserName));
    }
  }
  expect(reachedNavbarTab).toBe(true);
});
