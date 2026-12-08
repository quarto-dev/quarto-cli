import { expect, test } from "@playwright/test";
import { getUrl } from "../src/utils";

// Regression tests for #15296. When the browser blocks site storage, reading
// `window.localStorage` throws a SecurityError. The page must still work:
// the announcement shows, and colour scheme, tabset and reader mode choices
// last for the page view without any script throwing.
test.describe("browser blocks site storage (#15296)", () => {
  test.use({ viewport: { width: 1200, height: 800 } });

  let errors: string[];

  test.beforeEach(async ({ page }) => {
    errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.addInitScript(() => {
      Object.defineProperty(window, "localStorage", {
        configurable: true,
        get() {
          throw new DOMException(
            "The operation is insecure.",
            "SecurityError",
          );
        },
      });
    });
    await page.goto(getUrl("website/storage-blocked/_site/index.html"), {
      waitUntil: "load",
    });
  });

  test.afterEach(() => {
    expect(errors).toEqual([]);
  });

  test("announcement shows and can be dismissed", async ({ page }) => {
    const announcement = page.locator("#quarto-announcement");
    await expect(announcement).toBeVisible();
    await page
      .locator("#quarto-announcement .quarto-announcement-action")
      .click();
    await expect(announcement).toHaveCount(0);
  });

  test("colour scheme toggle switches for the page view", async ({ page }) => {
    const toggle = page.locator("button.quarto-color-scheme-toggle").first();
    await expect(page.locator("body")).toHaveClass(/quarto-light/);
    await toggle.click();
    await expect(page.locator("body")).toHaveClass(/quarto-dark/);
    await toggle.click();
    await expect(page.locator("body")).toHaveClass(/quarto-light/);
  });

  test("system colour scheme change applies without stored choice", async ({ page }) => {
    await expect(page.locator("body")).toHaveClass(/quarto-light/);
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(page.locator("body")).toHaveClass(/quarto-dark/);
  });

  test("grouped tabset switches tabs", async ({ page }) => {
    const r = page.getByRole("tab", { name: "R", exact: true });
    const python = page.getByRole("tab", { name: "Python", exact: true });
    await expect(r).toHaveClass(/active/);
    await python.click();
    await expect(python).toHaveClass(/active/);
    await expect(r).not.toHaveClass(/active/);
  });

  test("reader mode toggle switches for the page view", async ({ page }) => {
    const toggle = page.locator("a.quarto-reader-toggle").first();
    // Match the whole class: "quarto-reader-toggle" also contains "reader".
    const reader = /(^|\s)reader(\s|$)/;
    await expect(toggle).not.toHaveClass(reader);
    await toggle.click();
    await expect(toggle).toHaveClass(reader);
    await toggle.click();
    await expect(toggle).not.toHaveClass(reader);
  });
});
