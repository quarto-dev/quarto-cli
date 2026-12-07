import { expect, Locator, test } from "@playwright/test";
import { getUrl } from "../src/utils";

// Regression tests for #15179. The colour scheme toggle icon was sized in rem,
// so in the docked sidebar tools row (smaller font size) it was drawn larger
// than the other tool icons. It must follow the font size of its container.

const beforeSize = (locator: Locator) =>
  locator.evaluate((el) => {
    const style = getComputedStyle(el, "::before");
    return { width: style.width, height: style.height };
  });

test("colour scheme toggle icon matches the sidebar tool icons", async ({
  page,
}) => {
  await page.goto(getUrl("website/toggle-icon-size-15179/_site/index.html"), {
    waitUntil: "load",
  });

  const tools = page.locator(".sidebar-tools-main");
  const toggleIcon = tools.locator(".quarto-color-scheme-toggle .bi");
  const linkIcon = tools.locator("a.quarto-navigation-tool .bi").first();
  await expect(toggleIcon).toHaveCount(1);
  await expect(tools.locator("a.quarto-navigation-tool")).toHaveCount(2);

  const toggle = await beforeSize(toggleIcon);
  const link = await beforeSize(linkIcon);
  expect(toggle).toEqual(link);
});

test("colour scheme toggle icon is 1em of its container in the navbar", async ({
  page,
}) => {
  await page.goto(
    getUrl("website/toggle-icon-size-15179-navbar/_site/index.html"),
    { waitUntil: "load" },
  );

  const toggleIcon = page.locator(
    ".navbar .quarto-color-scheme-toggle .bi",
  );
  await expect(toggleIcon).toHaveCount(1);
  const { fontSize, size } = await toggleIcon.evaluate((el) => {
    const style = getComputedStyle(el, "::before");
    return {
      fontSize: getComputedStyle(el).fontSize,
      size: { width: style.width, height: style.height },
    };
  });
  expect(size).toEqual({ width: fontSize, height: fontSize });
});
