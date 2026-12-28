/*
 * website-navbar-brand.spec.ts
 *
 * Copyright (C) 2026 Posit Software, PBC
 */

import { expect, test } from "@playwright/test";

// The navbar logo and title go to the same page, so they are one link (#15442).
const brandPage = "./website/navbar-brand/_site/index.html";
const hrefPage = "./website/navbar-brand-href/_site/index.html";

const viewports = [
  { name: "wide", width: 1280, height: 720 },
  { name: "narrow", width: 390, height: 844 },
];

for (const mode of ["light", "dark"] as const) {
  test.describe(`Navbar brand in ${mode} mode`, () => {
    test.use({ colorScheme: mode });

    test("Logo and title are one link, named by the title", async ({ page }) => {
      await page.goto(brandPage);

      const links = page.locator(".navbar-brand-container").getByRole("link");
      await expect(links).toHaveCount(1);
      // quarto-nav.js makes the href absolute and drops index.html.
      await expect(links).toHaveAttribute("href", /\/navbar-brand\/_site\/(index\.html)?$/);
      // The logo has empty alt text, so the name is not "<logo> Brand title".
      await expect(links).toHaveAccessibleName("Brand title");
      await expect(links.locator(`img.${mode}-content`)).toBeVisible();
      await expect(links.locator(".navbar-title")).toHaveText("Brand title");
    });

    for (const viewport of viewports) {
      test(`Logo and title keep their spacing and alignment (${viewport.name})`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await page.goto(brandPage);

        const logo = page.locator(`.navbar-brand-container img.${mode}-content`);
        const title = page.locator(".navbar-brand-container .navbar-title");
        const titleLink = page.locator(".navbar-brand-container a:has(.navbar-title)");
        await expect(logo).toBeVisible();

        const logoBox = (await logo.boundingBox())!;
        const linkBox = (await titleLink.boundingBox())!;
        const textLeft = await title.evaluate((el) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          return range.getBoundingClientRect().left;
        });

        // The title text starts 4px after the logo, whose 4px padding is inside its box.
        expect(textLeft - (logoBox.x + logoBox.width)).toBeCloseTo(4, 0);
        // The logo is centred on the title's line.
        expect(logoBox.y + logoBox.height / 2).toBeCloseTo(linkBox.y + linkBox.height / 2, 0);
        // Bootstrap's brand margin (1rem) still separates the title from what follows.
        const rem = await page.evaluate(() => getComputedStyle(document.documentElement).fontSize);
        await expect(titleLink).toHaveCSS("margin-right", rem);
      });
    }
  });
}

test("logo-href sets the one link, and the author's logo-alt is kept", async ({ page }) => {
  await page.goto(hrefPage);

  const links = page.locator(".navbar-brand-container").getByRole("link");
  await expect(links).toHaveCount(1);
  await expect(links).toHaveAttribute("href", /\/navbar-brand-href\/_site\/about\.html$/);
  await expect(links.locator("img.light-content")).toHaveAttribute("alt", "Example logo");
  await expect(links).toHaveAccessibleName("Example logo Brand title");
});
