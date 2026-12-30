import { expect, test } from "@playwright/test";

// During the exit the page that leaves is taken away, and no second copy of it
// comes in. A copy would run the setup of that page once more, and a page that
// sends the visitor on as it opens would do so again in every copy.
test.describe("One copy of the page", () => {
  test("the page that leaves does not come in again", async ({ page }) => {
    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: "Motion Animations" }),
    ).toBeVisible();

    // Every page heading that comes in from here on.
    const headings = await page.evaluateHandle(() => {
      const known = new Set<Element>(document.querySelectorAll("h1"));
      const added: string[] = [];

      new MutationObserver(() => {
        for (const heading of document.querySelectorAll("h1")) {
          if (!known.has(heading)) {
            known.add(heading);
            added.push(heading.textContent);
          }
        }
      }).observe(document.body, { childList: true, subtree: true });

      return added;
    });

    await page.getByRole("link", { name: "About" }).first().click();
    await page.waitForURL(/\/about/);
    await expect(
      page.getByRole("heading", { name: /Four approaches/ }),
    ).toBeVisible();

    expect(await headings.jsonValue()).toStrictEqual([
      "Four approaches, side by side",
    ]);
  });
});
