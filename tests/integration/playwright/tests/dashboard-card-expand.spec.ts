import { test, expect } from '@playwright/test';

const dashboard = '/dashboard/card-expand-dark.html';

async function expectIconFollowsButtonColor(page) {
  const card = page.locator('.card').first();
  await card.hover();
  const button = card.locator('.bslib-full-screen-enter');
  await expect(button).toBeVisible();
  const buttonColor = await button.evaluate((el) => getComputedStyle(el).color);
  await expect(button.locator('svg')).toHaveCSS('fill', buttonColor);
}

// https://github.com/quarto-dev/quarto-cli/issues/15447
test('card expand icon uses the button colour in light mode', async ({ page }) => {
  await page.goto(dashboard);
  await expect(page.locator('body')).toHaveClass(/quarto-light/);
  await expectIconFollowsButtonColor(page);
});

test('card expand icon uses the button colour in dark mode', async ({ page }) => {
  await page.goto(dashboard);
  await page.locator('.quarto-color-scheme-toggle').first().click();
  await expect(page.locator('body')).toHaveClass(/quarto-dark/);
  await expectIconFollowsButtonColor(page);
});
