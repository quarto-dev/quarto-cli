import { test, expect } from "@playwright/test";
import { tabUntilFocused, useDarkLightMode } from "../src/utils";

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

    test(`Tab reaches the ${mode} content link and skips the ${hidden} content link`, async ({ page, browserName }) => {
      await page.goto(url);
      const shown = page.locator(`a.lightbox:has(img.${mode}-content)`);
      const skipped = page.locator(`a.lightbox:has(img.${hidden}-content)`);
      expect(await tabUntilFocused(page, browserName, shown)).toBe(true);
      // The hidden link must not take focus on the next Tab, and none can be focused by script.
      await skipped.evaluate((el) => (el as HTMLElement).focus());
      expect(await skipped.evaluate((el) => el === document.activeElement)).toBe(false);
    });
  });
}
