import { test, expect } from "@playwright/test";

import type { Page } from "@playwright/test";

/** How long the shared API takes to answer. */
const API_MS = 300;

function requests(page: Page) {
  return page.getByRole("list", { name: "Requests" }).locator("li");
}

function routerEvents(page: Page) {
  return page.getByRole("list", { name: "Router events" }).locator("li");
}

function userNames(page: Page) {
  return page.getByRole("region", { name: "Results" }).locator(".card a");
}

/** Lets time pass only when the test says so, from a loaded first page. */
async function pauseClock(page: Page, url: string): Promise<void> {
  await page.clock.install({ time: new Date("2026-01-01T00:00:00") });
  await page.goto(url);
  await page.clock.pauseAt(new Date("2026-01-01T00:01:00"));
}

/** What the page prints as an error or a warning, and what it throws. */
function watchConsole(page: Page): string[] {
  const messages: string[] = [];

  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") {
      messages.push(`${message.type()}: ${message.text()}`);
    }
  });
  page.on("pageerror", (error) => {
    messages.push(`pageerror: ${error.message}`);
  });

  return messages;
}

test.describe("Rx streams", () => {
  test("logs the router's start", async ({ page }) => {
    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: "Rx Streams" }),
    ).toBeVisible();
    await expect(routerEvents(page)).toHaveText([
      "TRANSITION_SUCCESS /",
      "TRANSITION_LEAVE_APPROVE /",
      "TRANSITION_START /",
      "ROUTER_START",
    ]);
  });

  test("the title follows the page, and another tab of the user keeps it and its data", async ({
    page,
  }) => {
    await page.goto("/users/2");
    await expect(page).toHaveTitle("User #2 — Rx Streams");
    await expect(page.getByRole("region", { name: "User" })).toHaveText(
      "Bob — editor",
    );

    await page.getByRole("link", { name: "Contact" }).click();
    await expect(page).toHaveURL(/\/users\/2\?tab=contact$/);
    await expect(page.getByRole("region", { name: "User" })).toHaveText(
      "Email: bob@example.com",
    );
    await expect(page).toHaveTitle("User #2 — Rx Streams");
    await expect(requests(page)).toHaveText(["users/2 — done"]);
  });

  test("the bar shows while a guard waits for the API", async ({ page }) => {
    const messages = watchConsole(page);

    await pauseClock(page, "/");
    await page.click(".sidebar a:has-text('Reports')");
    await expect(
      page.getByRole("progressbar", { name: "Navigating" }),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/$/);

    await page.clock.runFor(API_MS);
    await expect(page.getByRole("heading", { name: "Reports" })).toBeVisible();
    await expect(page).toHaveURL(/\/reports$/);
    await expect(
      page.getByRole("progressbar", { name: "Navigating" }),
    ).toBeHidden();
    expect(messages).toStrictEqual([]);
  });

  test("a click elsewhere cancels the navigation the bar shows", async ({
    page,
  }) => {
    await pauseClock(page, "/");
    await page.click(".sidebar a:has-text('Reports')");
    await expect(
      page.getByRole("progressbar", { name: "Navigating" }),
    ).toBeVisible();
    await page.click(".sidebar a:has-text('Users')");

    await expect(page.getByRole("heading", { name: "Users" })).toBeVisible();
    await expect(
      page.getByRole("progressbar", { name: "Navigating" }),
    ).toBeHidden();
    await expect(routerEvents(page)).toContainText([
      "TRANSITION_SUCCESS /users",
      "TRANSITION_CANCEL /reports",
    ]);
  });

  test("a refused navigation leaves a notice until the next one starts", async ({
    page,
  }) => {
    const messages = watchConsole(page);

    await pauseClock(page, "/");
    await page.click(".sidebar a:has-text('Admin')");
    await page.clock.runFor(API_MS);

    await expect(page.getByRole("alert")).toHaveText(
      "Navigation to /admin refused: CANNOT_ACTIVATE",
    );
    await expect(page).toHaveURL(/\/$/);
    await expect(
      page.getByRole("heading", { name: "Rx Streams" }),
    ).toBeVisible();

    await page.click(".sidebar a:has-text('Users')");
    await expect(page.getByRole("heading", { name: "Users" })).toBeVisible();
    await expect(page.getByRole("alert")).toBeHidden();
    expect(messages).toStrictEqual([]);
  });

  test("a click on the page on screen is no refusal", async ({ page }) => {
    await page.goto("/");
    await expect(routerEvents(page).first()).toHaveText("TRANSITION_SUCCESS /");
    await page.click(".sidebar a:has-text('Home')");

    await expect(routerEvents(page).first()).toHaveText(
      "TRANSITION_ERROR / SAME_STATES",
    );
    await expect(page.getByRole("alert")).toBeHidden();
  });

  test("typing navigates once the user pauses, and the list loads its query", async ({
    page,
  }) => {
    await page.goto("/users");
    await expect(userNames(page)).toHaveText(["Alice", "Bob", "Carol"]);

    await page.locator("#search-input").pressSequentially("al", {
      delay: 50,
    });
    await expect(page).toHaveURL(/\/users\?q=al$/);
    await expect(userNames(page)).toHaveText(["Alice"]);
    await expect(requests(page)).toHaveText([
      "users?q=al — done",
      "users?q= — done",
    ]);
  });

  test("the first query pushes an entry and an edit replaces it", async ({
    page,
  }) => {
    await page.goto("/");
    await page.click(".sidebar a:has-text('Users')");
    await expect(page).toHaveURL(/\/users$/);
    await page.fill("#search-input", "b");
    await expect(page).toHaveURL(/\/users\?q=b$/);
    await page.fill("#search-input", "bob");
    await expect(page).toHaveURL(/\/users\?q=bob$/);
    await expect(userNames(page)).toHaveText(["Bob"]);

    await page.goBack();
    await expect(page).toHaveURL(/\/users$/);
    await expect(page.locator("#search-input")).toHaveValue("");
    await expect(userNames(page)).toHaveText(["Alice", "Bob", "Carol"]);
  });

  test("Back while typing pauses drops the query still waiting", async ({
    page,
  }) => {
    await pauseClock(page, "/users");
    await page.fill("#search-input", "b");
    await page.clock.runFor(API_MS);
    await expect(page).toHaveURL(/\/users\?q=b$/);

    await page.fill("#search-input", "bo");
    await page.goBack();
    await expect(page).toHaveURL(/\/users$/);
    await expect(page.locator("#search-input")).toHaveValue("");
    await page.clock.runFor(API_MS * 2);

    await expect(page).toHaveURL(/\/users$/);
  });

  test("leaving a user's page before it loads aborts its request", async ({
    page,
  }) => {
    await pauseClock(page, "/users");
    await expect(userNames(page)).toHaveText(["Alice", "Bob", "Carol"]);
    await userNames(page).first().click();
    await expect(page.getByText("Loading user…")).toBeVisible();
    await page.getByRole("link", { name: "← All users" }).click();
    await page.clock.runFor(API_MS);

    await expect(page).toHaveURL(/\/users$/);
    await expect(requests(page)).toHaveText([
      "users?q= — done",
      "users/1 — aborted",
      "users?q= — done",
    ]);
  });
});
