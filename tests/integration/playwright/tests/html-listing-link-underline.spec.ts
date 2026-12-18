import { expect, test } from "@playwright/test";

const base = "./listings/link-underline/_site";

test.describe("Link underline in table listing", () => {
  test("inline link in description cell is underlined", async ({ page }) => {
    await page.goto(`${base}/index.html`);
    await page.waitForSelector(".quarto-listing-table");

    const link = page
      .locator(".quarto-listing-table")
      .getByRole("link", { name: "link in the text" });
    await expect(link).toBeVisible();
    const decoration = await link.evaluate(
      (el) => getComputedStyle(el).textDecorationLine,
    );
    expect(decoration).toContain("underline");
  });

  test("title link in table listing has no underline", async ({ page }) => {
    await page.goto(`${base}/index.html`);
    await page.waitForSelector(".quarto-listing-table");

    const link = page.locator(".quarto-listing-table a.listing-title");
    await expect(link.first()).toBeVisible();
    const decoration = await link.first().evaluate(
      (el) => getComputedStyle(el).textDecorationLine,
    );
    expect(decoration).toContain("none");
  });

  test("header sort link in table listing has no underline", async ({ page }) => {
    await page.goto(`${base}/index.html`);
    await page.waitForSelector(".quarto-listing-table");

    const link = page.locator(".quarto-listing-table th a.sort").first();
    await expect(link).toBeVisible();
    const decoration = await link.evaluate(
      (el) => getComputedStyle(el).textDecorationLine,
    );
    expect(decoration).toContain("none");
  });
});
