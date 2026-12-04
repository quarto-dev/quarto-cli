import { test, expect } from "@playwright/test";
import { tabKey, useDarkLightMode } from "../src/utils";

const url = "/html/lightbox-light-dark.html";

for (const mode of ["light", "dark"] as const) {
  const hidden = mode === "light" ? "dark" : "light";

  test.describe(`Lightbox link of ${hidden} content in ${mode} mode`, () => {
    test.use(useDarkLightMode(mode));

    test(`the ${hidden} content link is hidden and the ${mode} content link is shown`, async ({ page }) => {
      await page.goto(url);
      await expect(page.locator(`a.lightbox:has(img.${mode}-content)`)).toBeVisible();
      await expect(page.locator(`a.lightbox:has(img.${hidden}-content)`)).toHaveCSS("display", "none");
    });

    test(`Tab reaches the ${mode} content link and never focuses the ${hidden} content link`, async ({ page, browserName }) => {
      await page.goto(url);
      const shown = page.locator(`a.lightbox:has(img.${mode}-content)`);
      const focusedLightboxLinks: string[] = [];
      let reached = false;
      for (let i = 0; i < 25 && !reached; i++) {
        await page.keyboard.press(tabKey(browserName));
        const href = await page.evaluate(
          () => (document.activeElement as HTMLAnchorElement | null)?.closest("a.lightbox")?.getAttribute("href") ?? null,
        );
        if (href !== null) focusedLightboxLinks.push(href);
        reached = await shown.evaluate((el) => el === document.activeElement);
      }
      expect(reached).toBe(true);
      expect(focusedLightboxLinks).toEqual([`lightbox-light-dark/${mode}.svg`]);
    });
  });
}
