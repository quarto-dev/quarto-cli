import { expect, test } from "@playwright/test";
import { getUrl, tabKey } from "../src/utils";

// Regression tests for #13463. On a plain document (no navbar to hold it) the
// dark/light mode toggle is created by the after-body script at
// DOMContentLoaded and floated in the top right. It has to land inside a
// landmark, so that landmark navigation can reach it, without changing where
// it is drawn: the toggle is positioned against the page, so its container
// must stay a direct child of body and must not be positioned or a grid.

test("fallback color-scheme toggle sits in a header landmark", async ({
  page,
}) => {
  await page.goto(getUrl("html/color-scheme-toggle-plain.html"), {
    waitUntil: "load",
  });

  // No page level banner in this document, so the toggle gets a header of its own.
  const container = page.locator(
    "body > header.quarto-color-scheme-toggle-container",
  );
  await expect(container).toHaveCount(1);
  await expect(
    container.locator("button.quarto-color-scheme-toggle"),
  ).toHaveCount(1);
  await expect(page.getByRole("banner")).toHaveCount(1);
});

test("fallback color-scheme toggle uses a named region when the page already has a banner", async ({
  page,
}) => {
  await page.goto(getUrl("html/color-scheme-toggle-banner.html"), {
    waitUntil: "load",
  });

  // title-block-banner already puts a banner at the top level of the document.
  await expect(page.locator("body > header#title-block-header")).toHaveCount(1);

  const container = page.locator(
    'body > div.quarto-color-scheme-toggle-container[role="region"]',
  );
  await expect(container).toHaveCount(1);
  await expect(container).toHaveAttribute("aria-label", /\S/);
  await expect(
    container.locator("button.quarto-color-scheme-toggle"),
  ).toHaveCount(1);

  // The document must not end up with a second banner. Assert this through the
  // computed role, not through the selector the implementation uses to probe
  // for a banner, otherwise the test cannot catch a fault in that probe.
  await expect(page.getByRole("banner")).toHaveCount(1);

  // The container must not become the toggle's containing block:
  // #title-block-header is both positioned and a grid, so reparenting the
  // toggle into it would move the toggle out of the corner.
  const box = await page
    .locator("button.quarto-color-scheme-toggle")
    .boundingBox();
  const viewport = page.viewportSize();
  expect(box.y).toBeLessThan(60);
  expect(viewport.width - (box.x + box.width)).toBeLessThan(60);

  // The banner is positioned and comes later in the page than the toggle, so
  // the toggle needs its own stacking order to receive the click.
  await page.locator("button.quarto-color-scheme-toggle").click({
    timeout: 3000,
  });
  await expect(page.locator("body")).toHaveClass(/quarto-dark/);
});

test("fallback color-scheme toggle sees a banner that is not a child of body", async ({
  page,
}) => {
  await page.goto(getUrl("html/color-scheme-toggle-custom-layout.html"), {
    waitUntil: "load",
  });

  // page-layout: custom puts the title block header inside a div. A div does
  // not strip the implicit banner role, so the page already has a banner and
  // the toggle must not add a second one.
  await expect(
    page.locator("body > div > header#title-block-header"),
  ).toHaveCount(1);
  await expect(
    page.locator('body > div.quarto-color-scheme-toggle-container[role="region"]'),
  ).toHaveCount(1);
  await expect(page.getByRole("banner")).toHaveCount(1);
});

// Regression tests for #14838. The toggle is drawn at the top right of the
// page, so it is the first control a sighted user sees. Reading and focus
// order follow DOM order, so its container has to come early in body, right
// after the skip link, which stays the first stop.

test("fallback color-scheme toggle comes right after the skip link in the Tab order", async ({
  page,
  browserName,
}) => {
  await page.goto(getUrl("html/color-scheme-toggle-focus-order.html"), {
    waitUntil: "load",
  });

  // The page has links before the toggle in the visual flow: author,
  // affiliation and a body link.
  await expect(page.locator("#title-block-header a")).not.toHaveCount(0);

  await page.keyboard.press(tabKey(browserName));
  await expect(page.locator("#quarto-skip-link")).toBeFocused();
  await page.keyboard.press(tabKey(browserName));
  await expect(
    page.locator("button.quarto-color-scheme-toggle"),
  ).toBeFocused();

  // The next stops are the links, in visual order.
  await page.keyboard.press(tabKey(browserName));
  await expect(page.getByRole("link", { name: "A Person" })).toBeFocused();
});

test("fallback color-scheme toggle container follows the skip link in body", async ({
  page,
}) => {
  for (const name of ["plain", "banner", "custom-layout"]) {
    await page.goto(getUrl(`html/color-scheme-toggle-${name}.html`), {
      waitUntil: "load",
    });
    await expect(
      page.locator(
        "body > #quarto-skip-link + .quarto-color-scheme-toggle-container",
      ),
      name,
    ).toHaveCount(1);
  }
});

test("fallback color-scheme toggle follows the announcement bar in the Tab order", async ({
  page,
  browserName,
}) => {
  // A website without navbar or sidebar on this page: the toggle floats, and
  // the fixed header holds the announcement bar, which is drawn above it.
  await page.goto(
    getUrl("website/color-scheme-toggle-announcement/_site/no-sidebar.html"),
    { waitUntil: "load" },
  );
  await expect(page.locator("#quarto-announcement")).toBeVisible();

  await page.keyboard.press(tabKey(browserName));
  await expect(page.locator("#quarto-skip-link")).toBeFocused();
  await page.keyboard.press(tabKey(browserName));
  await expect(
    page.locator("#quarto-announcement button.quarto-announcement-action"),
  ).toBeFocused();
  await page.keyboard.press(tabKey(browserName));
  await expect(
    page.locator("button.quarto-color-scheme-toggle"),
  ).toBeFocused();
});

test("fallback color-scheme toggle follows the notebook preview header in the Tab order", async ({
  page,
  browserName,
}) => {
  // The notebook preview page has its own fixed header, which is not the
  // site header, and no navbar or sidebar to hold the toggle.
  await page.goto(
    getUrl("html/notebook-preview-color-scheme-toggle/notebook-preview.html"),
    { waitUntil: "load" },
  );
  await expect(
    page.locator(
      "body > #quarto-embed-header + .quarto-color-scheme-toggle-container",
    ),
  ).toHaveCount(1);

  await page.keyboard.press(tabKey(browserName));
  await expect(page.locator("#quarto-skip-link")).toBeFocused();
  await page.keyboard.press(tabKey(browserName));
  await expect(page.locator("#quarto-embed-header a").first()).toBeFocused();
  // Past the links of the preview header, the toggle comes next.
  const links = await page.locator("#quarto-embed-header a").count();
  for (let i = 1; i < links; i++) {
    await page.keyboard.press(tabKey(browserName));
  }
  await page.keyboard.press(tabKey(browserName));
  await expect(
    page.locator("button.quarto-color-scheme-toggle"),
  ).toBeFocused();
});
