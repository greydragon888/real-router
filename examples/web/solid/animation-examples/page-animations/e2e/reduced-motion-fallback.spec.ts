import { expect, test } from "@playwright/test";

// Reduced motion: the @media rule sets `animation: none` on the exit class,
// so getAnimations() returns [] and the exit Promise resolves at once.
// Navigation must complete well under the normal 900 ms fade duration.
test.describe("Reduced motion fallback", () => {
  test("navigation completes quickly without animationend", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });

    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: "Page Animations" }),
    ).toBeVisible();

    const t0 = Date.now();
    await page.getByRole("link", { name: "About" }).first().click();
    await page.waitForSelector("h1:has-text('Three approaches')");
    const elapsed = Date.now() - t0;

    // Without reduced-motion the exit fade runs 900 ms; here the exit has
    // nothing to wait for, and only the overhead is left.
    expect(elapsed).toBeLessThan(300);
  });
});
