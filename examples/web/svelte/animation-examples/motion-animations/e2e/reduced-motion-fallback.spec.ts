import { expect, test } from "@playwright/test";

// Svelte's transitions take no notice of prefers-reduced-motion by
// themselves. TransitionHost.svelte reads prefersReducedMotion and leaves the
// slide out, while opacity still animates (reduced-motion is "tone it down",
// not "remove all").
//
// Router still blocks until onoutroend. Verify:
// 1. The page does not slide while it leaves, nor while the next one enters
// 2. Navigation completes successfully (router unblocks)
test.describe("Reduced motion respect via prefersReducedMotion", () => {
  test("the page fades without the slide under prefers-reduced-motion", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });

    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: "Motion Animations" }),
    ).toBeVisible();

    // The transform and the opacity of the page-level <div> (it wraps the
    // page, whose own <div> holds the heading), frame by frame from here on.
    const frames = await page.evaluateHandle(() => {
      const seen = {
        transforms: new Set<string>(),
        opacities: new Set<string>(),
      };

      const sample = (): void => {
        const wrapper = document.querySelector("main > div");

        if (wrapper) {
          const { transform, opacity } = globalThis.getComputedStyle(wrapper);

          seen.transforms.add(transform);
          seen.opacities.add(opacity);
        }

        requestAnimationFrame(sample);
      };

      sample();

      return seen;
    });

    await page.getByRole("link", { name: "About" }).first().click();
    await expect(
      page.getByRole("heading", { name: /Four approaches/ }),
    ).toBeVisible({ timeout: 3000 });
    // Let the entry play to its end.
    await page.waitForTimeout(1100);

    const { transforms, opacities } = await frames.evaluate((seen) => ({
      transforms: [...seen.transforms],
      opacities: [...seen.opacities],
    }));

    expect(
      transforms.filter(
        (value) => !["none", "matrix(1, 0, 0, 1, 0, 0)"].includes(value),
      ),
    ).toStrictEqual([]);
    // The fade is there, so the frames of the transition were looked at.
    expect(opacities.length).toBeGreaterThan(5);
  });
});
