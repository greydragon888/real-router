import { test, expect } from "@playwright/test";

import type { Page } from "@playwright/test";

function sidebar(page: Page) {
  return page.locator("aside");
}

function crumbs(page: Page) {
  return page.getByRole("navigation", { name: "Breadcrumb" });
}

async function switchRole(page: Page, role: string): Promise<void> {
  await page.getByRole("combobox").selectOption(role);
}

test.describe("Route meta", () => {
  test("the menu reads each route's title and what it needs", async ({
    page,
  }) => {
    await page.goto("/");

    await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();
    await expect(page).toHaveTitle("Home · Route Meta");
    await expect(sidebar(page)).toContainText("Reports — needs reports:read");
    await expect(sidebar(page)).toContainText("Admin — needs admin:access");

    await switchRole(page, "admin");

    await expect(sidebar(page).getByRole("link")).toHaveText([
      "Home",
      "Projects",
      "Reports",
      "Admin",
    ]);
  });

  test("titles and breadcrumbs come from the routes, a project's name included", async ({
    page,
  }) => {
    await page.goto("/projects");
    await page.getByRole("link", { name: "Apollo" }).click();

    await expect(page).toHaveURL(/\/projects\/apollo$/);
    await expect(page.getByRole("heading", { name: "Apollo" })).toBeVisible();
    await expect(page).toHaveTitle("Apollo · Route Meta");
    await expect(crumbs(page)).toHaveText("Projects/Apollo");

    await crumbs(page).getByRole("link", { name: "Projects" }).click();

    await expect(page).toHaveURL(/\/projects$/);
    await expect(page).toHaveTitle("Projects · Route Meta");
  });

  test("a closed link stays a link, and the guard says why it refused", async ({
    page,
  }) => {
    await page.goto("/");
    await sidebar(page).getByRole("link", { name: /Reports/ }).click();

    await expect(page.getByRole("alert")).toContainText(
      "That page needs reports:read, which the viewer role lacks.",
    );
    await expect(page).toHaveURL(/\/$/);

    // The next navigation that lands takes the notice away.
    await sidebar(page).getByRole("link", { name: "Projects" }).click();

    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("a parent's requirement covers the pages under it", async ({ page }) => {
    await page.goto("/");
    await switchRole(page, "auditor");
    await sidebar(page).getByRole("link", { name: "Admin" }).click();

    const pages = page.getByRole("list", { name: "Admin pages" });

    await expect(pages).toContainText("Users — needs users:manage");

    await pages.getByRole("link", { name: "Audit log" }).click();

    await expect(page).toHaveURL(/\/admin\/audit$/);
    await expect(crumbs(page)).toHaveText("Admin/Audit log");

    await switchRole(page, "editor");

    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("alert")).toContainText(
      "The editor role lacks admin:access, which that page needs: the app left it for Home.",
    );
  });

  test("a role switch leaves the page in place of its history entry", async ({
    page,
  }) => {
    await page.goto("/projects/apollo");
    await switchRole(page, "editor");
    await page.getByRole("link", { name: "Settings" }).click();

    await expect(page).toHaveURL(/\/projects\/apollo\/settings$/);
    await expect(
      page.getByRole("heading", { name: "Apollo settings" }),
    ).toBeVisible();
    await expect(crumbs(page)).toHaveText("Projects/Apollo/Settings");

    await switchRole(page, "viewer");

    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("alert")).toContainText(
      "The viewer role lacks projects:edit",
    );

    await page.goBack();

    await expect(page).toHaveURL(/\/projects\/apollo$/);
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("an address the role may not open starts the app on Home", async ({
    page,
  }) => {
    await page.goto("/admin/users");

    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();
    await expect(page.getByRole("alert")).toContainText(
      "The address you opened needs admin:access, which the viewer role lacks: the app opened Home instead.",
    );

    await page.getByRole("button", { name: "Dismiss" }).click();

    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("an address no route matches", async ({ page }) => {
    await page.goto("/nowhere");

    await expect(page).toHaveTitle("Page not found · Route Meta");
    await expect(page.getByText("No route matches this address.")).toBeVisible();
  });
});
