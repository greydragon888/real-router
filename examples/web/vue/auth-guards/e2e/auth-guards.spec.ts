import { expect, test, type Page } from "@playwright/test";

async function submitLogin(page: Page, email: string) {
  await page.getByPlaceholder("alice@example.com").fill(email);
  await page.getByPlaceholder("any password").fill("password");
  await page.getByRole("button", { name: "Login" }).click();
}

async function loginAs(page: Page, email: string) {
  await page.goto("/login");
  await submitLogin(page, email);
  await page.waitForURL(/\/dashboard/);
}

test.describe("Public routes — accessible without login", () => {
  test("Home page is accessible", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();
  });

  test("Services page is accessible", async ({ page }) => {
    await page.goto("/services");
    await expect(page.getByRole("heading", { name: "Services" })).toBeVisible();
  });

  test("Contacts page is accessible", async ({ page }) => {
    await page.goto("/contacts");
    await expect(page.getByRole("heading", { name: "Contacts" })).toBeVisible();
  });

  test("Login page is accessible", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByRole("heading", { name: "Login" })).toBeVisible();
  });

  test("sidebar shows public links on home", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("link", { name: "Home" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Services" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Contacts" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Login" })).toBeVisible();
  });
});

test.describe("Login", () => {
  test("fills form and redirects to dashboard", async ({ page }) => {
    await page.goto("/login");
    await page.getByPlaceholder("alice@example.com").fill("alice@example.com");
    await page.getByPlaceholder("any password").fill("any");
    await page.getByRole("button", { name: "Login" }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(
      page.getByRole("heading", { name: "Dashboard" }),
    ).toBeVisible();
  });

  test("sidebar swaps to private links after login", async ({ page }) => {
    await loginAs(page, "alice@example.com");
    await expect(page.getByRole("link", { name: "Dashboard" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Settings" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Admin" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Login" })).not.toBeVisible();
    await expect(page.getByRole("link", { name: "Home" })).not.toBeVisible();
  });

  test("sidebar shows no public links (Services, Contacts) after login", async ({
    page,
  }) => {
    await loginAs(page, "alice@example.com");
    const sidebar = page.locator(".sidebar");

    await expect(
      sidebar.getByRole("link", { name: "Services" }),
    ).not.toBeVisible();
    await expect(
      sidebar.getByRole("link", { name: "Contacts" }),
    ).not.toBeVisible();
  });

  test("dashboard shows logged in user info", async ({ page }) => {
    await loginAs(page, "alice@example.com");
    const card = page.locator(".card").first();

    await expect(card).toContainText("Alice");
    await expect(card).toContainText("admin");
    await expect(card).toContainText("alice@example.com");
  });
});

test.describe("Role-based access (canActivate)", () => {
  test("alice (admin) can access Admin page", async ({ page }) => {
    await loginAs(page, "alice@example.com");
    await page.getByRole("link", { name: "Admin" }).click();
    await page.waitForURL(/\/admin/);
    await expect(
      page.getByRole("heading", { name: "Admin Panel" }),
    ).toBeVisible();
  });

  test("carol (viewer) is blocked from Admin page", async ({ page }) => {
    await loginAs(page, "carol@example.com");
    await page.getByRole("link", { name: "Admin" }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(
      page.getByRole("heading", { name: "Dashboard" }),
    ).toBeVisible();
  });

  test("bob (editor) is blocked from Admin page", async ({ page }) => {
    await loginAs(page, "bob@example.com");
    await page.getByRole("link", { name: "Admin" }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(
      page.getByRole("heading", { name: "Dashboard" }),
    ).toBeVisible();
  });
});

test.describe("canDeactivate — Settings", () => {
  test("dismissing confirm stays on settings", async ({ page }) => {
    await loginAs(page, "alice@example.com");
    await page.getByRole("link", { name: "Settings" }).click();
    await page.waitForURL(/\/settings/);
    await page
      .getByPlaceholder("Enter your display name…")
      .fill("unsaved name");
    page.once("dialog", (dialog) => void dialog.dismiss());
    await page.getByRole("link", { name: "Dashboard" }).click();
    await expect(page).toHaveURL(/\/settings/);
  });

  test("accepting confirm navigates away from settings", async ({ page }) => {
    await loginAs(page, "alice@example.com");
    await page.getByRole("link", { name: "Settings" }).click();
    await page.waitForURL(/\/settings/);
    await page
      .getByPlaceholder("Enter your display name…")
      .fill("unsaved name");
    page.once("dialog", (dialog) => void dialog.accept());
    await page.getByRole("link", { name: "Dashboard" }).click();
    await expect(page).toHaveURL(/\/dashboard/);
  });

  test("settings without unsaved changes navigates freely", async ({
    page,
  }) => {
    await loginAs(page, "alice@example.com");
    await page.getByRole("link", { name: "Settings" }).click();
    await page.waitForURL(/\/settings/);
    await page.getByRole("link", { name: "Dashboard" }).click();
    await expect(page).toHaveURL(/\/dashboard/);
  });
});

test.describe("Return after sign-in", () => {
  test("a private page opened signed out returns after sign-in, query included", async ({
    page,
  }) => {
    await page.goto("/settings?section=profile");
    await expect(page).toHaveURL(
      "/login?returnTo=%2Fsettings%3Fsection%3Dprofile",
    );
    await expect(page.getByRole("heading", { name: "Login" })).toBeVisible();

    await submitLogin(page, "alice@example.com");
    await expect(page).toHaveURL("/settings?section=profile");
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  });

  test("Back after the return skips the login page", async ({ page }) => {
    await page.goto("/services");
    await page.goto("/settings");
    await expect(page).toHaveURL("/login?returnTo=%2Fsettings");

    await submitLogin(page, "alice@example.com");
    await expect(page).toHaveURL("/settings");

    await page.goBack();
    await expect(page).toHaveURL("/services");
  });

  test("a page the role is refused lands on the dashboard", async ({
    page,
  }) => {
    await page.goto("/admin");
    await expect(page).toHaveURL("/login?returnTo=%2Fadmin");

    await submitLogin(page, "bob@example.com");
    await expect(page).toHaveURL("/dashboard");
    await expect(
      page.getByRole("heading", { name: "Dashboard" }),
    ).toBeVisible();
  });
});

test.describe("Logout", () => {
  test("logout navigates to home and shows public routes", async ({ page }) => {
    await loginAs(page, "alice@example.com");
    await page.getByRole("button", { name: "Logout" }).click();
    await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Login" })).toBeVisible();
  });

  test("private links disappear after logout", async ({ page }) => {
    await loginAs(page, "alice@example.com");
    await page.getByRole("button", { name: "Logout" }).click();
    await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Dashboard" }),
    ).not.toBeVisible();
    await expect(
      page.getByRole("link", { name: "Settings" }),
    ).not.toBeVisible();
    await expect(page.getByRole("link", { name: "Admin" })).not.toBeVisible();
  });
});

test.describe("404 and route tree behavior", () => {
  test("an address the public tree does not hold sends a signed-out visitor to sign in", async ({
    page,
  }) => {
    await page.goto("/dashboard");
    await expect(page).toHaveURL("/login?returnTo=%2Fdashboard");
    await expect(page.getByRole("heading", { name: "Login" })).toBeVisible();
  });

  test("navigating to non-existent private route shows 404 when logged in", async ({
    page,
  }) => {
    await loginAs(page, "alice@example.com");
    await page.evaluate(() => {
      globalThis.history.pushState({}, "", "/services");
      globalThis.dispatchEvent(new PopStateEvent("popstate", { state: null }));
    });
    await expect(
      page.getByRole("heading", { name: "404 — Page Not Found" }),
    ).toBeVisible({ timeout: 3000 });
  });

  test("forwardTo: / redirects to /dashboard when logged in", async ({
    page,
  }) => {
    await loginAs(page, "alice@example.com");
    await page.getByRole("link", { name: "Settings" }).click();
    await page.waitForURL(/\/settings/);
    await page.evaluate(() => {
      globalThis.history.pushState(null, "", "/");
      globalThis.dispatchEvent(new PopStateEvent("popstate"));
    });
    await page.waitForURL(/\/dashboard/);
    await expect(
      page.getByRole("heading", { name: "Dashboard" }),
    ).toBeVisible();
  });
});

test.describe("subscribeLeave — draft save", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await page.evaluate(() => {
      localStorage.removeItem("settings:draft");
    });
  });

  test("draft saved on confirmed leave", async ({ page }) => {
    await loginAs(page, "alice@example.com");
    await page.getByRole("link", { name: "Settings" }).click();
    await page.waitForURL(/\/settings/);
    await page.getByPlaceholder("Enter your display name…").fill("John Doe");
    page.once("dialog", (dialog) => void dialog.accept());
    await page.getByRole("link", { name: "Dashboard" }).click();
    await page.waitForURL(/\/dashboard/);
    const draft = await page.evaluate(() =>
      localStorage.getItem("settings:draft"),
    );

    expect(draft).toBe("John Doe");
  });

  test("draft NOT saved on dismissed leave", async ({ page }) => {
    await loginAs(page, "alice@example.com");
    await page.getByRole("link", { name: "Settings" }).click();
    await page.waitForURL(/\/settings/);
    await page.getByPlaceholder("Enter your display name…").fill("John Doe");
    page.once("dialog", (dialog) => void dialog.dismiss());
    await page.getByRole("link", { name: "Dashboard" }).click();
    await expect(page).toHaveURL(/\/settings/);
    const draft = await page.evaluate(() =>
      localStorage.getItem("settings:draft"),
    );

    expect(draft).toBeNull();
  });

  test("draft NOT saved when input empty", async ({ page }) => {
    await loginAs(page, "alice@example.com");
    await page.getByRole("link", { name: "Settings" }).click();
    await page.waitForURL(/\/settings/);
    await page.getByRole("link", { name: "Dashboard" }).click();
    await page.waitForURL(/\/dashboard/);
    const draft = await page.evaluate(() =>
      localStorage.getItem("settings:draft"),
    );

    expect(draft).toBeNull();
  });
});
