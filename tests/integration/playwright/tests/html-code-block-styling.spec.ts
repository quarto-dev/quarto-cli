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
  const scaffold = (page: Page, block: string) =>
    page.locator(`.code-copy-outer-scaffold:has(${block})`);

  for (const doc of ["code-block-hidden", "code-block-hidden-dashboard"]) {
    test(`${doc}: a hidden code block leaves no box and no copy button`, async ({ page }) => {
      await page.goto(getUrl(`/html/${doc}.html`));
      for (const block of ["pre.visually-hidden", "div.sourceCode.hidden"]) {
        const wrapper = scaffold(page, block);
        await expect(wrapper, block).toHaveCount(1);
        await expect(wrapper.locator("> .code-copy-button"), block).toHaveCSS("display", "none");
        // One box with no height: it takes no space, but it still separates the
        // text around it.
        const heights = await wrapper.evaluate((el) =>
          Array.from(el.getClientRects(), (rect) => rect.height)
        );
        expect(heights, block).toEqual([0]);
      }
      // The block keeps a box, so a link to its id can scroll to it.
      const frame = page.locator("div.sourceCode:has(> pre.visually-hidden)");
      expect(await frame.evaluate((el) => el.getClientRects().length)).toBe(1);
      await expect(frame).toHaveCSS("margin-top", "0px");
      await expect(scaffold(page, "#shown").locator("> .code-copy-button")).toBeVisible();
    });
  }

  test("a revealjs code block that stays visible keeps its copy button", async ({ page }) => {
    await page.goto(getUrl("/html/code-block-hidden-revealjs.html"));
    await expect(page.locator("pre.visually-hidden")).toBeVisible();
    await expect(scaffold(page, "pre.visually-hidden").locator("> .code-copy-button"))
      .toBeVisible();
  });
});
