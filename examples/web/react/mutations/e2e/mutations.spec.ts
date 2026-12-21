import { test, expect } from "@playwright/test";

import type { Page } from "@playwright/test";

/** How long the shared API takes to answer. */
const LOAD_MS = 300;

function requests(page: Page) {
  return page.getByRole("list", { name: "Requests" }).locator("li");
}

function users(page: Page) {
  return page.getByRole("list", { name: "Users" });
}

function user(page: Page) {
  return page.getByRole("region", { name: "User" });
}

/** Lets time pass only when the test says so, from a loaded page. */
async function pauseClock(page: Page, url: string): Promise<void> {
  await page.clock.install({ time: new Date("2026-01-01T00:00:00") });
  await page.goto(url);
  await page.clock.pauseAt(new Date("2026-01-01T00:01:00"));
}

test.describe("Mutations", () => {
  test("home page loads", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Mutations" })).toBeVisible();
  });

  test("a refused save shows the API's errors in the form and saves nothing", async ({
    page,
  }) => {
    await page.goto("/users/2");
    await expect(user(page).getByRole("heading", { name: "Bob" })).toBeVisible();

    await page.getByLabel("Name").fill("");
    await page.getByLabel("Email").fill("alice@example.com");
    await page.getByRole("button", { name: "Save" }).click();

    await expect(page.getByText("Name is required")).toBeVisible();
    await expect(page.getByText("alice@example.com is taken")).toBeVisible();
    await expect(page.getByLabel("Name")).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByLabel("Email")).toHaveAccessibleDescription(
      "alice@example.com is taken",
    );
    await expect(requests(page).first()).toHaveText("save user:2 — refused");
    await expect(users(page).getByRole("link", { name: "Bob" })).toBeVisible();
  });

  test("a saved user refreshes the list and the user, and the URL stays", async ({
    page,
  }) => {
    await pauseClock(page, "/users/2");
    await expect(user(page).getByRole("heading", { name: "Bob" })).toBeVisible();

    const entries = await page.evaluate(() => history.length);

    await page.getByLabel("Name").fill("Bobby");
    await page.getByLabel("Email").fill("BOBBY@Example.com");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("button", { name: "Saving…" })).toBeDisabled();

    // The API answers: the form takes the user as saved, while the list
    // and the header keep the old values until their refresh arrives.
    await page.clock.runFor(LOAD_MS);
    await expect(page.getByRole("status")).toHaveText("Saved.");
    await expect(page.getByLabel("Email")).toHaveValue("bobby@example.com");
    await expect(user(page).getByRole("heading", { name: "Bob" })).toBeVisible();
    await expect(requests(page)).toHaveText([
      "user:2 — pending",
      "users — pending",
      "save user:2 — done",
      "user:2 — done",
      "users — done",
    ]);

    await page.clock.runFor(LOAD_MS);
    await expect(
      user(page).getByRole("heading", { name: "Bobby" }),
    ).toBeVisible();
    await expect(
      users(page).getByRole("link", { name: "Bobby" }),
    ).toBeVisible();
    await expect(users(page)).toContainText("bobby@example.com");
    await expect(page).toHaveURL(/\/users\/2$/);
    expect(await page.evaluate(() => history.length)).toBe(entries);
  });

  test("a save finishes after its page is left, and the user is loaded again on return", async ({
    page,
  }) => {
    await pauseClock(page, "/users/2");
    await expect(user(page).getByRole("heading", { name: "Bob" })).toBeVisible();

    await page.getByLabel("Name").fill("Bobby");
    await page.getByRole("button", { name: "Save" }).click();
    await users(page).getByRole("link", { name: "Carol" }).click();
    await expect(page).toHaveURL(/\/users\/3$/);

    await page.clock.runFor(LOAD_MS * 2);
    await expect(
      user(page).getByRole("heading", { name: "Carol" }),
    ).toBeVisible();
    await expect(
      users(page).getByRole("link", { name: "Bobby" }),
    ).toBeVisible();

    await users(page).getByRole("link", { name: "Bobby" }).click();
    await expect(page.getByText("Loading user #2…")).toBeVisible();

    await page.clock.runFor(LOAD_MS);
    await expect(
      user(page).getByRole("heading", { name: "Bobby" }),
    ).toBeVisible();
    await expect(requests(page).first()).toHaveText("user:2 — done");
  });
});
