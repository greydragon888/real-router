import { expect, test } from "@playwright/test";

// When prefers-reduced-motion: reduce is active, `usePageTransition` leaves
// the slide out and keeps the fade (reduced motion is "tone it down", not
// "remove all").
//
// Router still blocks on the opacity exit. Verify:
// 1. Navigation completes successfully (router unblocks)
// 2. No transform is applied to the page, at rest and during the exit
test.describe("Reduced motion", () => {
  test("the page fades without the slide under prefers-reduced-motion", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });

    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: "Motion Animations" }),
    ).toBeVisible();

    // What the animations of the page move, at rest and in the middle of an
    // exit.
    const animated = (): Promise<string[]> =>
      page.evaluate(() =>
        document
          .getAnimations()
          .flatMap((animation) =>
            (animation.effect as KeyframeEffect).getKeyframes(),
          )
          .flatMap((keyframe) => Object.keys(keyframe))
          .filter((key) => key === "opacity" || key === "transform"),
      );

    expect(await animated()).toEqual([]);

    // Navigation still completes — router unblocks via opacity-only exit.
    await page.getByRole("link", { name: "About" }).first().click();
    await page.waitForTimeout(300);

    expect(new Set(await animated())).toEqual(new Set(["opacity"]));

    await expect(
      page.getByRole("heading", { name: /Four approaches/ }),
    ).toBeVisible({ timeout: 3000 });
  });
});
