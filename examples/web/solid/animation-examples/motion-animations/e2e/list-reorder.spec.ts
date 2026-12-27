import { expect, test } from "@playwright/test";

// A sort change stays on its route, so the hooks of `usePageTransition` pass
// over it: the list is reordered in place, without an exit or an entry.
test.describe("List reorder", () => {
  test("sort change reorders the product cards without animating the page", async ({
    page,
  }) => {
    await page.goto("/products");
    await expect(page.getByRole("heading", { name: "Products" })).toBeVisible();

    const names = page.locator(".product-card .product-name");
    const initialOrder = await names.allTextContents();

    await page.getByRole("link", { name: "Z → A" }).click();
    await page.waitForURL(/sort=desc/);

    const running = await page.evaluate(
      () =>
        document.getAnimations().filter((a) => a.playState === "running")
          .length,
    );

    expect(running).toBe(0);
    await expect(names).toHaveText([...initialOrder].reverse());
    expect(initialOrder.length).toBeGreaterThan(0);
  });
});
