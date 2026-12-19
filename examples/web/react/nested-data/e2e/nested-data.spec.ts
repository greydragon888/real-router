import { test, expect } from "@playwright/test";

import type { Page } from "@playwright/test";

/** How long the shared API takes to answer. */
const LOAD_MS = 300;

function requests(page: Page) {
  return page.getByRole("list", { name: "Requests" }).locator("li");
}

function order(page: Page) {
  return page.getByRole("region", { name: "Order" });
}

/** Lets time pass only when the test says so, from a loaded page. */
async function pauseClock(page: Page, url: string): Promise<void> {
  await page.clock.install({ time: new Date("2026-01-01T00:00:00") });
  await page.goto(url);
  await page.clock.pauseAt(new Date("2026-01-01T00:01:00"));
}

test.describe("Nested data", () => {
  test("home page loads", async ({ page }) => {
    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: "Nested Data" }),
    ).toBeVisible();
  });

  test("a deep link loads the list, the order and its payments", async ({
    page,
  }) => {
    await page.goto("/orders/2/payments");
    await expect(
      page.getByRole("list", { name: "Orders" }).locator("li"),
    ).toHaveCount(3);
    await expect(
      order(page).getByRole("heading", { name: "Order #2" }),
    ).toBeVisible();
    await expect(
      page.getByRole("table", { name: "Payments" }).locator("tr"),
    ).toHaveCount(1);
    await expect(requests(page)).toHaveText([
      "payments:2 — done",
      "order:2 — done",
      "orders — done",
    ]);
  });

  test("another tab loads the tab alone, under the order it keeps", async ({
    page,
  }) => {
    await pauseClock(page, "/orders/2");
    await expect(page.getByRole("table", { name: "Lines" })).toBeVisible();

    await page.getByRole("link", { name: "Payments" }).click();
    await expect(page).toHaveURL(/\/orders\/2\/payments$/);
    await expect(
      order(page).getByRole("heading", { name: "Order #2" }),
    ).toBeVisible();
    await expect(page.getByText("Loading payments…")).toBeVisible();

    await page.clock.runFor(LOAD_MS);
    await expect(page.getByRole("table", { name: "Payments" })).toBeVisible();
    await expect(requests(page)).toHaveText([
      "payments:2 — done",
      "order:2 — done",
      "orders — done",
    ]);

    // Back to the lines: nothing to load.
    await page.goBack();
    await expect(page.getByRole("table", { name: "Lines" })).toBeVisible();
    await expect(requests(page)).toHaveCount(3);
  });

  test("another order loads the order, and the list stays", async ({
    page,
  }) => {
    await pauseClock(page, "/orders/1");
    await expect(
      order(page).getByRole("heading", { name: "Order #1" }),
    ).toBeVisible();

    await page.getByRole("link", { name: "Order #3" }).click();
    await expect(page.getByText("Loading order #3…")).toBeVisible();
    await expect(
      page.getByRole("list", { name: "Orders" }).locator("li"),
    ).toHaveCount(3);

    await page.clock.runFor(LOAD_MS);
    await expect(
      order(page).getByRole("heading", { name: "Order #3" }),
    ).toBeVisible();
    await expect(requests(page)).toHaveText([
      "order:3 — done",
      "order:1 — done",
      "orders — done",
    ]);
  });

  test("a committed navigation aborts the load it makes stale", async ({
    page,
  }) => {
    await pauseClock(page, "/orders/1");
    await expect(
      order(page).getByRole("heading", { name: "Order #1" }),
    ).toBeVisible();

    await page.getByRole("link", { name: "Order #3" }).click();
    await expect(page.getByText("Loading order #3…")).toBeVisible();
    await page.getByRole("link", { name: "Order #2" }).click();
    await expect(page.getByText("Loading order #2…")).toBeVisible();

    await page.clock.runFor(LOAD_MS);
    await expect(
      order(page).getByRole("heading", { name: "Order #2" }),
    ).toBeVisible();
    await expect(requests(page)).toHaveText([
      "order:2 — done",
      "order:3 — aborted",
      "order:1 — done",
      "orders — done",
    ]);
  });
});
