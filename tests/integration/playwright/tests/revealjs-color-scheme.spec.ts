import { test, expect, Page } from '@playwright/test';

const light = 'rgb(255, 255, 255)';
const dark = 'rgb(25, 25, 25)';

const url = (name: string) => `./revealjs/color-scheme/${name}.html`;

// the deck background comes from the theme
async function expectMode(page: Page, mode: 'light' | 'dark') {
  await expect(page.locator('body')).toHaveCSS('background-color', mode === 'dark' ? dark : light);
  await expect(page.locator('body')).toHaveClass(new RegExp(`(^| )quarto-${mode}( |$)`));
  await expect(page.locator('body')).not.toHaveClass(new RegExp(`(^| )quarto-${mode === 'dark' ? 'light' : 'dark'}( |$)`));
}

async function openTools(page: Page) {
  await page.keyboard.press('m');
  await page.locator('.slide-menu-toolbar li', { hasText: 'Tools' }).click();
}

const themeItem = (page: Page, name: 'Auto' | 'Light' | 'Dark') =>
  page.getByRole('button', { name: `${name} Theme` });

async function choose(page: Page, name: 'Auto' | 'Light' | 'Dark') {
  await openTools(page);
  await themeItem(page, name).click();
  await expect(page.locator('.slide-menu')).not.toHaveClass(/active/);
}

async function expectChecked(page: Page, name: 'Auto' | 'Light' | 'Dark') {
  for (const item of ['Auto', 'Light', 'Dark'] as const) {
    const locator = page.locator(`.slide-menu [data-color-scheme="${item.toLowerCase()}"]`);
    if (await locator.count() > 0) {
      await expect(locator).toHaveAttribute('aria-pressed', String(item === name));
    }
  }
}

const importKeyword = (page: Page) => page.locator('#first-slide span.im').first();

test.describe('Deck that follows the system', () => {
  for (const mode of ['light', 'dark'] as const) {
    test(`loads in ${mode} mode`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: mode });
      await page.goto(url('follow-system'));
      await expectMode(page, mode);
    });
  }

  test('follows a change of the preference', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto(url('follow-system') + '#/second-slide');
    await expectMode(page, 'light');
    await page.emulateMedia({ colorScheme: 'dark' });
    await expectMode(page, 'dark');
    await expect(page.locator('#second-slide')).toHaveClass(/present/);
    await page.emulateMedia({ colorScheme: 'light' });
    await expectMode(page, 'light');
  });

  test('keeps the choice of the reader', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto(url('follow-system'));
    await choose(page, 'Dark');
    await expectMode(page, 'dark');
    // over a change of the preference
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.emulateMedia({ colorScheme: 'light' });
    await expectMode(page, 'dark');
    // and on the next visit
    await page.reload();
    await expectMode(page, 'dark');
    await expectChecked(page, 'Dark');
    await choose(page, 'Light');
    await expectMode(page, 'light');
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.reload();
    await expectMode(page, 'light');
    await expectChecked(page, 'Light');
  });

  test('follows the preference again with Auto', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto(url('follow-system') + '#/second-slide');
    await expectChecked(page, 'Auto');
    // a choice that matches the preference is kept too
    await choose(page, 'Light');
    await expectChecked(page, 'Light');
    await page.emulateMedia({ colorScheme: 'dark' });
    await expectMode(page, 'light');
    await choose(page, 'Auto');
    await expectMode(page, 'dark');
    await expectChecked(page, 'Auto');
    await page.emulateMedia({ colorScheme: 'light' });
    await expectMode(page, 'light');
    await page.reload();
    await expectChecked(page, 'Auto');
    await expect(page.locator('#second-slide')).toHaveClass(/present/);
  });

  test('follows the preference again when storage is cleared', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto(url('follow-system'));
    await choose(page, 'Light');
    await page.evaluate(() => localStorage.clear());
    await page.emulateMedia({ colorScheme: 'dark' });
    await expectMode(page, 'dark');
  });

  test('can be chosen with the keyboard', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto(url('follow-system'));
    await openTools(page);
    await themeItem(page, 'Dark').focus();
    await page.keyboard.press('Enter');
    await expectMode(page, 'dark');
  });

  test('keeps the choice of the reader when storage is not available', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() { throw new DOMException('denied', 'SecurityError'); }
      });
    });
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto(url('follow-system'));
    await page.evaluate(() => (window as any).quartoToggleColorScheme());
    await expectMode(page, 'dark');
    await page.evaluate(() => (window as any).quartoToggleColorScheme());
    await expectMode(page, 'light');
  });

  test('switches another open deck', async ({ page, context }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto(url('follow-system'));
    const other = await context.newPage();
    await other.emulateMedia({ colorScheme: 'light' });
    await other.goto(url('follow-system'));
    await expectMode(other, 'light');
    await page.evaluate(() => (window as any).quartoToggleColorScheme());
    await expectMode(other, 'dark');
  });

  test('switches highlighting and mode specific content on the current slide', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto(url('follow-system') + '#/first-slide');
    await expect(importKeyword(page)).toHaveCSS('color', 'rgb(84, 84, 84)');
    await choose(page, 'Dark');
    // dracula
    await expect(importKeyword(page)).toHaveCSS('color', 'rgb(255, 121, 198)');
    await expect(page.locator('#first-slide')).toHaveClass(/present/);
    await page.goto(url('follow-system') + '#/second-slide');
    await expect(page.locator('#second-slide .dark-content')).toBeVisible();
    await expect(page.locator('#second-slide .light-content')).toBeHidden();
    await choose(page, 'Light');
    await expect(page.locator('#second-slide .dark-content')).toBeHidden();
    await expect(page.locator('#second-slide .light-content')).toBeVisible();
  });

  test('needs no network to switch', async ({ page, context }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto(url('follow-system'), { waitUntil: 'networkidle' });
    await context.setOffline(true);
    const failed: string[] = [];
    page.on('requestfailed', (request) => failed.push(request.url()));
    await page.evaluate(() => (window as any).quartoToggleColorScheme());
    await expectMode(page, 'dark');
    expect(failed.filter((u) => u.includes('.css'))).toEqual([]);
  });
});

for (const { name, initial, other, choice } of [
  { name: 'default-light', initial: 'light', other: 'dark', choice: 'Dark' },
  { name: 'default-dark', initial: 'dark', other: 'light', choice: 'Light' },
] as const) {
  test(`Deck with ${name} ignores the preference of the system`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: other });
    await page.goto(url(name));
    await expectMode(page, initial);
    await expectChecked(page, initial === 'dark' ? 'Dark' : 'Light');
    await expect(page.locator('.slide-menu [data-color-scheme]')).toHaveCount(2);
    await choose(page, choice);
    await expectMode(page, other);
    await page.reload();
    await expectMode(page, other);
  });
}

test('Deck in a single file switches themes', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto(url('embed-resources'));
  await expectMode(page, 'dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await expectMode(page, 'light');
  await choose(page, 'Dark');
  await expectMode(page, 'dark');
});

test('Rules of a custom dark theme do not apply in light mode', async ({ page }) => {
  await page.goto(url('custom') + '#/first-slide');
  const heading = page.locator('#first-slide h2');
  await expect(heading).toHaveCSS('font-style', 'normal');
  await choose(page, 'Dark');
  await expect(heading).toHaveCSS('font-style', 'italic');
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(16, 32, 48)');
});

test('Deck with a single theme has nothing to switch', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(url('single-theme'));
  await expectMode(page, 'dark');
  await openTools(page);
  await expect(page.getByRole('link', { name: 'Keyboard Help' })).toBeVisible();
  await expect(page.locator('.slide-menu [data-color-scheme]')).toHaveCount(0);
  expect(await page.evaluate(() => typeof (window as any).quartoToggleColorScheme)).toBe('undefined');
});
