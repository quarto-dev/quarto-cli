import { expect, test } from "@playwright/test";

const page = "./website/navbar-new-tab/_site/index.html";
const newWindowLabel = "(opens in a new tab)";

const cases = [
  { name: "Navbar link", href: "https://example.com/navbar" },
  { name: "Menu link", href: "https://example.com/navbar-menu" },
  { name: "Icon link", href: "https://example.com/navbar-icon" },
  { name: "Sidebar link", href: "https://example.com/sidebar" },
];

test.describe("Navigation links that open a new tab", () => {
  for (const { name, href } of cases) {
    test(`${name} is announced without an external icon`, async ({ page: browserPage }) => {
      await browserPage.goto(page);

      const link = browserPage.locator(`a[href="${href}"]`);
      await expect(link).toHaveAttribute("target", "_blank");
      await expect(link).toHaveAccessibleDescription(newWindowLabel);
      await expect(link).not.toHaveClass(/\bexternal\b/);
    });
  }

  test("Menu toggle with a target is not announced", async ({ page: browserPage }) => {
    await browserPage.goto(page);

    // Bootstrap opens the dropdown instead of following the toggle's href.
    const toggle = browserPage.locator("a.dropdown-toggle", { hasText: "Toggle menu" });
    await expect(toggle).toHaveAttribute("target", "_blank");
    await expect(toggle).not.toHaveAttribute("aria-describedby", /.*/);
  });
});
