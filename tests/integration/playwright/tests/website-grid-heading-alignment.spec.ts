import { expect, test, type Locator } from "@playwright/test";
import { getUrl } from "../src/utils";

// Below the `lg` breakpoint, the website navigation styles reduce the top
// margin of the first heading on the page to 1rem. That rule must not reach
// headings nested in a grid, where it only hit the first column and left the
// column headings misaligned (#15421).

async function marginTopInRem(heading: Locator) {
  return await heading.evaluate((el) => {
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    return parseFloat(getComputedStyle(el).marginTop) / rem;
  });
}

test.describe("website headings below the lg breakpoint", () => {
  test.use({ viewport: { width: 800, height: 800 } });

  test("grid column headings share the same top offset", async ({ page }) => {
    await page.goto(getUrl("website/grid-heading-alignment/_site/index.html"));
    const left = page.getByRole("heading", { level: 2, name: "Left" });
    const right = page.getByRole("heading", { level: 2, name: "Right" });
    await expect(left).toBeVisible();
    await expect(right).toBeVisible();

    expect(await marginTopInRem(left)).toBe(2);
    expect(await marginTopInRem(right)).toBe(2);
    const leftBox = await left.boundingBox();
    const rightBox = await right.boundingBox();
    expect(leftBox?.y).toBe(rightBox?.y);
  });

  test("first heading of the page keeps the reduced margin", async ({ page }) => {
    await page.goto(
      getUrl("website/grid-heading-alignment/_site/first-heading.html"),
    );
    const first = page.getByRole("heading", { level: 2, name: "First" });
    const second = page.getByRole("heading", { level: 2, name: "Second" });
    await expect(first).toBeVisible();

    expect(await marginTopInRem(first)).toBe(1);
    expect(await marginTopInRem(second)).toBe(2);
  });
});
