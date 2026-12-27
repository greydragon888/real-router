import { expect, test } from "@playwright/test";

// The card and the cover are not paired: the page moves as a whole, and the
// cover ends at its full size.
test.describe("Product card to its page", () => {
  test("clicking a product card opens its page, the cover at full size", async ({
    page,
  }) => {
    await page.goto("/products");
    await expect(page.getByRole("heading", { name: "Products" })).toBeVisible();

    await page.getByRole("link", { name: /Crimson Flask/ }).click();
    await page.waitForURL(/\/products\/1/);

    const cover = page.locator(".product-cover");

    await expect(cover).toBeVisible();
    // Wait for the entry animation to finish.
    await page.waitForTimeout(1100);

    const size = await cover.evaluate((element) => {
      const { width, height } = element.getBoundingClientRect();

      return { width, height };
    });

    expect(size.width).toBeGreaterThan(100);
    expect(size.height).toBeGreaterThan(100);
  });
});
