import { expect, Page, test } from "@playwright/test";
import { getUrl, tabUntilFocused } from "../src/utils";

// The dismiss control of a website announcement is a real <button>, so
// keyboard and screen reader users can reach and use it (#15235). It used to
// be a bare <i> icon that only reacted to a mouse click.
//
// The two fixtures cover both template branches (above and below the
// navbar). The below-navbar fixture also sets `announcement-dismiss-label`
// in `language:`, to check that the accessible name can be translated.
//
// `next` names the link that should get focus when the bar is dismissed:
// the first control after the bar in document order (#15439).
const testCases = [
  {
    position: "above-navbar",
    url: "website/announcement-dismiss-above/_site/index.html",
    label: "Dismiss announcement",
    // The navbar title, which comes first in the navbar.
    next: "announcement-dismiss-above",
  },
  {
    position: "below-navbar",
    url: "website/announcement-dismiss-below/_site/index.html",
    label: "Close this notice",
    // The bar ends the header, so the next control is the link in the page.
    next: "a link",
  },
];

// Tabs to the dismiss button and presses `key` on it.
const dismissWithKeyboard = async (
  page: Page,
  browserName: string,
  key = "Enter",
) => {
  const button = page.locator("#quarto-announcement .quarto-announcement-action");
  expect(await tabUntilFocused(page, browserName, button)).toBe(true);
  await page.keyboard.press(key);
  await expect(page.locator("#quarto-announcement")).toHaveCount(0);
};

for (const { position, url, label, next } of testCases) {
  test.describe(`announcement ${position}`, () => {
    test.use({ viewport: { width: 1200, height: 800 } });

    test.beforeEach(async ({ page }) => {
      await page.goto(getUrl(url), { waitUntil: "load" });
      await expect(page.locator("#quarto-announcement")).toBeVisible();
    });

    test("dismiss control is a named button", async ({ page }) => {
      const button = page.getByRole("button", { name: label, exact: true });
      await expect(button).toHaveCount(1);
      await expect(button).toHaveClass(/quarto-announcement-action/);
      await expect(button).toHaveAttribute("type", "button");
      // The icon is decorative; the button carries the name.
      await expect(button.locator("i.bi-x-lg")).toHaveAttribute(
        "aria-hidden",
        "true",
      );
    });

    for (const key of ["Enter", "Space"]) {
      test(`Tab reaches the button and ${key} dismisses`, async ({
        page,
        browserName,
      }) => {
        const button = page.locator("#quarto-announcement .quarto-announcement-action");
        expect(await tabUntilFocused(page, browserName, button)).toBe(true);
        // Keyboard focus shows Quarto's focus ring.
        await expect(button).toHaveCSS("outline-style", "solid");

        await page.keyboard.press(key);
        await expect(page.locator("#quarto-announcement")).toHaveCount(0);

        // The dismissal is remembered, as it is for a mouse click.
        await page.reload({ waitUntil: "load" });
        await expect(page.locator("#quarto-announcement")).toHaveCount(0);
      });
    }

    // The button goes with the bar. Focus used to fall back to <body>, so
    // the next Tab started again from the top of the page (#15439).
    for (const key of ["Enter", "Space"]) {
      test(`${key} on the button moves focus to the next control`, async ({
        page,
        browserName,
      }) => {
        await dismissWithKeyboard(page, browserName, key);

        await expect
          .poll(() => page.evaluate(() => document.activeElement?.tagName))
          .not.toBe("BODY");
        const nextLink = page.getByRole("link", { name: next, exact: true });
        await expect(nextLink).toBeFocused();
        // Focus came from the keyboard, so it shows Quarto's focus ring.
        await expect(nextLink).toHaveCSS("outline-style", "solid");
      });
    }

    test("dismissal leaves focus alone when the bar does not have it", async ({
      page,
    }) => {
      // Safari does not focus a button on click, so focus can be outside the
      // bar when it is dismissed. It stays where it is.
      const home = page.getByRole("link", { name: "Home", exact: true });
      await home.focus();
      await page
        .locator("#quarto-announcement .quarto-announcement-action")
        .dispatchEvent("click");
      await expect(page.locator("#quarto-announcement")).toHaveCount(0);
      await expect(home).toBeFocused();
    });

    test("focus the user moves straight after dismissing is kept", async ({
      page,
    }) => {
      // Focus moves just after the dismissal, not during it. If the user has
      // moved focus themselves by then, it stays where they put it.
      await page.evaluate(() => {
        const elsewhere = document.createElement("button");
        elsewhere.textContent = "Somewhere else";
        document.body.append(elsewhere);
        const button = document.querySelector<HTMLElement>(
          "#quarto-announcement .quarto-announcement-action"
        )!;
        button.focus();
        button.click();
        elsewhere.focus();
      });
      await expect(page.locator("#quarto-announcement")).toHaveCount(0);
      // A task queued now runs after the dismissal's own, so focus has had
      // its chance to move.
      await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 0)));
      await expect(
        page.getByRole("button", { name: "Somewhere else", exact: true })
      ).toBeFocused();
    });

    test("dismissal does not scroll the page", async ({ page }) => {
      // The bar is in the fixed header, so it can be dismissed from further
      // down the page. Moving focus must not scroll back up to the next control.
      await page.evaluate(() => {
        const spacer = document.createElement("div");
        spacer.style.height = "3000px";
        document.querySelector("main")!.append(spacer);
        window.scrollTo(0, 2000);
      });
      await expect
        .poll(() => page.evaluate(() => window.scrollY))
        .toBeGreaterThan(1500);
      const button = page.locator("#quarto-announcement .quarto-announcement-action");
      await button.focus();
      await page.keyboard.press("Enter");
      await expect(page.locator("#quarto-announcement")).toHaveCount(0);
      await expect(page.getByRole("link", { name: next, exact: true })).toBeFocused();
      expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(1500);
    });

    test("mouse click still dismisses", async ({ page }) => {
      await page.locator("#quarto-announcement .quarto-announcement-action").click();
      await expect(page.locator("#quarto-announcement")).toHaveCount(0);
    });
  });
}

// Controls after the bar that cannot take focus are skipped (#15439). With
// the navbar title hidden, the next control is the navbar toggler, which
// Bootstrap hides on wide screens, so focus goes on to the Home link.
test.describe("announcement followed by hidden controls", () => {
  test.use({ viewport: { width: 1200, height: 800 } });

  test("Enter on the button moves focus past them", async ({
    page,
    browserName,
  }) => {
    await page.goto(
      getUrl("website/announcement-dismiss-above/_site/index.html"),
      { waitUntil: "load" },
    );
    await page.addStyleTag({ content: ".navbar-brand { display: none; }" });
    await expect(page.locator(".navbar-brand")).toBeHidden();
    await expect(page.locator(".navbar-toggler")).toBeHidden();

    await dismissWithKeyboard(page, browserName);
    await expect(
      page.getByRole("link", { name: "Home", exact: true }),
    ).toBeFocused();
  });
});

// When nothing after the bar can take focus, focus moves to <main> (#15439).
test.describe("announcement with no control after it", () => {
  test.use({ viewport: { width: 1200, height: 800 } });

  test.beforeEach(async ({ page }) => {
    await page.goto(
      getUrl("website/announcement-dismiss-last/_site/index.html"),
      { waitUntil: "load" },
    );
    await expect(page.locator("#quarto-announcement")).toBeVisible();
  });

  test("Enter on the button moves focus to main", async ({
    page,
    browserName,
  }) => {
    await dismissWithKeyboard(page, browserName);
    await expect(page.getByRole("main")).toBeFocused();
  });

  test("main is made focusable when it is not", async ({
    page,
    browserName,
  }) => {
    // Quarto's skip link already gives <main> tabindex="-1". Without it,
    // <main> cannot take focus, so the handler adds it.
    const main = page.getByRole("main");
    await main.evaluate((el) => el.removeAttribute("tabindex"));
    await dismissWithKeyboard(page, browserName);
    await expect(main).toBeFocused();
    await expect(main).toHaveAttribute("tabindex", "-1");
  });
});

// A button centers its content vertically, so in a wrapped announcement the
// icon would drop to the middle of the bar; it stays aligned with the first
// line of text, as the bare icon was. The check is on the button box: the
// inner <i> box takes the body font's metrics, so its offset varies by OS font.
test.describe("wrapped announcement", () => {
  test.use({ viewport: { width: 400, height: 800 } });

  test("dismiss icon stays at the top of the bar", async ({ page }) => {
    await page.goto(
      getUrl("website/announcement-dismiss-below/_site/index.html"),
      { waitUntil: "load" },
    );
    const content = page.locator("#quarto-announcement .quarto-announcement-content");
    const button = page.locator("#quarto-announcement .quarto-announcement-action");
    const contentBox = await content.boundingBox();
    const buttonBox = await button.boundingBox();
    // The text wraps, so the bar is taller than one line.
    expect(contentBox!.height).toBeGreaterThan(1.5 * buttonBox!.height);
    // The button starts at the first line and is not stretched to the bar's height.
    expect(Math.abs(buttonBox!.y - contentBox!.y)).toBeLessThan(1);
    expect(buttonBox!.height).toBeLessThan(contentBox!.height);
  });
});
