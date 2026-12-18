import { expect, Locator, test } from "@playwright/test";
import { expectCloseTo, getUrl } from "../src/utils";

const beforeSize = (locator: Locator) =>
  locator.evaluate((el) => {
    const style = getComputedStyle(el, "::before");
    return {
      width: parseFloat(style.width),
      height: parseFloat(style.height),
      backgroundSize: style.backgroundSize.split(" ").map(parseFloat),
      fontSize: parseFloat(getComputedStyle(el).fontSize),
    };
  });

test("colour scheme toggle icon matches the sidebar tool icons", async ({
  page,
}) => {
  await page.goto(getUrl("website/toggle-icon-size-15179/_site/index.html"), {
    waitUntil: "load",
  });
  await page.evaluate(() => document.fonts.ready);

  const tools = page.locator(".sidebar-tools-main");
  const toggleIcon = tools.locator(".quarto-color-scheme-toggle .bi");
  const linkIcon = tools.locator("a.quarto-navigation-tool .bi").first();
  await expect(toggleIcon).toHaveCount(1);
  await expect(tools.locator("a.quarto-navigation-tool")).toHaveCount(2);

  const toggle = await beforeSize(toggleIcon);
  const link = await beforeSize(linkIcon);
  expectCloseTo(toggle.width, link.width, 0.5);
  expectCloseTo(toggle.height, link.height, 0.5);
  // The background image must scale with the box, or the icon is clipped or
  // drawn at its old size inside the new box.
  expectCloseTo(toggle.backgroundSize[0], toggle.width, 0.5);
  expectCloseTo(toggle.backgroundSize[1], toggle.height, 0.5);
});

test("colour scheme toggle icon is 1em of its container in the navbar", async ({
  page,
}) => {
  await page.goto(
    getUrl("website/toggle-icon-size-15179-navbar/_site/index.html"),
    { waitUntil: "load" },
  );
  await page.evaluate(() => document.fonts.ready);

  const toggleIcon = page.locator(".navbar .quarto-color-scheme-toggle .bi");
  await expect(toggleIcon).toHaveCount(1);

  // The navbar font size equals the root font size, so 1em and 1rem match
  // there. A different font size tells the two units apart.
  await page.addStyleTag({
    content: ".navbar .quarto-color-scheme-toggle { font-size: 24px; }",
  });
  const size = await beforeSize(toggleIcon);
  expectCloseTo(size.fontSize, 24);
  expectCloseTo(size.width, 24);
  expectCloseTo(size.height, 24);
  expectCloseTo(size.backgroundSize[0], 24);
  expectCloseTo(size.backgroundSize[1], 24);
});
