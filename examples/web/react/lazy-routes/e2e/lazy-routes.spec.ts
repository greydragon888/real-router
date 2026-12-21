import { test, expect } from "@playwright/test";

import type { Page } from "@playwright/test";

const reportsChunk = "**/assets/reportsFeature-*.js";

function modules(page: Page) {
  return page.getByRole("region", { name: "Feature modules" });
}

function sidebar(page: Page) {
  return page.locator("aside");
}

/** The feature chunks the page has requested, by feature. */
function trackChunks(page: Page): string[] {
  const requested: string[] = [];

  page.on("request", (request) => {
    const match = /\/assets\/(\w+)Feature-/.exec(request.url());

    if (match) {
      requested.push(match[1]);
    }
  });

  return requested;
}

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test.describe("Lazy routes", () => {
  test("a deep link loads its feature's module before the router matches it", async ({
    page,
  }) => {
    const requested = trackChunks(page);

    await page.goto("/reports/q3-revenue");

    await expect(page.getByRole("heading", { name: "Q3 revenue" })).toBeVisible();
    await expect(page).toHaveURL(/\/reports\/q3-revenue$/);
    await expect(modules(page)).toContainText("Reports — loaded");
    await expect(modules(page)).toContainText("Billing — not loaded");
    expect(requested).toStrictEqual(["reports"]);
  });

  test("a plain link from Home is a fresh load, and a reload stays on the page", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByRole("link", { name: "/billing/invoices/1043" }).click();

    await expect(page.getByRole("heading", { name: "Invoice 1043" })).toBeVisible();
    await expect(page).toHaveURL(/\/billing\/invoices\/1043$/);

    await page.reload();

    await expect(page.getByRole("heading", { name: "Invoice 1043" })).toBeVisible();
    await expect(modules(page)).toContainText("Billing — loaded");
  });

  test("the menu opens a feature, whose module brings the routes its links take", async ({
    page,
  }) => {
    await page.goto("/");

    await expect(modules(page)).toContainText("Reports — not loaded");
    await expect(modules(page)).not.toContainText("reports.report");

    await sidebar(page).getByRole("link", { name: "Reports" }).click();

    await expect(page).toHaveURL(/\/reports$/);
    await expect(modules(page)).toContainText("Reports — loaded");
    await expect(modules(page)).toContainText("reports.archive (/archive)");
    await expect(modules(page)).toContainText("reports.report (/:id)");

    await page.getByRole("link", { name: "Customer churn" }).click();

    await expect(page).toHaveURL(/\/reports\/churn$/);
    await expect(
      page.getByRole("heading", { name: "Customer churn" }),
    ).toBeVisible();

    await page.getByRole("link", { name: "Archive" }).click();

    await expect(page).toHaveURL(/\/reports\/archive$/);
    await expect(page.getByRole("link", { name: "Q2 revenue" })).toBeVisible();

    await page.goBack();

    await expect(page).toHaveURL(/\/reports\/churn$/);
    await expect(
      page.getByRole("heading", { name: "Customer churn" }),
    ).toBeVisible();

    await page.goBack();
    await page.goBack();

    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();

    await page.goForward();

    await expect(page).toHaveURL(/\/reports$/);
    await expect(page.getByRole("link", { name: "Customer churn" })).toBeVisible();
  });

  test("the page on screen stays while the module loads", async ({ page }) => {
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });

    await page.route(reportsChunk, async (route) => {
      await held;
      await route.continue();
    });
    await page.goto("/");
    await sidebar(page).getByRole("link", { name: "Reports" }).click();

    await expect(page.getByText("Loading the Reports module…")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();
    await expect(page).toHaveURL(/\/$/);

    release();

    await expect(page).toHaveURL(/\/reports$/);
    await expect(page.getByRole("heading", { name: "Reports" })).toBeVisible();
    await expect(page.getByText("Loading the Reports module…")).toBeHidden();
  });

  test("an address the module does not declare is a 404 once it has loaded", async ({
    page,
  }) => {
    await page.goto("/reports/q3-revenue/print");

    await expect(
      page.getByRole("heading", { name: "404 — Page Not Found" }),
    ).toBeVisible();
    await expect(page.getByText("No page is at")).toContainText(
      "/reports/q3-revenue/print",
    );
    await expect(modules(page)).toContainText("Reports — loaded");
  });

  test("a module that fails to load: the feature's page says so, and Retry loads it", async ({
    page,
  }) => {
    await page.route(reportsChunk, (route) => route.abort());
    await page.goto("/");
    await sidebar(page).getByRole("link", { name: "Reports" }).click();

    await expect(page).toHaveURL(/\/reports$/);
    await expect(page.getByRole("alert")).toContainText(
      "Reports did not load",
    );
    await expect(modules(page)).toContainText("Reports — failed");

    await page.unrouteAll();
    await page.getByRole("button", { name: "Retry" }).click();

    await expect(page.getByRole("link", { name: "Customer churn" })).toBeVisible();
    await expect(modules(page)).toContainText("Reports — loaded");
  });

  test("a deep link whose module fails keeps its address, and Retry opens it", async ({
    page,
  }) => {
    await page.route(reportsChunk, (route) => route.abort());
    await page.goto("/reports/churn");

    await expect(page.getByRole("alert")).toContainText(
      "Reports did not load",
    );
    await expect(page).toHaveURL(/\/reports\/churn$/);

    await page.unrouteAll();
    await page.getByRole("button", { name: "Retry" }).click();

    await expect(
      page.getByRole("heading", { name: "Customer churn" }),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/reports\/churn$/);
  });
});
