import { expect, Locator, Page, test } from "@playwright/test";
import { readFileSync } from "fs";
import { join } from "path";
import { getUrl, tabKey, tabUntilFocused } from "../src/utils";

// Regression tests for #15187. The back to top control used to be an `<a>`
// with no href, which keyboard users could not reach (WCAG 2.1.1). It is now
// a `<button>`. While the page is scrolled down it is concealed (opacity 0,
// no pointer events) but stays focusable, so Tab reaches it even when a page
// footer follows; it is revealed while it has focus.

// Disable the reduced-motion-gated `scroll-behavior: smooth` CSS so
// window.scrollTo takes effect synchronously.
test.use({ reducedMotion: "reduce", viewport: { width: 1280, height: 720 } });

const url = "website/back-to-top-keyboard/_site/index.html";

async function open(page: Page) {
  await page.goto(getUrl(url), { waitUntil: "load" });
  const backToTop = page.locator("#quarto-back-to-top");
  await expect(backToTop).toBeAttached();
  return backToTop;
}

// Scrolls to `top` and waits for the page's own scroll listener to have run.
const scrollToAndSettle = (page: Page, top: number) =>
  page.evaluate(
    (top) =>
      new Promise<void>((resolve) => {
        window.addEventListener("scroll", () => resolve(), { once: true });
        window.scrollTo({ top, behavior: "instant" });
      }),
    top,
  );

// Scrolls down, which conceals the control.
async function scrollDown(page: Page) {
  await scrollToAndSettle(page, 1500);
}

const isFocused = (locator: Locator) =>
  locator.evaluate((el) => el === document.activeElement);

test("back to top control is a button", async ({ page }) => {
  const backToTop = await open(page);
  await expect(backToTop).toHaveJSProperty("tagName", "BUTTON");
  await expect(backToTop).toHaveAttribute("type", "button");
  // Hidden elements have no role, so check the name once it is rendered.
  await scrollDown(page);
  await expect(page.getByRole("button", { name: "Back to top" })).toBeAttached();
});

test("scrolling down conceals the control without removing it from rendering", async ({
  page,
}) => {
  const backToTop = await open(page);
  await expect(backToTop).toHaveCSS("display", "none");
  await scrollDown(page);
  await expect(backToTop).toHaveCSS("opacity", "0");
  await expect(backToTop).not.toHaveCSS("display", "none");
  await expect(backToTop).toHaveCSS("pointer-events", "none");
});

test("Tab and Shift+Tab reach the control while it is concealed, before the footer", async ({
  page,
  browserName,
}) => {
  const backToTop = await open(page);
  await scrollDown(page);

  expect(await tabUntilFocused(page, browserName, backToTop)).toBe(true);

  // The footer link follows the control in the tab order.
  const footerLink = page.locator("footer a");
  await page.keyboard.press(tabKey(browserName));
  expect(await isFocused(footerLink)).toBe(true);

  await page.keyboard.press(tabKey(browserName, true));
  expect(await isFocused(backToTop)).toBe(true);
});

test("the control stays visible while it has focus", async ({
  page,
  browserName,
}) => {
  const backToTop = await open(page);
  await scrollDown(page);

  expect(await tabUntilFocused(page, browserName, backToTop)).toBe(true);
  await expect(backToTop).toHaveCSS("opacity", "1");
  await expect(backToTop).toBeVisible();

  // Scrolling down hides the control, unless it has focus.
  await page.keyboard.press("PageDown");
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(1500);
  expect(await isFocused(backToTop)).toBe(true);
  await expect(backToTop).toHaveCSS("opacity", "1");
  await expect(backToTop).not.toHaveCSS("display", "none");
});

for (const key of ["Enter", "Space"]) {
  test(`${key} activates the control: scroll to top, then Tab reaches the skip link`, async ({
    page,
    browserName,
  }) => {
    const backToTop = await open(page);
    await scrollDown(page);
    expect(await tabUntilFocused(page, browserName, backToTop)).toBe(true);

    await page.keyboard.press(key);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);

    // Focus left the control, which is now hidden at the top of the page.
    expect(await isFocused(backToTop)).toBe(false);
    await expect(backToTop).toBeHidden();

    // The next Tab starts at the top of the page: the skip link.
    await page.keyboard.press(tabKey(browserName));
    expect(await isFocused(page.locator("#quarto-skip-link"))).toBe(true);
  });
}

test("clicking the control scrolls to the top", async ({ page }) => {
  const backToTop = await open(page);
  await scrollToAndSettle(page, 1500);
  await scrollToAndSettle(page, 1000);
  await expect(backToTop).toBeVisible();
  await backToTop.click();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await expect(backToTop).toBeHidden();
});

test("the focused control has no axe violations", async ({
  page,
  browserName,
}) => {
  const backToTop = await open(page);
  await scrollDown(page);
  expect(await tabUntilFocused(page, browserName, backToTop)).toBe(true);
  await expect(backToTop).toBeVisible();

  await page.addScriptTag({
    content: readFileSync(
      join(__dirname, "../../../../src/resources/formats/html/axe/axe.min.js"),
      "utf8",
    ),
  });
  const violations = await page.evaluate(async () => {
    const axe = (window as any).axe;
    const result = await axe.run("#quarto-back-to-top");
    return result.violations.map((v: { id: string }) => v.id);
  });
  expect(violations).toEqual([]);
});

test("scrolling to the top while the control has focus hides it on blur", async ({
  page,
  browserName,
}) => {
  const backToTop = await open(page);
  await scrollDown(page);
  expect(await tabUntilFocused(page, browserName, backToTop)).toBe(true);

  await scrollToAndSettle(page, 0);
  await expect(backToTop).not.toHaveCSS("display", "none");

  await backToTop.blur();
  await expect(backToTop).toHaveCSS("display", "none");
});
