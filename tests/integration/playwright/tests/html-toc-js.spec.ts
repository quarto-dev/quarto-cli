import { expect, Page, test } from "@playwright/test";
import { getUrl } from "../src/utils";

const testPages = {
  'posts': 'table.html',
};

test("toc navigation doesn't crash", async ({ page }) => {
  const messages: string[] = [];
  page.on('pageerror', (error) => {
    messages.push(`[${error.name}] ${error.message}`);
  });
  await page.goto('./blog/simple-blog/_site/posts/post-with-code/index.html');
  expect(messages).toStrictEqual([]); 
});

// Regression coverage for literal percent signs, percent escapes, and colons (#15297).
test.describe("TOC highlighting with special characters in heading ids", () => {
  const sections = [
    { id: "bad%zz", name: "Invalid percent escape" },
    { id: "bad%20ok", name: "Valid percent escape" },
    { id: "with:colon", name: "Colon" },
  ];

  const tocLink = (page: Page, name: string) =>
    page.locator("nav#TOC").getByRole("link", { name, exact: true });

  test("loading the page raises no error", async ({ page }) => {
    const messages: string[] = [];
    page.on("pageerror", (error) => {
      messages.push(`[${error.name}] ${error.message}`);
    });
    await page.goto(getUrl("html/toc-scroll-target-ids.html"));
    await expect(tocLink(page, "Plain")).toHaveClass(/active/);
    expect(messages).toStrictEqual([]);
  });

  for (const { id, name } of sections) {
    test(`scrolling to the "${id}" section highlights its TOC entry`, async ({
      page,
    }) => {
      await page.goto(getUrl("html/toc-scroll-target-ids.html"));
      await expect(tocLink(page, "Plain")).toHaveClass(/active/);

      // quarto.js compares the scroll position with the section's offsetTop.
      await page.evaluate((id) => {
        window.scrollTo(0, document.getElementById(id)!.offsetTop);
      }, id);

      await expect(tocLink(page, name)).toHaveClass(/active/);
      await expect(tocLink(page, "Plain")).not.toHaveClass(/active/);
    });
  }
});

// The active class tells sighted readers which entry is in view;
// aria-current must give screen readers the same information (#15438).
test.describe("TOC marks the entry for the section in view with aria-current", () => {
  const url = "html/toc-aria-current.html";
  const toc = (page: Page) => page.locator("nav#TOC");
  const tocLink = (page: Page, name: string) =>
    toc(page).getByRole("link", { name, exact: true });

  // The named entry is active and current; no other entry, nested ones
  // included, has aria-current.
  const expectCurrent = async (page: Page, name: string) => {
    await expect(tocLink(page, name)).toHaveClass(/active/);
    await expect(tocLink(page, name)).toHaveAttribute(
      "aria-current",
      "location",
    );
    await expect(toc(page).locator("a[aria-current]")).toHaveCount(1);
  };

  const scrollToSection = async (page: Page, id: string) => {
    // quarto.js compares the scroll position with the section's offsetTop.
    await page.evaluate((id) => {
      window.scrollTo(0, document.getElementById(id)!.offsetTop);
    }, id);
  };

  test("the first entry is current when the page loads", async ({ page }) => {
    await page.goto(getUrl(url));
    await expectCurrent(page, "First section");
  });

  test("aria-current follows the active entry when scrolling", async ({
    page,
  }) => {
    await page.goto(getUrl(url));
    await expectCurrent(page, "First section");

    await scrollToSection(page, "second-section");
    await expectCurrent(page, "Second section");
    await expect(tocLink(page, "First section")).not.toHaveAttribute(
      "aria-current",
    );

    await scrollToSection(page, "first-section");
    await expectCurrent(page, "First section");
    await expect(tocLink(page, "Second section")).not.toHaveAttribute(
      "aria-current",
    );
  });
});
