import { test, expect } from "@playwright/test";

import type { Page } from "@playwright/test";

/** How long the shared API takes to answer. */
const LOAD_MS = 300;

function results(page: Page) {
  return page.getByRole("region", { name: "Results" });
}

function productNames(page: Page) {
  return results(page).locator(".card strong");
}

/** Lets time pass only when the test says so, from a loaded first page. */
async function pauseClock(page: Page, url: string): Promise<void> {
  await page.clock.install({ time: new Date("2026-01-01T00:00:00") });
  await page.goto(url);
  await page.clock.pauseAt(new Date("2026-01-01T00:01:00"));
}

test.describe("Search-driven list", () => {
  test("home page loads", async ({ page }) => {
    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: "Search-Driven List" }),
    ).toBeVisible();
  });

  test("the sidebar link opens the first page in its default order", async ({
    page,
  }) => {
    await page.goto("/");
    await page.click(".sidebar a:has-text('Products')");
    await expect(page).toHaveURL(/\/products\?page=1&sort=name$/);
    await expect(productNames(page)).toHaveText(["Keyboard", "Laptop"]);
  });

  test("a deep link loads the text, the page and the order it names", async ({
    page,
  }) => {
    await page.goto("/products?q=o&page=2&sort=price");
    await expect(productNames(page)).toHaveText(["Laptop"]);
    await expect(page.locator("#search-input")).toHaveValue("o");
    await expect(page.locator("#sort-select")).toHaveValue("price");
  });

  test("a query the schema rejects loads the defaults", async ({ page }) => {
    await page.goto("/products?page=-1&sort=bogus");
    await expect(productNames(page)).toHaveText(["Keyboard", "Laptop"]);
    await expect(page.locator("#sort-select")).toHaveValue("name");
  });

  test("typing loads the products that match once the user pauses", async ({
    page,
  }) => {
    await page.goto("/products");
    await page.fill("#search-input", "key");
    await expect(page).toHaveURL(/q=key/);
    await expect(productNames(page)).toHaveText(["Keyboard"]);
  });

  test("the first query pushes an entry and an edit replaces it", async ({
    page,
  }) => {
    await page.goto("/");
    await page.click(".sidebar a:has-text('Products')");
    await expect(page).toHaveURL(/\/products\?page=1&sort=name$/);
    await page.fill("#search-input", "lap");
    await expect(page).toHaveURL(/q=lap/);
    await page.fill("#search-input", "laptop");
    await expect(page).toHaveURL(/q=laptop/);
    await expect(productNames(page)).toHaveText(["Laptop"]);
    await page.goBack();
    await expect(page).toHaveURL(/\/products\?page=1&sort=name$/);
    await expect(page.locator("#search-input")).toHaveValue("");
    await expect(productNames(page)).toHaveText(["Keyboard", "Laptop"]);
  });

  test("the previous rows stay on the screen until the next page arrives", async ({
    page,
  }) => {
    await pauseClock(page, "/products");
    await expect(productNames(page)).toHaveText(["Keyboard", "Laptop"]);

    await page.getByRole("link", { name: "Next →" }).click();
    await expect(page).toHaveURL(/page=2/);
    await expect(results(page)).toHaveAttribute("aria-busy", "true");
    await expect(productNames(page)).toHaveText(["Keyboard", "Laptop"]);

    await page.clock.runFor(LOAD_MS);
    await expect(results(page)).toHaveAttribute("aria-busy", "false");
    await expect(productNames(page)).toHaveText(["Monitor"]);
  });

  test("a navigation that commits aborts the request in flight", async ({
    page,
  }) => {
    await pauseClock(page, "/products");
    await expect(productNames(page)).toHaveText(["Keyboard", "Laptop"]);

    await page.getByRole("link", { name: "Next →" }).click();
    await expect(page).toHaveURL(/page=2/);
    await page.getByRole("link", { name: "← Previous" }).click();
    await expect(page).toHaveURL(/page=1/);

    const requests = page.getByRole("list", { name: "Requests" });

    await expect(requests.locator("li[data-status='aborted']")).toContainText(
      "page=2",
    );
    // Page 1 is in the store: shown at once, not requested again.
    await expect(results(page)).toHaveAttribute("aria-busy", "false");
    await expect(productNames(page)).toHaveText(["Keyboard", "Laptop"]);
    await expect(requests.locator("li")).toHaveCount(2);
  });
});
