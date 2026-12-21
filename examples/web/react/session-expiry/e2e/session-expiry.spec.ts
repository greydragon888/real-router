import { test, expect } from "@playwright/test";

import type { Page } from "@playwright/test";

/** How long the shared API takes to answer. */
const LOAD_MS = 300;

function requests(page: Page) {
  return page.getByRole("list", { name: "Requests" }).locator("li");
}

function products(page: Page) {
  return page.getByRole("list", { name: "Products" });
}

/** Waits for the sign-in page with `returnTo` in its query. */
async function expectSignInFor(page: Page, returnTo: string): Promise<void> {
  await expect
    .poll(() => {
      const url = new URL(page.url());

      return url.pathname === "/login" ? url.searchParams.get("returnTo") : null;
    })
    .toBe(returnTo);
}

async function signIn(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Sign in" }).click();
}

/** Signs in from `/login` and opens page 2 of the list sorted by price. */
async function openPriceSecondPage(page: Page): Promise<void> {
  await page.goto("/login");
  await signIn(page);
  await expect(products(page)).toBeVisible();
  await page.getByRole("link", { name: "price", exact: true }).click();
  await expect(page).toHaveURL(/\/products\?sort=price&page=1$/);
  await expect(products(page).getByText("Monitor", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Next" }).click();
  await expect(page).toHaveURL(/\/products\?sort=price&page=2$/);
  await expect(products(page).getByText("Laptop", { exact: true })).toBeVisible();
}

test.describe("Session expiry", () => {
  test("home page loads", async ({ page }) => {
    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: "Session Expiry" }),
    ).toBeVisible();
  });

  test("a 401 signs out, and sign-in returns to the page with its query, in place of its entry", async ({
    page,
  }) => {
    await openPriceSecondPage(page);

    const entries = await page.evaluate(() => history.length);

    // The API ends the session; the app learns of it from the next request.
    await page
      .getByRole("button", { name: "End the session on the server" })
      .click();
    await expect(products(page).getByText("Laptop", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Refresh" }).click();

    await expectSignInFor(page, "/products?sort=price&page=2");
    await expect(page.getByRole("alert")).toHaveText(
      "Your session has expired. Sign in again.",
    );
    await expect(page.getByRole("region", { name: "Session" })).toBeHidden();
    await expect(requests(page).first()).toHaveText(
      "products?sort=price&page=2 — 401",
    );

    await signIn(page);
    await expect(page).toHaveURL(/\/products\?sort=price&page=2$/);
    await expect(products(page).getByText("Laptop", { exact: true })).toBeVisible();
    await expect(requests(page).first()).toHaveText(
      "products?sort=price&page=2 — done",
    );
    expect(await page.evaluate(() => history.length)).toBe(entries);

    // Back skips the sign-in page: it leads to the page before.
    await page.goBack();
    await expect(page).toHaveURL(/\/products\?sort=price&page=1$/);
    await expect(products(page).getByText("Monitor", { exact: true })).toBeVisible();
  });

  test("the session ends while the page's load is in flight", async ({
    page,
  }) => {
    await page.clock.install({ time: new Date("2026-01-01T00:00:00") });
    await openPriceSecondPage(page);
    await page.clock.pauseAt(new Date("2026-01-01T00:01:00"));

    await page.getByRole("link", { name: "date", exact: true }).click();
    await expect(page.getByText("Loading products…")).toBeVisible();
    await page
      .getByRole("button", { name: "End the session on the server" })
      .click();
    await page.clock.runFor(LOAD_MS);

    await expectSignInFor(page, "/products?sort=date&page=1");
    await expect(requests(page).first()).toHaveText(
      "products?sort=date&page=1 — 401",
    );
  });

  test("a reload drops the session, which the page's memory held", async ({
    page,
  }) => {
    await openPriceSecondPage(page);
    await page.reload();

    await expectSignInFor(page, "/products?sort=price&page=2");
    await expect(page.getByRole("alert")).toBeHidden();

    await signIn(page);
    await expect(products(page).getByText("Laptop", { exact: true })).toBeVisible();
  });

  test("signing out opens home, and sign-in then opens the list", async ({
    page,
  }) => {
    await openPriceSecondPage(page);
    await page.getByRole("button", { name: "Sign out" }).click();

    await expect(page).toHaveURL(/\/$/);
    await expect(
      page.getByRole("heading", { name: "Session Expiry" }),
    ).toBeVisible();

    await page.getByRole("link", { name: "Sign in" }).first().click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole("alert")).toBeHidden();
    await signIn(page);
    await expect(page).toHaveURL(/\/products$/);
    await expect(products(page).getByText("Keyboard", { exact: true })).toBeVisible();
  });
});
