import { expect, test } from "@playwright/test";
import { tabUntilFocused } from "../src/utils";

for (const width of [1280, 390]) {
  test(`Navbar menu keyboard controls at ${width}px`, async ({ page, browserName }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("./website/navbar-new-tab/_site/index.html");
    if (width === 390) {
      await page.locator("button.navbar-toggler").click();
    }

    const toggle = page.getByRole("button", { name: "Menu", exact: true });
    const item = page.getByRole("link", { name: "Menu link", exact: true });
    await expect(toggle).toBeVisible();
    expect(await tabUntilFocused(page, browserName, toggle)).toBe(true);
    for (const key of ["Space", "Enter"]) {
      await page.keyboard.press(key);
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      await expect(item).toBeVisible();
      await page.keyboard.press("ArrowDown");
      await expect(item).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
      await expect(toggle).toBeFocused();
      await expect(item).toBeHidden();
    }
  });
}

test("Website menus leave dashboard tabs and history alone", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("./website/dashboard-navbar/_site/index.html#second");
  const url = page.url();
  const historyLength = await page.evaluate(() => history.length);
  const menu = page.getByRole("button", { name: "Menu", exact: true });
  await menu.press("Space");
  await expect(menu).toHaveAttribute("aria-expanded", "true");
  await menu.press("Escape");
  expect(errors).toEqual([]);
  await expect(page).toHaveURL(url);
  expect(await page.evaluate(() => history.length)).toBe(historyLength);
  await expect(page.locator("#tab-second")).toHaveClass(/active/);
  await expect(page.locator("#second.dashboard-page")).toBeVisible();

  await page.locator("#tab-first").click();
  await expect(page).toHaveURL(/#first$/);
  await expect(page.locator("#first.dashboard-page")).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(url);
  await expect(page.locator("#second.dashboard-page")).toBeVisible();
  await expect(page.getByRole("link", { name: "Home" })).toHaveClass(/active/);
});
