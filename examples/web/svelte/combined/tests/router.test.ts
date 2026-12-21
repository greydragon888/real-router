import { createRouter, errorCodes, UNKNOWN_ROUTE } from "@real-router/core";
import { getDependenciesApi, getRoutesApi } from "@real-router/core/api";
import { lifecyclePluginFactory } from "@real-router/lifecycle-plugin";
import { memoryPluginFactory } from "@real-router/memory-plugin";
import { validationPlugin } from "@real-router/validation-plugin";
import { describe, afterEach, beforeEach, it, expect } from "vitest";

import { defineAbilities } from "../../../../shared/abilities";
import { api } from "../../../../shared/api";
import { store } from "../../../../shared/store";
import {
  errorKey,
  privateRoutes,
  productsKey,
  productsQuery,
  publicRoutes,
} from "../src/routes";

import type { AppDependencies } from "../src/types";
import type { Router, State } from "@real-router/core";

/** The store key of the list the `products` route opens on. */
const FIRST_PAGE = productsKey(productsQuery({}));

// =========================================================================
// a) Setup/teardown boilerplate
// =========================================================================
describe("Setup/teardown boilerplate", () => {
  let router: Router;

  afterEach(() => {
    router.stop();
  });

  it("creates a router, starts it, and verifies the initial state", async () => {
    router = createRouter([{ name: "home", path: "/" }], {
      defaultRoute: "home",
    });

    await router.start("/");

    expect(router.isActive()).toBe(true);
    expect(router.getState()?.name).toBe("home");
  });
});

// =========================================================================
// b) Guard factory + DI — adminGuard
// =========================================================================
describe("Guard factory + DI — adminGuard", () => {
  let router: Router<AppDependencies>;

  afterEach(() => {
    router.stop();
  });

  it("blocks navigation to admin without required abilities", async () => {
    router = createRouter<AppDependencies>(privateRoutes, {
      defaultRoute: "dashboard",
    });
    getDependenciesApi(router).set("abilities", []);
    await router.start("/dashboard");

    await expect(router.navigate("admin")).rejects.toMatchObject({
      code: errorCodes.CANNOT_ACTIVATE,
    });
    expect(router.getState()?.name).toBe("dashboard");
  });

  it("allows navigation to admin with admin abilities", async () => {
    router = createRouter<AppDependencies>(privateRoutes, {
      defaultRoute: "dashboard",
    });
    getDependenciesApi(router).set("abilities", defineAbilities("admin"));
    await router.start("/dashboard");

    const state = await router.navigate("admin");

    expect(state.name).toBe("admin");
  });
});

// =========================================================================
// c) Async guard + timers — checkoutGuard
// =========================================================================
describe("Async guard + timers — checkoutGuard", () => {
  let router: Router<AppDependencies>;

  afterEach(() => {
    router.stop();
    vi.useRealTimers();
  });

  it("completes navigation after the 600ms guard delay", async () => {
    router = createRouter<AppDependencies>(privateRoutes, {
      defaultRoute: "dashboard",
    });
    await router.start("/dashboard");

    vi.useFakeTimers();

    const navPromise = router.navigate("checkout");

    await vi.advanceTimersByTimeAsync(600);

    const state = await navPromise;

    expect(state.name).toBe("checkout");
  });
});

// =========================================================================
// d) Async guard rejection
// =========================================================================
describe("Async guard rejection", () => {
  let router: Router;

  afterEach(() => {
    router.stop();
  });

  it("rejects navigation when canActivate returns false asynchronously", async () => {
    router = createRouter(
      [
        { name: "home", path: "/" },
        {
          name: "blocked",
          path: "/blocked",
          canActivate: () => () => Promise.resolve(false),
        },
      ],
      { defaultRoute: "home" },
    );
    await router.start("/");

    await expect(router.navigate("blocked")).rejects.toMatchObject({
      code: errorCodes.CANNOT_ACTIVATE,
    });
    expect(router.getState()?.name).toBe("home");
  });
});

// =========================================================================
// e) canDeactivate + shared state — settingsDeactivateGuard
// =========================================================================
describe("canDeactivate + shared state — settingsDeactivateGuard", () => {
  let router: Router<AppDependencies>;

  afterEach(() => {
    router.stop();
  });

  it("blocks navigation away when unsaved changes and user cancels confirm", async () => {
    router = createRouter<AppDependencies>(privateRoutes, {
      defaultRoute: "dashboard",
    });
    await router.start("/settings");

    store.set("settings:unsaved", true);
    vi.spyOn(globalThis, "confirm").mockReturnValue(false);

    await expect(router.navigate("dashboard")).rejects.toMatchObject({
      code: errorCodes.CANNOT_DEACTIVATE,
    });
    expect(router.getState()?.name).toBe("settings");
  });

  it("allows navigation when user confirms leaving", async () => {
    router = createRouter<AppDependencies>(privateRoutes, {
      defaultRoute: "dashboard",
    });
    await router.start("/settings");

    store.set("settings:unsaved", true);
    vi.spyOn(globalThis, "confirm").mockReturnValue(true);

    const state = await router.navigate("dashboard");

    expect(state.name).toBe("dashboard");
  });

  it("navigateToNotFound leaves settings when nothing is unsaved", async () => {
    router = createRouter<AppDependencies>(privateRoutes, {
      defaultRoute: "dashboard",
      allowNotFound: true,
    });
    await router.start("/settings");

    store.set("settings:unsaved", false);

    // A Back onto an unknown URL commits through navigateToNotFound, which
    // asks the guard without waiting: a promise here would refuse it.
    expect(router.navigateToNotFound("/missing").name).toBe(UNKNOWN_ROUTE);
  });
});

// =========================================================================
// f) Custom plugin — lifecyclePluginFactory
// =========================================================================
describe("Custom plugin — lifecyclePluginFactory", () => {
  let router: Router<AppDependencies>;

  afterEach(() => {
    router.stop();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("loads data into the store after navigation", async () => {
    router = createRouter<AppDependencies>(privateRoutes, {
      defaultRoute: "dashboard",
    });
    router.usePlugin(lifecyclePluginFactory());
    await router.start("/dashboard");

    vi.useFakeTimers();

    await router.navigate("products");

    // Not in the store yet: the page reads it as loading.
    expect(store.get(FIRST_PAGE)).toBeUndefined();

    await vi.advanceTimersByTimeAsync(300);

    // The first page of the list, sorted by name.
    // eslint-disable-next-line vitest/prefer-strict-equal -- objectContaining matchers require .toEqual
    expect(store.get(FIRST_PAGE)).toEqual([
      expect.objectContaining({ name: "Keyboard" }),
      expect.objectContaining({ name: "Laptop" }),
    ]);
  });

  it("loads the page and the order that ?page and ?sort name", async () => {
    router = createRouter<AppDependencies>(privateRoutes, {
      defaultRoute: "dashboard",
    });
    router.usePlugin(lifecyclePluginFactory());
    await router.start("/dashboard");

    vi.useFakeTimers();

    await router.navigate("products", {}, { page: 2, sort: "price" });
    await vi.advanceTimersByTimeAsync(300);

    // eslint-disable-next-line vitest/prefer-strict-equal -- objectContaining matchers require .toEqual
    expect(store.get(productsKey({ page: 2, sort: "price" }))).toEqual([
      expect.objectContaining({ name: "Laptop" }),
    ]);
  });

  it("aborts the load of the page before when ?sort changes", async () => {
    router = createRouter<AppDependencies>(privateRoutes, {
      defaultRoute: "dashboard",
    });
    router.usePlugin(lifecyclePluginFactory());
    await router.start("/dashboard");

    vi.useFakeTimers();

    await router.navigate("products");
    await router.navigate("products", {}, { page: 1, sort: "date" });
    await vi.advanceTimersByTimeAsync(300);

    expect(store.get(FIRST_PAGE)).toBeUndefined();
    // eslint-disable-next-line vitest/prefer-strict-equal -- objectContaining matchers require .toEqual
    expect(store.get(productsKey({ page: 1, sort: "date" }))).toEqual([
      expect.objectContaining({ name: "Keyboard" }),
      expect.objectContaining({ name: "Laptop" }),
    ]);
  });

  it("keeps the load of the page when the next navigation is refused", async () => {
    router = createRouter<AppDependencies>(privateRoutes, {
      defaultRoute: "dashboard",
    });
    getDependenciesApi(router).set("abilities", []);
    router.usePlugin(lifecyclePluginFactory());
    await router.start("/dashboard");

    vi.useFakeTimers();

    await router.navigate("products");

    await expect(router.navigate("admin")).rejects.toMatchObject({
      code: errorCodes.CANNOT_ACTIVATE,
    });

    await vi.advanceTimersByTimeAsync(300);

    expect(router.getState()?.name).toBe("products");
    expect(store.get(FIRST_PAGE)).toHaveLength(2);
  });

  it("aborts a load still in flight when the next navigation commits", async () => {
    router = createRouter<AppDependencies>(privateRoutes, {
      defaultRoute: "dashboard",
    });
    router.usePlugin(lifecyclePluginFactory());
    await router.start("/dashboard");

    vi.useFakeTimers();

    await router.navigate("products");
    await router.navigate("dashboard");
    await vi.advanceTimersByTimeAsync(300);

    expect(store.get(FIRST_PAGE)).toBeUndefined();
    expect(store.get(errorKey(FIRST_PAGE))).toBeNull();
  });

  describe("after a preload", () => {
    function preloadProducts(): Promise<unknown> | undefined {
      return privateRoutes
        .find((route) => route.name === "products")
        ?.preload?.(router, (name) => getDependenciesApi(router).get(name))({
        params: {},
        search: {},
      });
    }

    it("shows what the preload fetched without fetching it again", async () => {
      router = createRouter<AppDependencies>(privateRoutes, {
        defaultRoute: "dashboard",
      });
      router.usePlugin(lifecyclePluginFactory());
      await router.start("/dashboard");

      const getProducts = vi.spyOn(api, "getProducts");

      vi.useFakeTimers();

      const preloaded = preloadProducts();

      await vi.advanceTimersByTimeAsync(300);
      await preloaded;
      await router.navigate("products");

      expect(store.get(FIRST_PAGE)).toHaveLength(2);
      expect(getProducts).toHaveBeenCalledTimes(1);
    });

    it("waits for a preload still in flight instead of fetching again", async () => {
      router = createRouter<AppDependencies>(privateRoutes, {
        defaultRoute: "dashboard",
      });
      router.usePlugin(lifecyclePluginFactory());
      await router.start("/dashboard");

      const getProducts = vi.spyOn(api, "getProducts");

      vi.useFakeTimers();

      void preloadProducts();
      await router.navigate("products");

      expect(store.get(FIRST_PAGE)).toBeUndefined();

      await vi.advanceTimersByTimeAsync(300);

      expect(store.get(FIRST_PAGE)).toHaveLength(2);
      expect(getProducts).toHaveBeenCalledTimes(1);
    });
  });
});

// =========================================================================
// g) State shape assertion
// =========================================================================
describe("State shape assertion", () => {
  let router: Router<AppDependencies>;

  afterEach(() => {
    router.stop();
  });

  it("produces correct state for products.detail with params", async () => {
    router = createRouter<AppDependencies>(privateRoutes, {
      defaultRoute: "dashboard",
    });
    await router.start("/dashboard");

    const state = await router.navigate("products.detail", { id: "42" });

    expect(state).toMatchObject({
      name: "products.detail",
      params: { id: "42" },
      path: "/products/42",
    });
  });
});

// =========================================================================
// h) Route tree swap
// =========================================================================
describe("Route tree swap", () => {
  let router: Router<AppDependencies>;

  afterEach(() => {
    router.stop();
  });

  it("swaps from public to private routes at runtime", async () => {
    router = createRouter<AppDependencies>(publicRoutes, {
      defaultRoute: "home",
    });
    await router.start("/");

    expect(router.getState()?.name).toBe("home");

    await router.navigate("login");

    expect(router.getState()?.name).toBe("login");

    // Swap route tree atomically: replace() is the tool for a running router —
    // it notifies subscribers, while clear() is teardown-only and refuses here (#1612)
    getRoutesApi(router).replace(privateRoutes);

    const state = await router.navigate("dashboard");

    expect(state.name).toBe("dashboard");
  });
});

// =========================================================================
// i) AbortSignal cancellation
// =========================================================================
describe("AbortSignal cancellation", () => {
  let router: Router<AppDependencies>;

  afterEach(() => {
    router.stop();
    vi.useRealTimers();
  });

  it("cancels in-flight navigation via AbortController", async () => {
    router = createRouter<AppDependencies>(privateRoutes, {
      defaultRoute: "dashboard",
    });
    await router.start("/dashboard");

    vi.useFakeTimers();

    const controller = new AbortController();
    const navPromise = router.navigate("checkout", {}, undefined, {
      signal: controller.signal,
    });

    // Abort before the 600ms guard timer resolves
    controller.abort();

    await expect(navPromise).rejects.toMatchObject({
      code: errorCodes.TRANSITION_CANCELLED,
    });
    expect(router.getState()?.name).toBe("dashboard");
  });
});

// =========================================================================
// j) History steps — memoryPluginFactory
// =========================================================================
describe("History steps — memoryPluginFactory", () => {
  let router: Router<AppDependencies>;

  /** The state the next navigation commits: `back()` and `forward()` return nothing. */
  function nextCommit(): Promise<State> {
    return new Promise((resolve) => {
      const unsubscribe = router.subscribe(({ route }) => {
        unsubscribe();
        resolve(route);
      });
    });
  }

  beforeEach(async () => {
    router = createRouter<AppDependencies>(privateRoutes, {
      defaultRoute: "dashboard",
    });
    router.usePlugin(lifecyclePluginFactory(), memoryPluginFactory());
    await router.start("/dashboard");

    vi.useFakeTimers();
  });

  afterEach(() => {
    router.stop();
    vi.useRealTimers();
  });

  it("shows each page from the store on Back and Forward, without loading it again", async () => {
    await router.navigate("products");
    await vi.advanceTimersByTimeAsync(300);
    await router.navigate("products", {}, { page: 2, sort: "name" });
    await vi.advanceTimersByTimeAsync(300);

    const getProducts = vi.spyOn(api, "getProducts");
    let commit = nextCommit();

    router.back();

    await expect(commit).resolves.toMatchObject({
      path: "/products?page=1&sort=name",
    });
    expect(store.get(FIRST_PAGE)).toHaveLength(2);

    commit = nextCommit();
    router.forward();

    await expect(commit).resolves.toMatchObject({
      path: "/products?page=2&sort=name",
    });
    expect(store.get(productsKey({ page: 2, sort: "name" }))).toHaveLength(1);
    expect(getProducts).not.toHaveBeenCalled();
  });

  it("aborts the load of the page it leaves on Back, and loads it again on Forward", async () => {
    await router.navigate("products");

    let commit = nextCommit();

    router.back();

    await expect(commit).resolves.toMatchObject({ name: "dashboard" });

    await vi.advanceTimersByTimeAsync(300);

    // Aborted: neither the list nor an error.
    expect(store.get(FIRST_PAGE)).toBeUndefined();
    expect(store.get(errorKey(FIRST_PAGE))).toBeNull();

    commit = nextCommit();
    router.forward();

    await expect(commit).resolves.toMatchObject({ name: "products" });
    expect(store.get(FIRST_PAGE)).toBeUndefined();

    await vi.advanceTimersByTimeAsync(300);

    expect(store.get(FIRST_PAGE)).toHaveLength(2);
  });
});

// =========================================================================
// k) Development checks — validationPlugin
// =========================================================================
describe("Development checks — validationPlugin", () => {
  let router: Router<AppDependencies>;

  beforeEach(() => {
    // The options of src/router.ts. The plugin checks what the router already
    // holds when it registers, so a mistake in the public routes throws here.
    router = createRouter<AppDependencies>(publicRoutes, {
      defaultRoute: "home",
      allowNotFound: true,
      queryParams: { numberFormat: "auto" },
    });
    router.usePlugin(validationPlugin());
  });

  afterEach(() => {
    router.stop();
  });

  it("accepts the private routes the sign-in swaps in", () => {
    expect(() => {
      getRoutesApi(router).replace(privateRoutes);
    }).not.toThrow();
  });

  it("refuses a param the URL cannot hold, and the page stays", async () => {
    getRoutesApi(router).replace(privateRoutes);
    await router.start("/dashboard");

    expect(() => router.navigate("users.profile", { id: Number.NaN })).toThrow(
      /\[router\.navigate\]/,
    );
    expect(router.getState()?.name).toBe("dashboard");
  });
});
