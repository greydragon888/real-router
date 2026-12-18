import { test, expect } from "@playwright/test";

import { collectErrors } from "../../e2e/hydration";

/**
 * Dogfooding scenario for `<client-only>` + `<server-only>` from
 * `@real-router/angular`. Verifies the SSR-vs-post-hydration contract
 * end-to-end.
 */
test.describe("SSR boundaries (<client-only> + <server-only>)", () => {
  test("server HTML emits fallback (ClientOnly) and children (ServerOnly)", async ({
    browser,
  }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();

    await page.goto("/");

    await expect(
      page.getByTestId("ssr-boundaries-client-fallback"),
    ).toBeVisible();
    await expect(page.getByTestId("ssr-boundaries-client")).toHaveCount(0);

    await expect(page.getByTestId("ssr-boundaries-server")).toBeVisible();
    await expect(
      page.getByTestId("ssr-boundaries-server-fallback"),
    ).toHaveCount(0);

    await context.close();
  });

  test("post-hydration DOM swaps both branches", async ({ page }) => {
    const errors = collectErrors(page);

    await page.goto("/");
    await page.waitForLoadState("networkidle");

    await expect(page.getByTestId("ssr-boundaries-client")).toBeVisible();
    await expect(
      page.getByTestId("ssr-boundaries-client-fallback"),
    ).toHaveCount(0);

    await expect(
      page.getByTestId("ssr-boundaries-server-fallback"),
    ).toBeVisible();
    await expect(page.getByTestId("ssr-boundaries-server")).toHaveCount(0);

    expect(errors).toEqual([]);
  });
});
