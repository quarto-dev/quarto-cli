// The collapsed menu quarto.js builds for the sidebar and TOC in reader mode,
// or when wide content overlaps them. These tests drive the menu in reader
// mode or with `.column-screen-inset` blocks overlapping the sidebars.
import { expect, Locator, Page, test } from "@playwright/test";
import { getUrl, tabKey, tabUntilFocused } from "../src/utils";

test.use({ viewport: { width: 1400, height: 900 } });

const readerUrl = "website/toc-menu-reader-mode/_site/index.html";
const overlapUrl = "website/toc-menu-overlap/_site/index.html";
const websiteLeftUrl = "website/toc-menu-left/_site/index.html";
const htmlLeftUrl = "html/toc-menu-left.html";
const htmlOtherLinksUrl = "html/toc-menu-other-links.html";

// Calls what the reader toggle's onclick calls. Clicking the navbar toggle
// after a scroll-down times out: headroom slides the header off screen.
const readerOn = async (page: Page): Promise<void> => {
  await page.evaluate(() => (window as any).quartoToggleReader());
};

// Scrolls in two steps a frame apart, like a scroll gesture. With a single
// jump, quarto.js checks the overlap on the scroll event before its
// IntersectionObserver has seen the block, and in WebKit the sidebar then
// often stays in place.
const scrollToId = async (page: Page, id: string): Promise<void> => {
  await page.evaluate(async (id) => {
    const top = document.getElementById(id)!.offsetTop;
    window.scrollTo(0, Math.max(0, top - 50));
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve))
    );
    window.scrollTo(0, top);
  }, id);
};

const toggle = (page: Page, id: string): Locator => page.locator(`#${id}`);

const toggleTitle = (page: Page, id: string): Locator =>
  toggle(page, id).locator(".quarto-sidebar-toggle-title");

const button = (page: Page, id: string, name: string): Locator =>
  toggle(page, id).getByRole("button", { name, exact: true });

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

// How far #first-block starts below the content of the sidebar `id`. The
// overlap check adds 10px of padding, so the sidebar collapses from 10 down.
const gapToFirstBlock = async (page: Page, id: string): Promise<number> =>
  page.evaluate((id) => {
    const el = document.getElementById(id)!;
    const last = el.lastElementChild as HTMLElement;
    const block = document.getElementById("first-block")!;
    return (
      block.getBoundingClientRect().top +
      window.scrollY -
      (el.offsetTop + last.offsetTop + last.offsetHeight)
    );
  }, id);

// Scrolls until #first-block starts 20px below the sidebar's content, just
// before the sidebar collapses. Polls, because headroom hiding or showing the
// header moves the sticky sidebar.
const scrollToGap = async (page: Page, id: string): Promise<void> => {
  await expect
    .poll(async () => {
      const distance = Math.round((await gapToFirstBlock(page, id)) - 20);
      await page.evaluate((y) => window.scrollBy(0, y), distance);
      return distance;
    })
    .toBe(0);
};

// Scrolls `steps` times by `step` px, too little for headroom to react. Each
// step runs the overlap check. Returns how often the menu `id` appeared or
// disappeared.
const countMenuChanges = async (
  page: Page,
  id: string,
  step: number,
  steps: number,
): Promise<number> =>
  page.evaluate(
    async ({ id, step, steps }) => {
      let changes = 0;
      let shown = document.getElementById(id) !== null;
      for (let i = 0; i < steps; i++) {
        window.scrollBy(0, step);
        await new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve))
        );
        const nowShown = document.getElementById(id) !== null;
        if (nowShown !== shown) {
          changes++;
        }
        shown = nowShown;
      }
      return changes;
    },
    { id, step, steps },
  );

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

    const heights = () =>
      page.evaluate(() => {
        const spacer = document.querySelector(
          "#quarto-margin-sidebar > [aria-hidden='true']",
        ) as HTMLElement;
        const panel = document.getElementById("quarto-toc-toggle-contents")!;
        const first = panel.firstElementChild as HTMLElement;
        const last = panel.lastElementChild as HTMLElement;
        return {
          spacer: spacer.offsetHeight,
          content:
            last.getBoundingClientRect().bottom -
            first.getBoundingClientRect().top,
        };
      });
    const before = await heights();

    await scrollToId(page, "sub-of-second");
    // .first() because the baseline has two TOCs.
    await expect(
      page
        .locator('a[aria-current="location"]', { hasText: "Sub of second" })
        .first(),
    ).toBeAttached();

    // walk() has now expanded the second section's list inside the collapsed
    // panel; the spacer must grow with the moved content.
    await expect
      .poll(async () => {
        const after = await heights();
        const growth = after.content - before.content;
        return (
          growth > 5 && Math.abs(after.spacer - before.spacer - growth) <= 1
        );
      })
      .toBe(true);
  });

  // #15524
  for (const { name, sidebarId, menuId } of [
    {
      name: "sidebar",
      sidebarId: "quarto-sidebar",
      menuId: "quarto-sidebarnav-toggle",
    },
    {
      name: "TOC",
      sidebarId: "quarto-margin-sidebar",
      menuId: "quarto-toc-toggle",
    },
  ]) {
    test(`the ${name} collapses once when wide content reaches it`, async ({
      page,
    }) => {
      await page.goto(getUrl(overlapUrl));
      await scrollToGap(page, sidebarId);
      await expect(toggle(page, menuId)).toHaveCount(0);

      expect(await countMenuChanges(page, menuId, 1, 40)).toBe(1);
      await expect(toggle(page, menuId)).toHaveCount(1);
    });
  }

  // #15524
  test("the sidebar comes back once after a section opens in the menu", async ({
    page,
  }) => {
    const menuId = "quarto-sidebarnav-toggle";
    await page.goto(getUrl(overlapUrl));
    await scrollToGap(page, "quarto-sidebar");
    expect(await countMenuChanges(page, menuId, 1, 40)).toBe(1);

    await toggleTitle(page, menuId).click();
    // The fixture has only one sidebar section button.
    await toggle(page, menuId).locator("[data-bs-target]").first().click();
    // Bootstrap adds `show` once the section has fully opened.
    await expect(
      toggle(page, menuId).locator(".sidebar-section.collapse.show"),
    ).toHaveCount(1);

    // Far enough up to clear the taller content as well.
    expect(await countMenuChanges(page, menuId, -1, 100)).toBe(1);
    await expect(toggle(page, menuId)).toHaveCount(0);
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

  test("TOC menu toggle works with the keyboard", async ({
    page,
    browserName,
  }) => {
    await page.goto(getUrl(readerUrl));
    await readerOn(page);
    const b = button(page, "quarto-toc-toggle", "On this page");
    await expect(b).toHaveCount(1);

    expect(await tabUntilFocused(page, browserName, b)).toBe(true);
    await expect(b).toHaveAttribute("aria-expanded", "false");
    await expect(b).toHaveAttribute(
      "aria-controls",
      "quarto-toc-toggle-contents",
    );

    await page.keyboard.press("Enter");
    await expect(b).toHaveAttribute("aria-expanded", "true");

    await page.keyboard.press(tabKey(browserName));
    await expect(
      toggle(page, "quarto-toc-toggle").getByRole("link", {
        name: "First section",
        exact: true,
      }),
    ).toBeFocused();

    await page.keyboard.press(tabKey(browserName, true));
    await expect(b).toBeFocused();
    await page.keyboard.press("Space");
    await expect(b).toHaveAttribute("aria-expanded", "false");
  });

  test("sidebar menu toggle works with the keyboard", async ({
    page,
    browserName,
  }) => {
    await page.goto(getUrl(readerUrl));
    await readerOn(page);
    const b = button(
      page,
      "quarto-sidebarnav-toggle",
      "TOC menu copy follows the section in view",
    );
    await expect(b).toHaveCount(1);

    expect(await tabUntilFocused(page, browserName, b)).toBe(true);
    await expect(b).toHaveAttribute("aria-expanded", "false");
    await expect(b).toHaveAttribute(
      "aria-controls",
      "quarto-sidebarnav-toggle-contents",
    );

    await page.keyboard.press("Enter");
    await expect(b).toHaveAttribute("aria-expanded", "true");

    await page.keyboard.press(tabKey(browserName));
    await expect
      .poll(() =>
        page.evaluate(() =>
          document
            .getElementById("quarto-sidebarnav-toggle-contents")!
            .contains(document.activeElement),
        ),
      )
      .toBe(true);

    await page.keyboard.press(tabKey(browserName, true));
    await expect(b).toBeFocused();
    await page.keyboard.press("Space");
    await expect(b).toHaveAttribute("aria-expanded", "false");
  });

  test("sidebar section toggles inside the open menu", async ({
    page,
    browserName,
  }) => {
    await page.goto(getUrl(readerUrl));
    await readerOn(page);
    await toggleTitle(page, "quarto-sidebarnav-toggle").click();

    // The fixture has only one sidebar section button.
    const sectionButton = toggle(page, "quarto-sidebarnav-toggle")
      .locator("[data-bs-target]")
      .first();
    // collapse-level: 1 starts the section closed.
    await expect(sectionButton).toHaveAttribute("aria-expanded", "false");
    const target = await sectionButton.getAttribute("data-bs-target");
    await expect(page.locator(target!)).toHaveCount(1);

    await sectionButton.focus();
    await page.keyboard.press("Enter");
    await expect(sectionButton).toHaveAttribute("aria-expanded", "true");
    const about = toggle(page, "quarto-sidebarnav-toggle").getByRole("link", {
      name: "About",
      exact: true,
    });
    await expect(about).toBeVisible();
    expect(await tabUntilFocused(page, browserName, about, 10)).toBe(true);
  });

  test("no hidden link takes focus in reader mode", async ({
    page,
    browserName,
  }) => {
    await page.goto(getUrl(readerUrl));
    await readerOn(page);
    await expect(
      button(page, "quarto-toc-toggle", "On this page"),
    ).toHaveCount(1);
    await expect(
      button(
        page,
        "quarto-sidebarnav-toggle",
        "TOC menu copy follows the section in view",
      ),
    ).toHaveCount(1);

    const target = page
      .locator("#quarto-document-content")
      .getByRole("link", { name: "the last section" });
    let reachedTarget = false;
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press(tabKey(browserName));
      const state = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement;
        return {
          inEmptied: !!el.closest("#quarto-margin-sidebar, #quarto-sidebar"),
          inCollapsed: !!el.closest("[inert]"),
          rendered: el.checkVisibility({
            opacityProperty: true,
            visibilityProperty: true,
          }),
        };
      });
      expect(state.inEmptied).toBe(false);
      expect(state.inCollapsed).toBe(false);
      expect(state.rendered).toBe(true);

      if (await target.evaluate((t) => t === document.activeElement)) {
        reachedTarget = true;
        break;
      }
    }
    expect(reachedTarget).toBe(true);
  });

  test("closing a menu keeps focus", async ({ page }) => {
    await page.goto(getUrl(readerUrl));
    await readerOn(page);
    const b = button(page, "quarto-toc-toggle", "On this page");
    await expect(b).toHaveCount(1);
    await b.click();
    const firstLink = toggle(page, "quarto-toc-toggle").getByRole("link", {
      name: "First section",
      exact: true,
    });
    await firstLink.focus();
    await page.evaluate(() => window.scrollBy(0, 300));
    await expect(b).toBeFocused();
    await expect(b).toHaveAttribute("aria-expanded", "false");
  });

  // A separate test: reader mode is saved in localStorage, so it would carry
  // over to the overlap page and keep the menu up at the top of the page.
  test("restoring a menu keeps focus", async ({ page }) => {
    await page.goto(getUrl(overlapUrl));
    await scrollToId(page, "first-block");
    const tocButton = button(page, "quarto-toc-toggle", "On this page");
    await expect(tocButton).toHaveCount(1);
    await tocButton.focus();
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(toggle(page, "quarto-toc-toggle")).toHaveCount(0);
    await expect(page.locator("#quarto-margin-sidebar a").first()).toBeFocused();

    await page.goto(getUrl(overlapUrl));
    await scrollToId(page, "first-block");
    const narrowTocButton = button(page, "quarto-toc-toggle", "On this page");
    await expect(narrowTocButton).toHaveCount(1);
    await narrowTocButton.focus();
    await page.setViewportSize({ width: 700, height: 900 });
    await expect(toggle(page, "quarto-toc-toggle")).toHaveCount(0);
    await expect(page.locator(".quarto-btn-toggle")).toBeFocused();

    await page.setViewportSize({ width: 1400, height: 900 });
    await page.goto(getUrl(overlapUrl));
    await scrollToId(page, "first-block");
    const sidebarButton = button(
      page,
      "quarto-sidebarnav-toggle",
      "TOC menu with content overlapping the sidebars",
    );
    await expect(sidebarButton).toHaveCount(1);
    await sidebarButton.click();
    const firstSidebarLink = toggle(page, "quarto-sidebarnav-toggle")
      .locator(".sidebar-item a")
      .first();
    await firstSidebarLink.focus();
    await page.setViewportSize({ width: 900, height: 900 });
    await expect(toggle(page, "quarto-sidebarnav-toggle")).toHaveCount(0);
    await expect(page.locator(".quarto-btn-toggle")).toBeFocused();

    await page.setViewportSize({ width: 1400, height: 900 });
    await page.goto(getUrl(htmlLeftUrl));
    await scrollToId(page, "first-block");
    const leftButton = button(page, "quarto-lefttoc-toggle", "Table of contents");
    await expect(leftButton).toHaveCount(1);
    await leftButton.focus();
    await page.setViewportSize({ width: 700, height: 900 });
    await expect(toggle(page, "quarto-lefttoc-toggle")).toHaveCount(0);
    await expect(page.locator("#quarto-document-content")).toBeFocused();
  });

  test("search shortcut opens the collapsed sidebar menu", async ({ page }) => {
    await page.goto(getUrl(readerUrl));
    await readerOn(page);
    const b = button(
      page,
      "quarto-sidebarnav-toggle",
      "TOC menu copy follows the section in view",
    );
    await expect(b).toHaveCount(1);
    await expect(b).toHaveAttribute("aria-expanded", "false");

    // Move focus off controls; the search shortcut ignores form elements and
    // buttons.
    await page.locator("body").click({ position: { x: 700, y: 600 } });
    await page.keyboard.press("/");
    await expect(b).toHaveAttribute("aria-expanded", "true");
    await expect(
      page.locator("#quarto-sidebarnav-toggle-contents .aa-Input"),
    ).toBeFocused();
  });

  test("search shortcut places results below the revealed search box", async ({
    page,
  }) => {
    await page.goto(getUrl(readerUrl));
    await readerOn(page);
    const b = button(
      page,
      "quarto-sidebarnav-toggle",
      "TOC menu copy follows the section in view",
    );
    const input = page.locator("#quarto-sidebarnav-toggle-contents .aa-Input");
    const results = page.locator(".aa-Panel");

    // Leave a query in the box, then close the menu, which closes the results.
    await b.click();
    await input.fill("section");
    await expect(results).toBeVisible();
    await b.click();
    await expect(b).toHaveAttribute("aria-expanded", "false");
    await expect(results).toHaveCount(0);

    await page.locator("body").click({ position: { x: 700, y: 600 } });
    await page.keyboard.press("/");
    await expect(b).toHaveAttribute("aria-expanded", "true");
    await expect(results).toBeVisible();
    const inputBox = (await input.boundingBox())!;
    const resultsBox = (await results.boundingBox())!;
    expect(resultsBox.y).toBeGreaterThanOrEqual(
      inputBox.y + inputBox.height - 1,
    );
  });

  test("the toggle's focus ring is drawn inside the menu", async ({
    page,
    browserName,
  }) => {
    await page.goto(getUrl(readerUrl));
    await readerOn(page);
    const b = button(page, "quarto-toc-toggle", "On this page");
    await expect(b).toHaveCount(1);
    expect(await tabUntilFocused(page, browserName, b)).toBe(true);

    const style = await b.evaluate((el) => {
      const s = getComputedStyle(el);
      return {
        offset: parseFloat(s.outlineOffset),
        outline: s.outlineStyle,
        width: parseFloat(s.outlineWidth),
      };
    });
    expect(style.outline).not.toBe("none");
    expect(style.width).toBeGreaterThan(0);
    expect(style.offset).toBeLessThan(0);
  });

  test("sidebar menu toggle on an untitled page has a name", async ({
    page,
  }) => {
    await page.goto(getUrl("website/toc-menu-reader-mode/_site/untitled.html"));
    await readerOn(page);
    const label = await page
      .locator("#quarto-sidebar")
      .getAttribute("aria-label");
    expect(label).toBeTruthy();
    const b = toggle(page, "quarto-sidebarnav-toggle").getByRole("button", {
      name: label!,
      exact: true,
    });
    await expect(b).toHaveCount(1);
    // The name is also the visible text, so the toggle can be seen.
    await expect(b).toHaveText(label!);
  });

  test("search results link opens the collapsed sidebar menu", async ({
    page,
  }) => {
    // Reader mode saved by an earlier visit: the menu is built on load, after
    // the search script has handled the link.
    await page.goto(getUrl(readerUrl));
    await page.evaluate(() =>
      window.localStorage.setItem("quarto-reader-mode", "true")
    );
    await page.goto(getUrl(`${readerUrl}?q=section&show-results=1`));
    const b = button(
      page,
      "quarto-sidebarnav-toggle",
      "TOC menu copy follows the section in view",
    );
    await expect(b).toHaveCount(1);
    await expect(b).toHaveAttribute("aria-expanded", "true");
    await expect(
      page.locator("#quarto-sidebarnav-toggle-contents .aa-Input"),
    ).toBeFocused();
  });

  test("margin menu without a TOC is named after its links heading", async ({
    page,
  }) => {
    await page.goto(getUrl(htmlOtherLinksUrl));
    await scrollToId(page, "first-block");
    await expect(toggle(page, "quarto-toc-toggle")).toHaveCount(1);
    const b = button(page, "quarto-toc-toggle", "Other Links");
    await expect(b).toHaveCount(1);
    await expect(b).toHaveText("Other Links");
  });
});
