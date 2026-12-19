import { createRouter, errorCodes, UNKNOWN_ROUTE } from "@real-router/core";
import { getDependenciesApi, getRoutesApi } from "@real-router/core/api";
import { afterEach, describe, it, expect } from "vitest";

import { defineAbilities } from "../../../../shared/abilities";
import { store } from "../../../../shared/store";
import { openReturnTo, signInRedirectPluginFactory } from "../src/returnTo";
import { publicRoutes, privateRoutes } from "../src/routes";

import type { User } from "../../../../shared/api";
import type { AppDependencies } from "../src/types";
import type { Router, State } from "@real-router/core";

let router: Router<AppDependencies>;

// The sign-in redirect waits a microtask; a macrotask runs after it.
const flushRedirect = () =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

async function startSignedOut(path: string): Promise<void> {
  router = createRouter<AppDependencies>(publicRoutes, {
    defaultRoute: "home",
    allowNotFound: true,
  });
  router.usePlugin(signInRedirectPluginFactory);
  await router.start(path);
  await flushRedirect();
}

// What App's onLogin does on the login page.
function signIn(role: User["role"]): Promise<State> {
  const returnTo = router.getState()?.search.returnTo;

  store.set("user", { id: "1", name: "Test", role, email: "t@example.com" });
  getDependenciesApi(router).set("abilities", defineAbilities(role));
  getRoutesApi(router).replace(privateRoutes);

  return openReturnTo(router, returnTo);
}

describe("preact/auth-guards — router", () => {
  afterEach(() => {
    router.stop();
  });

  describe("forwardTo redirect", () => {
    it("redirects / to dashboard when using private routes", async () => {
      router = createRouter<AppDependencies>(privateRoutes, {
        defaultRoute: "home",
      });
      await router.start("/");

      expect(router.getState()?.name).toBe("dashboard");
      expect(router.getState()?.path).toBe("/dashboard");
    });

    it("stays on / when using public routes (no forwardTo)", async () => {
      router = createRouter<AppDependencies>(publicRoutes, {
        defaultRoute: "home",
      });
      await router.start("/");

      expect(router.getState()?.name).toBe("home");
      expect(router.getState()?.path).toBe("/");
    });
  });

  describe("Login → route tree swap", () => {
    it("swaps from public to private routes and navigates to dashboard", async () => {
      router = createRouter<AppDependencies>(publicRoutes, {
        defaultRoute: "home",
        allowNotFound: true,
      });
      await router.start("/");

      expect(router.getState()?.name).toBe("home");

      // Log in from the login page, as the app does. `/login` has no counterpart
      // in the private tree, so the swap's revalidation lands on 404 and the
      // navigate below is what reaches the dashboard. Swapping while on `/`
      // would arrive there already — `home` forwards to `dashboard` there.
      await router.navigate("login");

      getRoutesApi(router).replace(privateRoutes);
      getDependenciesApi(router).set("abilities", defineAbilities("admin"));

      const state = await router.navigate("dashboard");

      expect(state.name).toBe("dashboard");
    });
  });

  describe("Return after sign-in", () => {
    it("sends a signed-out visitor on a private address to login, the address in ?returnTo", async () => {
      await startSignedOut("/settings?section=profile");

      expect(router.getState()?.name).toBe("login");
      expect(router.getState()?.search.returnTo).toBe(
        "/settings?section=profile",
      );
    });

    it("opens that address, path and query, after sign-in", async () => {
      await startSignedOut("/settings?section=profile");

      const state = await signIn("admin");

      expect(state.name).toBe("settings");
      expect(state.path).toBe("/settings?section=profile");
    });

    it("opens the dashboard when the role guard refuses the address", async () => {
      await startSignedOut("/admin");

      const state = await signIn("editor");

      expect(state.name).toBe("dashboard");
    });

    it("opens the dashboard for an address the private tree does not hold", async () => {
      await startSignedOut("/missing");

      expect(router.getState()?.search.returnTo).toBe("/missing");

      const state = await signIn("admin");

      expect(state.name).toBe("dashboard");
    });

    it("opens the dashboard after a sign-in with no ?returnTo", async () => {
      await startSignedOut("/login");

      const state = await signIn("admin");

      expect(state.name).toBe("dashboard");
    });

    it("leaves a signed-in user on the 404 of an address the private tree does not hold", async () => {
      router = createRouter<AppDependencies>(privateRoutes, {
        defaultRoute: "home",
        allowNotFound: true,
      });
      const errors: string[] = [];

      router.usePlugin(signInRedirectPluginFactory, () => ({
        onTransitionError(_toState, _fromState, error) {
          errors.push(error.code);
        },
      }));
      store.set("user", {
        id: "1",
        name: "Test",
        role: "admin",
        email: "t@example.com",
      });
      await router.start("/missing");
      await flushRedirect();

      expect(router.getState()?.name).toBe(UNKNOWN_ROUTE);
      // No attempt at the login page, which the private tree does not hold.
      expect(errors).toStrictEqual([]);
    });

    it("leaves sign-out on home, not on login", async () => {
      router = createRouter<AppDependencies>(privateRoutes, {
        defaultRoute: "home",
        allowNotFound: true,
      });
      router.usePlugin(signInRedirectPluginFactory);
      store.set("user", {
        id: "1",
        name: "Test",
        role: "admin",
        email: "t@example.com",
      });
      await router.start("/dashboard");

      // What App's onLogout does.
      store.set("user", null);
      getRoutesApi(router).replace(publicRoutes);
      await router.navigate("home");
      await flushRedirect();

      expect(router.getState()?.name).toBe("home");
    });
  });

  describe("Logout → route tree swap back", () => {
    it("swaps from private back to public routes", async () => {
      router = createRouter<AppDependencies>(privateRoutes, {
        defaultRoute: "home",
        allowNotFound: true,
      });
      getDependenciesApi(router).set("abilities", defineAbilities("admin"));
      await router.start("/dashboard");

      expect(router.getState()?.name).toBe("dashboard");

      getRoutesApi(router).replace(publicRoutes);
      getDependenciesApi(router).set("abilities", []);

      const state = await router.navigate("home");

      expect(state.name).toBe("home");
      expect(state.path).toBe("/");
    });
  });

  describe("404 after route tree change", () => {
    it("navigating to removed route yields NOT_FOUND", async () => {
      router = createRouter<AppDependencies>(privateRoutes, {
        defaultRoute: "home",
        allowNotFound: true,
      });
      getDependenciesApi(router).set("abilities", defineAbilities("admin"));
      await router.start("/dashboard");

      getRoutesApi(router).replace(publicRoutes);

      await expect(router.navigate("dashboard")).rejects.toMatchObject({
        code: errorCodes.ROUTE_NOT_FOUND,
      });
    });
  });

  describe("RBAC — same guard, different roles", () => {
    it("alice (admin) can access admin page", async () => {
      router = createRouter<AppDependencies>(privateRoutes, {
        defaultRoute: "home",
        allowNotFound: true,
      });
      getDependenciesApi(router).set("abilities", defineAbilities("admin"));
      await router.start("/dashboard");

      const state = await router.navigate("admin");

      expect(state.name).toBe("admin");
    });

    it("bob (editor) cannot access admin page", async () => {
      router = createRouter<AppDependencies>(privateRoutes, {
        defaultRoute: "home",
        allowNotFound: true,
      });
      getDependenciesApi(router).set("abilities", defineAbilities("editor"));
      await router.start("/dashboard");

      await expect(router.navigate("admin")).rejects.toMatchObject({
        code: errorCodes.CANNOT_ACTIVATE,
      });
    });
  });

  describe("canDeactivate — settings with unsaved changes", () => {
    it("blocks leaving settings when unsaved and confirm=false", async () => {
      router = createRouter<AppDependencies>(privateRoutes, {
        defaultRoute: "home",
        allowNotFound: true,
      });
      await router.start("/settings");

      store.set("settings:unsaved", true);
      vi.spyOn(globalThis, "confirm").mockReturnValue(false);

      await expect(router.navigate("dashboard")).rejects.toMatchObject({
        code: errorCodes.CANNOT_DEACTIVATE,
      });
      expect(router.getState()?.name).toBe("settings");
    });

    it("allows leaving when confirm=true", async () => {
      router = createRouter<AppDependencies>(privateRoutes, {
        defaultRoute: "home",
        allowNotFound: true,
      });
      await router.start("/settings");

      store.set("settings:unsaved", true);
      vi.spyOn(globalThis, "confirm").mockReturnValue(true);

      const state = await router.navigate("dashboard");

      expect(state.name).toBe("dashboard");
    });

    it("navigateToNotFound leaves settings when nothing is unsaved", async () => {
      router = createRouter<AppDependencies>(privateRoutes, {
        defaultRoute: "home",
        allowNotFound: true,
      });
      await router.start("/settings");

      store.set("settings:unsaved", false);

      // A Back onto an unknown URL commits through navigateToNotFound, which
      // asks the guard without waiting: a promise here would refuse it.
      expect(router.navigateToNotFound("/missing").name).toBe(UNKNOWN_ROUTE);
    });
  });
});
