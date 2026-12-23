import { expect, Page, test } from "@playwright/test";
import { getUrl, tabKey, tabUntilFocused } from "../src/utils";

const NARROW = { width: 375, height: 740 };
const WIDE = { width: 1200, height: 900 };

test.describe("Body TOC below md", () => {
  for (const location of ["body", "left-body", "right-body"]) {
    test(`${location}: body TOC shows at narrow width`, async ({ page }) => {
      await page.setViewportSize(NARROW);
      await page.goto(getUrl(`html/mobile-toc/${location}.html`));
      const mainToc = page.locator("main nav[role=doc-toc]");
      await expect(mainToc).toBeVisible();
      expect(await mainToc.getByRole("link").count()).toBeGreaterThanOrEqual(2);
      await expect(page.locator(".sidebar nav[role=doc-toc]")).toBeHidden();
    });

    test(`${location}: body TOC shows at wide width`, async ({ page }) => {
      await page.setViewportSize(WIDE);
      await page.goto(getUrl(`html/mobile-toc/${location}.html`));
      await expect(page.locator("main nav[role=doc-toc]")).toBeVisible();
    });
  }
});

const pillOf = (page: Page) => page.locator(".quarto-toc-pill");
const sheetOf = (page: Page) => page.locator("dialog#quarto-toc-sheet");

async function openPage(page: Page, name: string, size = NARROW) {
  await page.setViewportSize(size);
  await page.goto(getUrl(`html/mobile-toc/${name}.html`));
}

async function openSheet(page: Page) {
  await pillOf(page).click();
  await expect(page.locator("dialog#quarto-toc-sheet[open]")).toBeVisible();
}

// Check the colours of the current link too, not only of the plain links.
async function scrollToActiveSection(page: Page) {
  await page.locator("#sec-2").scrollIntoViewIfNeeded();
  await expect(page.locator("nav.toc-active a.active").first()).toBeAttached();
}

async function waitForAxe(page: Page) {
  await page.locator("[data-quarto-axe-complete]").waitFor({ timeout: 15000 });
}

async function axeViolations(page: Page): Promise<string[]> {
  await waitForAxe(page);
  // Colours are only final once the sheet slide-in and theme transitions end.
  await page.evaluate(() =>
    Promise.all(document.getAnimations().map((animation) => animation.finished))
  );
  const result = await page.evaluate(() => (window as any).axe.run(document));
  return result.violations.map((v: { id: string }) => v.id);
}

async function expectClosedWithFocusOnPill(page: Page) {
  await expect(page.locator("dialog#quarto-toc-sheet[open]")).toHaveCount(0);
  await expect(pillOf(page)).toHaveAttribute("aria-expanded", "false");
  await expect(pillOf(page)).toBeFocused();
}

// The list is back in the side TOC, and the sheet is empty.
async function expectListInToc(page: Page) {
  await expect(page.locator("nav#TOC > ul")).toHaveCount(1);
  await expect(page.locator("dialog#quarto-toc-sheet ul")).toHaveCount(0);
}

test.describe("Mobile TOC pill", () => {
  for (const name of ["right", "left"]) {
    test(`${name}: pill shows at narrow width and not at wide width`, async ({ page }) => {
      await openPage(page, name);
      await expect(pillOf(page)).toBeVisible();
      await expect(pillOf(page)).toHaveText("Table of contents");
      await page.setViewportSize(WIDE);
      await expect(pillOf(page)).toHaveCount(0);
    });
  }

  for (const name of ["body", "left-body", "right-body", "single-link", "no-toc"]) {
    test(`${name}: no pill at narrow width`, async ({ page }) => {
      await openPage(page, name);
      await expect(page.locator("main")).toBeVisible();
      await expect(pillOf(page)).toHaveCount(0);
    });
  }

  test("opening moves focus into the sheet and sets aria-expanded", async ({ page }) => {
    await openPage(page, "right");
    await expect(pillOf(page)).toHaveAttribute("aria-expanded", "false");
    await openSheet(page);
    await expect(pillOf(page)).toHaveAttribute("aria-expanded", "true");
    await expect(sheetOf(page).locator("a:focus")).toHaveCount(1);
  });

  test("opening focuses the current link", async ({ page }) => {
    await openPage(page, "right");
    await page.evaluate(() => window.scrollTo(0, document.getElementById("sec-2-1")!.offsetTop));
    await expect(page.locator("nav#TOC a.active[href$='#sec-2-1']")).toHaveCount(1);
    await openSheet(page);
    await expect(sheetOf(page).locator("a[aria-current=location]")).toBeFocused();
  });

  test("the close button closes and returns focus to the pill", async ({ page }) => {
    await openPage(page, "right");
    await openSheet(page);
    await sheetOf(page).getByRole("button", { name: "Close table of contents" }).click();
    await expectClosedWithFocusOnPill(page);
  });

  test("Escape closes and returns focus to the pill", async ({ page }) => {
    await openPage(page, "right");
    await openSheet(page);
    await page.keyboard.press("Escape");
    await expectClosedWithFocusOnPill(page);
  });

  test("a click on the backdrop closes and returns focus to the pill", async ({ page }) => {
    await openPage(page, "right");
    await openSheet(page);
    await page.mouse.click(10, 10);
    await expectClosedWithFocusOnPill(page);
  });

  test("Tab stays inside the open sheet", async ({ page, browserName }) => {
    await openPage(page, "right");
    await openSheet(page);
    for (let i = 0; i < 20; i++) {
      await page.keyboard.press(tabKey(browserName));
      // A modal dialog may pass focus to the browser, which leaves the body active.
      const contained = await page.evaluate(
        () =>
          !!document.activeElement?.closest("dialog#quarto-toc-sheet") ||
          document.activeElement === document.body,
      );
      expect(contained).toBe(true);
    }
  });

  test("a link near the end of the page focuses its heading above the pill", async ({ page }) => {
    await openPage(page, "right");
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(page.locator("nav#TOC a.active[href$='#sec-3-2']")).toHaveCount(1);
    await openSheet(page);
    await sheetOf(page).locator("a[href$='#sec-3-2']").click();
    await expect(page.locator("dialog#quarto-toc-sheet[open]")).toHaveCount(0);
    await expect(page.locator("#sec-3-2 > h3")).toBeFocused();
    await expect(page.locator("html")).not.toHaveClass(/quarto-toc-sheet-open/);
    await expect.poll(async () => {
      const heading = await page.locator("#sec-3-2 > h3").boundingBox();
      const pill = await pillOf(page).boundingBox();
      return heading!.y + heading!.height <= pill!.y || heading!.y >= pill!.y + pill!.height;
    }).toBe(true);
  });

  test("a cancelled sheet link does not move focus on a later hash change", async ({ page }) => {
    await openPage(page, "right");
    await openSheet(page);
    await page.evaluate(() =>
      document.addEventListener("click", (event) => event.preventDefault(), { once: true })
    );
    await sheetOf(page).locator("a[href$='#sec-3-2']").click();
    await expect(page).not.toHaveURL(/#sec-3-2$/);
    await expect(page.locator("dialog#quarto-toc-sheet[open]")).toHaveCount(0);
    await page.evaluate(() => {
      window.location.hash = "#sec-1";
    });
    await page.evaluate(() => new Promise((done) => setTimeout(done, 100)));
    await expect(page.locator("#sec-3-2 > h3")).not.toBeFocused();
  });

  test("the current section is marked in the sheet", async ({ page }) => {
    await openPage(page, "right");
    await page.evaluate(() => window.scrollTo(0, document.getElementById("sec-2-1")!.offsetTop));
    await expect(page.locator("nav#TOC a.active[href$='#sec-2-1']")).toHaveCount(1);
    await openSheet(page);
    const current = sheetOf(page).locator("a[aria-current=location]");
    await expect(current).toHaveCount(1);
    await expect(current).toHaveAttribute("href", /#sec-2-1$/);
  });

  test("resizing back and forth leaves one pill, one sheet, and no leftovers", async ({ page }) => {
    await openPage(page, "right");
    await openSheet(page);
    const html = page.locator("html");
    for (let i = 0; i < 2; i++) {
      await page.setViewportSize(WIDE);
      await expect(pillOf(page)).toHaveCount(0);
      await expect(page.locator("dialog#quarto-toc-sheet")).toHaveCount(0);
      await expect(html).not.toHaveClass(/quarto-toc-sheet-open/);
      expect(
        await page.evaluate(() => getComputedStyle(document.documentElement).scrollPaddingBottom),
      ).toMatch(/^(auto|0px)$/);
      await page.setViewportSize(NARROW);
      await expect(pillOf(page)).toHaveCount(1);
      await expect(page.locator("dialog#quarto-toc-sheet")).toHaveCount(1);
    }
  });

  // Turning a phone or tablet, or zooming out, can cross the breakpoint while
  // the pill or the sheet has focus. Focus then moves to the side TOC.
  for (const name of ["right", "left"]) {
    test(`${name}: widening with the sheet open moves focus to the side TOC`, async ({ page }) => {
      await openPage(page, name);
      await openSheet(page);
      await page.setViewportSize(WIDE);
      await expect(page.locator("nav#TOC a:focus")).toBeVisible();
    });

    test(`${name}: widening with the pill focused moves focus to the side TOC`, async ({ page }) => {
      await openPage(page, name);
      await pillOf(page).focus();
      await page.setViewportSize(WIDE);
      await expect(page.locator("nav#TOC a:focus")).toBeVisible();
    });
  }

  test("widening leaves focus elsewhere in place", async ({ page }) => {
    await openPage(page, "right");
    await expect(pillOf(page)).toBeVisible();
    const probe = page.locator("#focus-probe");
    await page.evaluate(() => {
      const link = document.createElement("a");
      link.id = "focus-probe";
      link.href = "#sec-1";
      link.textContent = "Probe";
      document.querySelector("main")!.prepend(link);
    });
    await probe.focus();
    await page.setViewportSize(WIDE);
    await expect(pillOf(page)).toHaveCount(0);
    await expect(probe).toBeFocused();
  });

  test("keyboard only: Tab reaches the pill before the content, Enter opens, Escape closes", async ({
    page,
    browserName,
  }) => {
    await openPage(page, "right");
    const pill = pillOf(page);
    let reached = false;
    for (let i = 0; i < 25 && !reached; i++) {
      await page.keyboard.press(tabKey(browserName));
      expect(await page.evaluate(() => !!document.activeElement?.closest("main"))).toBe(false);
      reached = await pill.evaluate((el) => el === document.activeElement);
    }
    expect(reached).toBe(true);
    await page.keyboard.press("Enter");
    await expect(page.locator("dialog#quarto-toc-sheet[open]")).toBeVisible();
    await page.keyboard.press("Escape");
    await expectClosedWithFocusOnPill(page);
    expect(await tabUntilFocused(page, browserName, pill, 1)).toBe(false);
  });

  test("the pill shows a focus ring when reached with Tab", async ({ page, browserName }) => {
    await openPage(page, "right");
    expect(await tabUntilFocused(page, browserName, pillOf(page))).toBe(true);
    expect(
      await pillOf(page).evaluate((el) => getComputedStyle(el).outlineStyle),
    ).not.toBe("none");
  });

  test("the pill and the open sheet expose the expected roles", async ({ page }) => {
    await openPage(page, "right");
    await expect(page.getByRole("button", { name: "Table of contents", exact: true })).toHaveCount(1);
    await openSheet(page);
    const dialog = page.getByRole("dialog", { name: "Table of contents" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Close table of contents" })).toBeVisible();
    const nav = dialog.getByRole("navigation", { name: "Table of contents" });
    await expect(nav).toBeVisible();
    await expect(nav.getByRole("list").first()).toBeVisible();
    for (const name of ["Section 1", "Section 2", "Section 3"]) {
      await expect(nav.getByRole("link", { name, exact: true })).toBeVisible();
    }
  });

  test("a link to an id with a stray percent sign focuses its heading", async ({ page }) => {
    await openPage(page, "percent-id");
    await openSheet(page);
    await sheetOf(page).getByRole("link", { name: "Half off" }).click();
    await expect(sheetOf(page)).not.toHaveAttribute("open");
    await expect(page.getByRole("heading", { name: "Half off" })).toBeFocused();
  });

  test("the sheet lists the subsections of every section", async ({ page }) => {
    await openPage(page, "right");
    await openSheet(page);
    const nav = sheetOf(page).getByRole("navigation");
    for (const name of ["Subsection 1.1", "Subsection 2.1", "Subsection 3.2"]) {
      await expect(nav.getByRole("link", { name, exact: true })).toBeVisible();
    }
  });

  test("an entry hidden in the TOC after load is hidden in the sheet too", async ({ page }) => {
    await openPage(page, "right");
    const entry = sheetOf(page)
      .getByRole("navigation")
      .getByRole("link", { name: "Subsection 2.1", exact: true });
    for (const tag of ["li", "a"]) {
      const setHidden = (hidden: boolean) =>
        page.evaluate(
          ([name, value]) => {
            const link = document.querySelector("nav#TOC a[href$='#sec-2-1']")!;
            const el = (name === "a" ? link : link.closest("li")) as HTMLElement;
            el.hidden = value === "true";
          },
          [tag, String(hidden)],
        );
      await setHidden(true);
      await openSheet(page);
      await expect(entry).toBeHidden();
      await page.keyboard.press("Escape");
      await expectListInToc(page);
      await setHidden(false);
      await openSheet(page);
      await expect(entry).toBeVisible();
      await page.keyboard.press("Escape");
      await expectListInToc(page);
    }
  });

  test("the sheet shows the same list as the side TOC, with unique ids", async ({ page }) => {
    await openPage(page, "right");
    await page.evaluate(() => {
      (window as any).tocList = document.querySelector("nav#TOC > ul");
    });
    await openSheet(page);
    expect(
      await page.evaluate(() => {
        const ids = [...document.querySelectorAll("[id]")].map((el) => el.id);
        return {
          same: document.querySelector("#quarto-toc-sheet ul") === (window as any).tocList,
          duplicates: ids.filter((id, i) => ids.indexOf(id) !== i),
        };
      }),
    ).toEqual({ same: true, duplicates: [] });
    await page.keyboard.press("Escape");
    await expectListInToc(page);
  });

  test("the list goes back to its place before the other content of the TOC", async ({ page }) => {
    await openPage(page, "right");
    await page.evaluate(() => {
      const extra = document.createElement("div");
      extra.className = "toc-extra";
      document.querySelector("nav#TOC")!.append(extra);
    });
    await openSheet(page);
    await page.keyboard.press("Escape");
    await expectListInToc(page);
    await expect(page.locator("nav#TOC > ul + .toc-extra")).toHaveCount(1);
  });

  test("widening into the collapsed menu keeps the list in the menu", async ({ page }) => {
    await openPage(page, "overlap");
    await openSheet(page);
    await page.setViewportSize(WIDE);
    await expect(page.locator("dialog#quarto-toc-sheet")).toHaveCount(0);
    await expect(page.locator("#quarto-toc-toggle nav#TOC > ul")).toHaveCount(1);
  });

  test("printing closes the sheet and leaves no room for the pill", async ({ page }) => {
    await openPage(page, "right");
    await openSheet(page);
    await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
    await expect(page.locator("dialog#quarto-toc-sheet[open]")).toHaveCount(0);
    await expectListInToc(page);
    await page.emulateMedia({ media: "print" });
    expect(
      await page.evaluate(() => parseFloat(getComputedStyle(document.body).paddingBottom)),
    ).toBeLessThan(44);
  });

  test("axe finds no violation with the sheet closed and open", async ({ page }) => {
    await openPage(page, "right");
    expect(await axeViolations(page)).toEqual([]);
    await scrollToActiveSection(page);
    await openSheet(page);
    expect(await axeViolations(page)).toEqual([]);
  });

  test("axe finds no violation with the sheet open in dark mode", async ({ page }) => {
    await openPage(page, "dark");
    await page.evaluate(() => (window as any).quartoToggleColorScheme());
    await expect(page.locator("body")).toHaveClass(/quarto-dark/);
    await scrollToActiveSection(page);
    await openSheet(page);
    expect(await axeViolations(page)).toEqual([]);
  });

  test("a localised TOC title names the pill and the dialog", async ({ page }) => {
    await openPage(page, "french");
    await expect(pillOf(page)).toHaveText("Sur cette page");
    await expect(pillOf(page)).toHaveAccessibleName("Sur cette page");
    await openSheet(page);
    await expect(sheetOf(page)).toHaveAccessibleName("Sur cette page");
  });

  test("an empty close label keeps the sheet marker and the default label", async ({
    page,
  }) => {
    await openPage(page, "empty-label");
    await expect(page.locator("nav#TOC")).toHaveAttribute(
      "data-toc-sheet",
      "true"
    );
    await openSheet(page);
    await expect(
      sheetOf(page).getByRole("button", { name: "Close table of contents" })
    ).toBeVisible();
  });

  test("with margin content over the TOC, the sheet follows the scroll-spied TOC", async ({
    page,
  }) => {
    await openPage(page, "overlap", WIDE);
    await expect(page.locator("#quarto-toc-toggle")).toBeAttached();
    await page.setViewportSize(NARROW);
    await expect(pillOf(page)).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await openSheet(page);
    const current = sheetOf(page).locator("a[aria-current=location]");
    await expect(current).toHaveCount(1);
    await expect(current).toHaveAttribute("href", /#sec-3-2$/);
  });

  test("the last link of a website page is not covered by the pill", async ({ page }) => {
    await page.setViewportSize(NARROW);
    await page.goto(getUrl("website/mobile-toc/_site/index.html"));
    await expect(pillOf(page)).toBeVisible();
    // The page navigation link sits at the bottom right of the page, where
    // the page cannot scroll any further.
    const last = page.locator(".nav-page-next a");
    await last.focus();
    await expect(last).toBeFocused();
    await expect.poll(async () => {
      const a = await last.boundingBox();
      const b = await pillOf(page).boundingBox();
      return a!.y + a!.height <= b!.y || b!.y + b!.height <= a!.y ||
        a!.x + a!.width <= b!.x || b!.x + b!.width <= a!.x;
    }).toBe(true);
  });

  test("the bottom padding follows the pill when it moves up", async ({ page }) => {
    await page.setViewportSize(NARROW);
    await page.goto(getUrl("website/mobile-toc/_site/index.html"));
    await expect(pillOf(page)).toBeVisible();
    // quarto.js sets this offset when content is wider than the screen; the
    // safe area inset moves the pill up the same way on a phone.
    const room = await page.evaluate(() => {
      document.documentElement.style.setProperty("--quarto-toc-offset-y", "30px");
      const pill = document.querySelector(".quarto-toc-pill")!.getBoundingClientRect();
      const needed = window.innerHeight - pill.top;
      const body = parseFloat(getComputedStyle(document.body).paddingBottom);
      const scroll = parseFloat(getComputedStyle(document.documentElement).scrollPaddingBottom);
      return { needed, body, scroll };
    });
    // WebKit rounds the computed padding to whole pixels.
    expect(room.body).toBeGreaterThanOrEqual(room.needed - 1);
    expect(room.scroll).toBeGreaterThanOrEqual(room.needed - 1);
  });

  test("back-to-top sits above the pill on a website", async ({ page }) => {
    await page.setViewportSize(NARROW);
    await page.goto(getUrl("website/mobile-toc/_site/index.html"));
    await expect(pillOf(page)).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 1500));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(1500);
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    await page.evaluate(() => window.scrollTo(0, 1000));
    const backToTop = page.locator("#quarto-back-to-top");
    await expect(backToTop).toBeVisible();
    await expect.poll(async () => {
      const a = await backToTop.boundingBox();
      const b = await pillOf(page).boundingBox();
      return a!.y + a!.height <= b!.y || b!.y + b!.height <= a!.y ||
        a!.x + a!.width <= b!.x || b!.x + b!.width <= a!.x;
    }).toBe(true);
  });

  // A larger body text, as some themes set, makes back-to-top taller than the
  // 2.5rem fallback, so only its measured height keeps it clear of the link.
  for (const { width, bodyText } of [
    { width: 320, bodyText: "" },
    { width: 360, bodyText: "" },
    { width: 375, bodyText: "" },
    { width: 320, bodyText: "1.5rem" },
  ]) {
    test(`back-to-top does not cover the next page link at the end of the page, ${width} px${bodyText ? ` with ${bodyText} body text` : ""}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 640 });
      await page.goto(getUrl("website/mobile-toc/_site/index.html"));
      await expect(pillOf(page)).toBeVisible();
      await page.evaluate((size) => {
        document.body.style.fontSize = size;
      }, bodyText);
      // quarto-nav.js shows back-to-top at the end of the page. quarto.js
      // measures it then, and the page grows, so scroll to the new end.
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      const backToTop = page.locator("#quarto-back-to-top");
      await expect(backToTop).toBeVisible();
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      const next = page.locator(".nav-page-next a");
      await expect.poll(async () => {
        const a = await backToTop.boundingBox();
        const b = await next.boundingBox();
        return a!.y + a!.height <= b!.y || b!.y + b!.height <= a!.y ||
          a!.x + a!.width <= b!.x || b!.x + b!.width <= a!.x;
      }).toBe(true);
    });
  }

  test("forced colours keep the pill and the current link visible", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "forced colours emulation is Chromium only");
    await page.emulateMedia({ forcedColors: "active" });
    await openPage(page, "right");
    const pillBorder = await pillOf(page).evaluate(
      (el) => parseFloat(getComputedStyle(el).borderTopWidth),
    );
    expect(pillBorder).toBeGreaterThan(0);
    await openSheet(page);
    const active = sheetOf(page).locator("a.active");
    const widths = await active.evaluate((el) => {
      const style = getComputedStyle(el);
      return [parseFloat(style.outlineWidth), parseFloat(style.borderInlineStartWidth)];
    });
    expect(Math.max(...widths)).toBeGreaterThan(0);
  });
});
