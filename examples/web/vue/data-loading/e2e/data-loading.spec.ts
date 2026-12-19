import { expect, test } from "@playwright/test";

import type { Page } from "@playwright/test";

test.describe("Data Loading Example", () => {
  test("1. Products list loads on navigation", async ({ page }) => {
    await page.goto("/");
    await page.click('a:has-text("Products")');
    await page.waitForURL(/\/products/);

    await expect(page.getByRole("heading", { name: "Products" })).toBeVisible();
    await expect(page.locator(".card")).toHaveCount(3, { timeout: 5000 });
    await expect(page.locator(".card").first()).toContainText("Laptop");
  });

  test("2. Click View Details navigates to product detail", async ({
    page,
  }) => {
    await page.goto("/");
    await page.click('a:has-text("Products")');
    await expect(page.locator(".card")).toHaveCount(3, { timeout: 5000 });

    await page.click('.card a:has-text("View Details")');
    await page.waitForURL(/\/products\/\d/);

    await expect(page.locator("h1")).toBeVisible();
    await expect(page.locator(".card")).toContainText("$");
  });

  test("3. Back to Products returns to list", async ({ page }) => {
    await page.goto("/");
    await page.click('a:has-text("Products")');
    await expect(page.locator(".card")).toHaveCount(3, { timeout: 5000 });

    await page.click('.card a:has-text("View Details")');
    await page.waitForURL(/\/products\/\d/);

    await page.click('a:has-text("Back to Products")');
    await page.waitForURL(/\/products/);

    await expect(page.getByRole("heading", { name: "Products" })).toBeVisible();
    await expect(page.locator(".card")).toHaveCount(3, { timeout: 5000 });
  });

  test("4. Direct URL to product detail works", async ({ page }) => {
    await page.goto("/products/3");

    await expect(page.locator("h1")).toBeVisible({ timeout: 5000 });
    await expect(page.locator(".card")).toContainText("$449");
  });

  test("5. A load left before it ends is loaded again on return", async ({
    page,
  }) => {
    await page.goto("/products/1");
    // Leave within the 300 ms mock delay: the commit aborts the load.
    await page.click('a:has-text("Home")');
    await page.waitForURL(/\/$/);
    await page.waitForTimeout(500);

    await page.click('a:has-text("Products")');
    await expect(page.locator(".card")).toHaveCount(3, { timeout: 5000 });
    await page.click('.card a:has-text("View Details")');
    await page.waitForURL(/\/products\/1/);

    await expect(page.locator(".card")).toContainText("$999", {
      timeout: 5000,
    });
    await expect(page.locator("main")).not.toContainText("Error");
  });

  test.describe("Preload", () => {
    // Marks <body> once a spinner has been rendered, however briefly.
    async function watchSpinner(page: Page): Promise<void> {
      await page.evaluate(() => {
        new MutationObserver(() => {
          if (document.querySelector(".spinner")) {
            document.body.dataset.spinnerSeen = "true";
          }
        }).observe(document.body, { childList: true, subtree: true });
      });
    }

    test("6. After a hover, the click shows the list without a spinner", async ({
      page,
    }) => {
      await page.goto("/");
      await watchSpinner(page);

      await page.hover('a:has-text("Products")');
      // The plugin's 65 ms hover delay, then the 300 ms mock API.
      await page.waitForTimeout(600);
      await page.click('a:has-text("Products")');

      await expect(page.locator(".card")).toHaveCount(3);
      await expect(page.locator("body")).not.toHaveAttribute(
        "data-spinner-seen",
        "true",
      );
    });

    test("7. Without a hover, the list shows a spinner first", async ({
      page,
    }) => {
      await page.goto("/");
      await watchSpinner(page);

      // The keyboard fires no hover, so nothing is preloaded.
      await page.focus('a:has-text("Products")');
      await page.keyboard.press("Enter");

      await expect(page.locator(".card")).toHaveCount(3, { timeout: 5000 });
      await expect(page.locator("body")).toHaveAttribute(
        "data-spinner-seen",
        "true",
      );
    });
  });
});
