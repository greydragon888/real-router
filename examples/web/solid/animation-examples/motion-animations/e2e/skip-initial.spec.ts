import { expect, test } from "@playwright/test";

test.describe("Skip initial load", () => {
  test("the page the app opens on does not play the entry", async ({
    page,
  }) => {
    await page.goto("/");
    // Heading should be visible immediately — useRouteEnter does not fire
    // for the page the app opens on.
    await expect(
      page.getByRole("heading", { name: "Motion Animations" }),
    ).toBeVisible();

    await page.waitForTimeout(100);
    const stillRunning = await page.evaluate(
      () =>
        document.getAnimations().filter((a) => a.playState === "running")
          .length,
    );
    expect(stillRunning).toBe(0);
  });
});
