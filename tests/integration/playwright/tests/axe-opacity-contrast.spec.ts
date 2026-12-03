import { test, expect, Page } from '@playwright/test';
import { useDarkLightMode } from '../src/utils';

// Opacity blends descendants toward the background, so links inside headings,
// the appendix and the category badges failed color-contrast (#14679, #15167, #15169).

async function contrastViolations(page: Page, url: string, scheme: 'light' | 'dark') {
  const messages: string[] = [];
  page.on('console', msg => {
    if (msg.type() === 'log') messages.push(msg.text());
  });
  await page.goto(url);
  await expect(page.locator('body')).toHaveClass(scheme === 'dark' ? /quarto-dark/ : /quarto-light/);
  await page.locator('[data-quarto-axe-complete]').waitFor({ timeout: 15000 });
  for (const selector of ['h3 a', 'h4 a', '.quarto-appendix-heading', '#footnotes > ol', '.quarto-category']) {
    await expect(page.locator(selector).first(), selector).toBeVisible();
  }
  for (const m of messages) {
    try {
      const parsed = JSON.parse(m);
      if (parsed.violations !== undefined) {
        return parsed.violations.filter((v: { id: string }) => v.id === 'color-contrast');
      }
    } catch {
      // not JSON
    }
  }
  throw new Error('axe JSON result not found in console output');
}

const cases = [
  { name: 'default theme', url: '/html/axe-opacity-contrast.html' },
  { name: 'cosmo with banner', url: '/html/axe-opacity-contrast-banner.html' },
];

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`${scheme} scheme`, () => {
    test.use(useDarkLightMode(scheme));
    for (const { name, url } of cases) {
      test(`no opacity contrast violation, ${name}`, async ({ page }) => {
        expect(await contrastViolations(page, url, scheme)).toEqual([]);
      });
    }
  });
}

test('appendix, headings and badges do not use opacity', async ({ page }) => {
  await page.goto('/html/axe-opacity-contrast.html');
  const selectors = [
    'h3', 'h4', 'h5', 'h6',
    '.quarto-appendix-heading',
    '#footnotes > ol',
    '.quarto-category',
  ];
  for (const selector of selectors) {
    const opacity = await page.locator(selector).first().evaluate(el => getComputedStyle(el).opacity);
    expect(opacity, selector).toBe('1');
  }
});
