import { expect, type Page, test } from "@playwright/test";
import { getUrl } from "../src/utils";

const transparent = "rgba(0, 0, 0, 0)";

test.describe("Code block styling", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(getUrl("/html/code-block-styling.html"));
  });

  // #13390
  test("a code block in a list item or a table cell has one background", async ({ page }) => {
    for (const container of ["li", "td"]) {
      const code = page.locator(`${container} pre.sourceCode > code.sourceCode`).first();
      await expect(code, container).toBeVisible();
      await expect(code, container).toHaveCSS("background-color", transparent);
    }
  });

  test("inline code keeps its own background", async ({ page }) => {
    for (const container of ["p", "li", "td"]) {
      const code = page.locator(`${container} code.sourceCode:not(pre > code)`).first();
      await expect(code, container).toBeVisible();
      await expect(code, container).not.toHaveCSS("background-color", transparent);
    }
  });

  // #15058
  test("a code block in a callout has the same left padding as one outside", async ({ page }) => {
    const outside = page.locator("main > div.sourceCode pre.sourceCode, main > div > div.sourceCode pre.sourceCode").first();
    const inside = page.locator(".callout pre.sourceCode").first();
    await expect(inside).toBeVisible();
    // The padding is in em, so compare it relative to each block's font size.
    const ratio = (el: Element) => {
      const cs = getComputedStyle(el);
      return parseFloat(cs.paddingLeft) / parseFloat(cs.fontSize);
    };
    const expected = await outside.evaluate(ratio);
    expect(expected).toBeGreaterThan(0);
    expect(await inside.evaluate(ratio)).toBeCloseTo(expected, 2);
  });

  // #15174
  test("a visually hidden code block is clipped on both axes", async ({ page }) => {
    const hidden = page.locator("pre.sourceCode.visually-hidden");
    await expect(hidden).toHaveCount(1);
    await expect(hidden).toHaveCSS("overflow-x", "hidden");
    await expect(hidden).toHaveCSS("overflow-y", "hidden");
  });
});

// #15059
test("the annotation gutter has no background when code blocks have none", async ({ page }) => {
  await page.goto(getUrl("/html/code-block-bg-false.html"));
  const gutter = page.locator(".code-annotation-gutter").first();
  await expect(gutter).toBeAttached();
  await expect(gutter).toHaveCSS("background-color", transparent);
});

test("theme rules override the code block rules", async ({ page }) => {
  await page.goto(getUrl("/html/code-block-theme-override.html"));
  await expect(page.locator("pre.sourceCode")).toHaveCSS("overflow-y", "scroll");
  for (const container of ["p", "li", "td"]) {
    const code = page.locator(`${container} code.sourceCode:not(pre > code)`).first();
    await expect(code, container).toBeVisible();
    await expect(code, container).toHaveCSS("background-color", "rgb(255, 0, 0)");
  }
});

// #15562
test.describe("Hidden code blocks", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(getUrl("/html/code-block-hidden.html"));
  });

  const scaffold = (page: Page, block: string) =>
    page.locator(`.code-copy-outer-scaffold:has(${block})`);

  test("a visually hidden code block leaves no frame and no gap", async ({ page }) => {
    const block = scaffold(page, "pre.visually-hidden");
    await expect(block).toHaveCount(1);
    const frame = block.locator("> div.sourceCode");
    await expect(frame).toHaveCSS("border-top-width", "0px");
    await expect(frame).toHaveCSS("margin-top", "0px");
    await expect(frame).toHaveCSS("margin-bottom", "0px");
    expect(await block.evaluate((el) => el.getBoundingClientRect().height)).toBe(0);
  });

  test("a hidden code block has no copy button", async ({ page }) => {
    for (const block of ["pre.visually-hidden", "div.sourceCode.hidden"]) {
      const button = scaffold(page, block).locator("> .code-copy-button");
      await expect(button, block).toBeAttached();
      await expect(button, block).toBeHidden();
    }
    await expect(scaffold(page, "#shown").locator("> .code-copy-button")).toBeVisible();
  });
});
