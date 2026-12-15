// The collapsed menu quarto.js builds for the sidebar and TOC in reader mode,
// or when wide content overlaps them. These tests drive the menu in reader
// mode or with `.column-screen-inset` blocks overlapping the sidebars.
import { expect, Locator, Page, test } from "@playwright/test";
import { getUrl } from "../src/utils";

test.use({ viewport: { width: 1400, height: 900 } });

const readerUrl = "website/toc-menu-reader-mode/_site/index.html";
const overlapUrl = "website/toc-menu-overlap/_site/index.html";
const websiteLeftUrl = "website/toc-menu-left/_site/index.html";
const htmlLeftUrl = "html/toc-menu-left.html";

// Calls what the reader toggle's onclick calls. Clicking the navbar toggle
// after a scroll-down times out: headroom slides the header off screen.
const readerOn = async (page: Page): Promise<void> => {
  await page.evaluate(() => (window as any).quartoToggleReader());
};

const scrollToId = async (page: Page, id: string): Promise<void> => {
  await page.evaluate(
    (id) => window.scrollTo(0, document.getElementById(id)!.offsetTop),
    id,
  );
};

const toggle = (page: Page, id: string): Locator => page.locator(`#${id}`);

const toggleTitle = (page: Page, id: string): Locator =>
  toggle(page, id).locator(".quarto-sidebar-toggle-title");

const isRendered = async (loc: Locator): Promise<boolean> =>
  loc.evaluate(
    (el) =>
      el.checkVisibility({ opacityProperty: true, visibilityProperty: true }),
  );

const current = (page: Page): Locator =>
  page.locator('[aria-current="location"]');

// A DOM locator, not getByRole, so a hidden link still resolves (getByRole
// skips hidden elements and evaluate would wait until timeout).
const menuTocLink = (page: Page, id: string, target: string): Locator =>
  toggle(page, id).locator(`a[data-scroll-target="${target}"]`);

test.describe("Collapsed sidebar and TOC menus", () => {
  // #15517
  test("reader mode: the menu marks the section in view", async ({ page }) => {
    await page.goto(getUrl(readerUrl));
    await readerOn(page);
    await expect(toggle(page, "quarto-toc-toggle")).toHaveCount(1);

    await scrollToId(page, "second-section");
    // .first() because the baseline has two TOCs.
    await expect(
      page
        .locator('a[aria-current="location"]', { hasText: "Second section" })
        .first(),
    ).toBeAttached();

    await toggleTitle(page, "quarto-toc-toggle").click();
    const link = menuTocLink(page, "quarto-toc-toggle", "#second-section");
    await expect(link).toHaveAttribute("aria-current", "location");
    await expect(link).toHaveClass(/active/);

    await expect(current(page)).toHaveCount(1);
  });

  // #15517
  test("overlap: the menu marks the section in view", async ({ page }) => {
    await page.goto(getUrl(overlapUrl));
    await scrollToId(page, "first-block");
    // The menu exists before the scroll that must update it.
    await expect(toggle(page, "quarto-toc-toggle")).toHaveCount(1);

    const before = await toggle(page, "quarto-toc-toggle").elementHandle();

    await scrollToId(page, "second-section");
    // The scroll handler, which also runs the overlap check, has run.
    // .first() because the baseline has two TOCs.
    await expect(
      page
        .locator('a[aria-current="location"]', { hasText: "Second section" })
        .first(),
    ).toBeAttached();

    // The same menu survived the scroll; if this fails, the fixture lost the
    // overlap: stop and report.
    expect(await before!.evaluate((el) => el.isConnected)).toBe(true);

    await toggleTitle(page, "quarto-toc-toggle").click();
    const link = menuTocLink(page, "quarto-toc-toggle", "#second-section");
    await expect(link).toHaveAttribute("aria-current", "location");
    await expect(link).toHaveClass(/active/);

    await expect(current(page)).toHaveCount(1);
  });

  test("reader mode: the menu expands the current section's subsections", async ({
    page,
  }) => {
    await page.goto(getUrl(readerUrl));
    await readerOn(page);
    await expect(toggle(page, "quarto-toc-toggle")).toHaveCount(1);

    await scrollToId(page, "sub-of-second");
    // .first() because the baseline has two TOCs.
    await expect(
      page
        .locator('a[aria-current="location"]', { hasText: "Sub of second" })
        .first(),
    ).toBeAttached();
    await toggleTitle(page, "quarto-toc-toggle").click();

    const sub = menuTocLink(page, "quarto-toc-toggle", "#sub-of-second");
    await expect(sub).toHaveCount(1);
    await expect.poll(() => isRendered(sub)).toBe(true);
    await expect(sub).toHaveAttribute("aria-current", "location");
  });

  test("reader mode: one TOC and one 'On this page' landmark", async ({
    page,
  }) => {
    await page.goto(getUrl(readerUrl));
    await readerOn(page);
    await toggleTitle(page, "quarto-toc-toggle").click();

    await expect(page.locator('[id="TOC"]')).toHaveCount(1);
    await expect(
      page.getByRole("navigation", { name: "On this page" }),
    ).toHaveCount(1);
  });

  test("leaving reader mode with no overlap restores both sidebars", async ({
    page,
  }) => {
    await page.goto(getUrl(overlapUrl));
    await scrollToId(page, "first-block");
    await expect(toggle(page, "quarto-toc-toggle")).toHaveCount(1);
    await expect(toggle(page, "quarto-sidebarnav-toggle")).toHaveCount(1);

    await readerOn(page);
    await expect(toggle(page, "quarto-toc-toggle")).toHaveCount(1);
    await expect(toggle(page, "quarto-sidebarnav-toggle")).toHaveCount(1);

    await page.evaluate(() => window.scrollTo(0, 0));
    // Toggles reader mode off.
    await readerOn(page);

    await expect(toggle(page, "quarto-toc-toggle")).toHaveCount(0);
    await expect(toggle(page, "quarto-sidebarnav-toggle")).toHaveCount(0);
    await expect(page.locator("#quarto-margin-sidebar #TOC")).toHaveCount(1);
    await expect
      .poll(() =>
        isRendered(page.locator("#quarto-sidebar .sidebar-item a").first()),
      )
      .toBe(true);

    // Review Focus 1: the menu converts and converts back a second time.
    await scrollToId(page, "first-block");
    await expect(toggle(page, "quarto-toc-toggle")).toHaveCount(1);
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(toggle(page, "quarto-toc-toggle")).toHaveCount(0);
  });

  // Review Focus 1; not RED: the spacer is new.
  test("the spacer follows the menu content's height", async ({ page }) => {
    await page.goto(getUrl(overlapUrl));
    await scrollToId(page, "first-block");
    await expect(toggle(page, "quarto-toc-toggle")).toHaveCount(1);

    await scrollToId(page, "sub-of-second");
    // .first() because the baseline has two TOCs.
    await expect(
      page
        .locator('a[aria-current="location"]', { hasText: "Sub of second" })
        .first(),
    ).toBeAttached();

    // walk() has now expanded the second section's list inside the collapsed
    // panel; the spacer must follow the moved content's height.
    await expect
      .poll(() =>
        page.evaluate(() => {
          const spacer = document.querySelector(
            "#quarto-margin-sidebar > [aria-hidden='true']",
          ) as HTMLElement;
          const panel = document.getElementById("quarto-toc-toggle-contents")!;
          const first = panel.firstElementChild as HTMLElement;
          const last = panel.lastElementChild as HTMLElement;
          const content = Math.round(
            last.getBoundingClientRect().bottom -
              first.getBoundingClientRect().top +
              parseFloat(getComputedStyle(first).marginTop),
          );
          return Math.abs(spacer.offsetHeight - content) <= 1;
        }),
      )
      .toBe(true);
  });

  test("plain HTML left TOC: the menu marks the section in view", async ({
    page,
  }) => {
    await page.goto(getUrl(htmlLeftUrl));
    await scrollToId(page, "first-block");
    await expect(toggle(page, "quarto-lefttoc-toggle")).toHaveCount(1);

    const before = await toggle(page, "quarto-lefttoc-toggle").elementHandle();

    await scrollToId(page, "second-section");
    // The scroll handler, which also runs the overlap check, has run.
    // .first() because the baseline has two TOCs.
    await expect(
      page
        .locator('a[aria-current="location"]', { hasText: "Second section" })
        .first(),
    ).toBeAttached();

    // The same menu survived the scroll; if this fails, the fixture lost the
    // overlap: stop and report.
    expect(await before!.evaluate((el) => el.isConnected)).toBe(true);

    await toggleTitle(page, "quarto-lefttoc-toggle").click();
    const link = menuTocLink(page, "quarto-lefttoc-toggle", "#second-section");
    await expect(link).toHaveAttribute("aria-current", "location");
    await expect(link).toHaveClass(/active/);

    await expect(current(page)).toHaveCount(1);
  });

  test("website left TOC: the menu marks the section in view", async ({
    page,
  }) => {
    await page.goto(getUrl(websiteLeftUrl));
    await scrollToId(page, "first-block");
    await expect(toggle(page, "quarto-sidebarnav-toggle")).toHaveCount(1);

    const before = await toggle(
      page,
      "quarto-sidebarnav-toggle",
    ).elementHandle();

    await scrollToId(page, "second-section");
    // The scroll handler, which also runs the overlap check, has run.
    // .first() because the baseline has two TOCs.
    await expect(
      page
        .locator('a[aria-current="location"]', { hasText: "Second section" })
        .first(),
    ).toBeAttached();

    // The same menu survived the scroll; if this fails, the fixture lost the
    // overlap: stop and report.
    expect(await before!.evaluate((el) => el.isConnected)).toBe(true);

    await toggleTitle(page, "quarto-sidebarnav-toggle").click();
    const link = menuTocLink(
      page,
      "quarto-sidebarnav-toggle",
      "#second-section",
    );
    await expect(link).toHaveAttribute("aria-current", "location");
    await expect(link).toHaveClass(/active/);

    await expect(current(page)).toHaveCount(1);
  });

  test("narrow width hands the sidebar back to the hamburger", async ({
    page,
  }) => {
    // Bootstrap ignores a toggle while the sidebar is still opening or
    // closing (class `collapsing`), so each click waits for the previous
    // transition to end.
    const sidebar = page.locator("#quarto-sidebar");
    const clickHamburger = async () => {
      await expect(sidebar).not.toHaveClass(/\bcollapsing\b/);
      await page.locator(".quarto-btn-toggle").click();
    };
    const openAndCloseHamburger = async () => {
      await clickHamburger();
      await expect(sidebar).toHaveClass(/\bshow\b/);
      await expect
        .poll(() => isRendered(sidebar.locator(".sidebar-item a").first()))
        .toBe(true);
      await clickHamburger();
      await expect(sidebar).not.toHaveClass(/\bshow\b/);
      // Bootstrap drops `show` as closing starts: the next resize must
      // measure a fully closed sidebar.
      await expect(sidebar).not.toHaveClass(/\bcollapsing\b/);
    };

    await page.goto(getUrl(overlapUrl));
    await scrollToId(page, "first-block");
    await expect(toggle(page, "quarto-sidebarnav-toggle")).toHaveCount(1);

    await page.setViewportSize({ width: 900, height: 900 });
    await expect(toggle(page, "quarto-sidebarnav-toggle")).toHaveCount(0);
    await expect(
      page.locator(".quarto-sidebar-toggle .quarto-sidebar-collapse-item"),
    ).toHaveCount(0);
    // Two elements carry that class by design: #quarto-sidebar and the
    // backdrop #quarto-sidebar-glass (sidebar.ejs:1,100); no total count.
    await expect(page.locator("#quarto-sidebar")).toHaveClass(
      /quarto-sidebar-collapse-item/,
    );

    // Headroom hides the toolbar after the scroll-down; at the top it pins it
    // back, and click() retries until the button is in view.
    await page.evaluate(() => window.scrollTo(0, 0));
    await openAndCloseHamburger();

    await page.setViewportSize({ width: 1400, height: 900 });
    await scrollToId(page, "first-block");
    await expect(toggle(page, "quarto-sidebarnav-toggle")).toHaveCount(1);

    await page.setViewportSize({ width: 900, height: 900 });
    await expect(toggle(page, "quarto-sidebarnav-toggle")).toHaveCount(0);
    await expect(
      page.locator(".quarto-sidebar-toggle .quarto-sidebar-collapse-item"),
    ).toHaveCount(0);
    await expect(page.locator("#quarto-sidebar")).toHaveClass(
      /quarto-sidebar-collapse-item/,
    );

    await page.evaluate(() => window.scrollTo(0, 0));
    await openAndCloseHamburger();
  });
});
