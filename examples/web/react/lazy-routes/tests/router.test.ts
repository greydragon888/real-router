import {
  createRouter,
  errorCodes,
  RouterError,
  UNKNOWN_ROUTE,
} from "@real-router/core";
import { getRoutesApi } from "@real-router/core/api";
import { afterEach, describe, expect, it } from "vitest";

import { FeatureLoader } from "../src/features";
import { featuresPluginFactory } from "../src/featuresPlugin";
import { appFeatures, createAppRouter, retryAddress } from "../src/router";
import { routerOptions, routes } from "../src/routes";

import type { Feature, FeatureModule } from "../src/features";
import type { Router, State } from "@real-router/core";

/** A feature whose every load waits until the test settles it. */
class HeldFeature {
  readonly loads: {
    resolve: () => void;
    reject: (error: Error) => void;
  }[] = [];

  readonly feature: Feature;

  constructor(name: string) {
    const real = appFeatures.find((entry) => entry.name === name);

    if (real === undefined) {
      throw new Error(`No feature is named "${name}"`);
    }

    this.feature = {
      ...real,
      load: () =>
        new Promise<void>((resolve, reject) => {
          this.loads.push({ resolve, reject });
        }).then(real.load),
    };
  }

  resolve(): void {
    this.latest().resolve();
  }

  reject(message = "Failed to fetch dynamically imported module"): void {
    this.latest().reject(new Error(message));
  }

  private latest() {
    const load = this.loads.at(-1);

    if (load === undefined) {
      throw new Error(`${this.feature.name} has not been loaded`);
    }

    return load;
  }
}

let router: Router;
let loader: FeatureLoader;
let reports: HeldFeature;
let billing: HeldFeature;

function setUp(): void {
  reports = new HeldFeature("reports");
  billing = new HeldFeature("billing");
  ({ router, loader } = createAppRouter([reports.feature, billing.feature]));
}

/** Lets pending promise callbacks and the loads they start run. */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

function onScreen(): State {
  const state = router.getState();

  if (state === undefined) {
    throw new Error("The router is not on a state");
  }

  return state;
}

async function codeOf(navigation: Promise<unknown>): Promise<string> {
  try {
    await navigation;

    return "resolved";
  } catch (error) {
    if (error instanceof RouterError) {
      return error.code;
    }

    throw error;
  }
}

describe("an address under a feature, opened at start()", () => {
  afterEach(() => {
    router.dispose();
  });

  it("loads the feature before the router matches the address", async () => {
    setUp();

    const starting = router.start("/reports/q3-revenue");

    await settle();

    expect(reports.loads).toHaveLength(1);
    expect(router.getState()).toBeUndefined();
    expect(getRoutesApi(router).has("reports.report")).toBe(false);

    reports.resolve();
    const state = await starting;

    expect(state.name).toBe("reports.report");
    expect(state.params).toStrictEqual({ id: "q3-revenue" });
    expect(loader.state("reports").status).toBe("loaded");
    expect(billing.loads).toHaveLength(0);
  });

  it("is a 404 once the module has loaded when the module does not declare it", async () => {
    setUp();

    const starting = router.start("/reports/q3-revenue/print");

    await settle();
    reports.resolve();
    const state = await starting;

    expect(state.name).toBe(UNKNOWN_ROUTE);
    expect(state.path).toBe("/reports/q3-revenue/print");
    expect(loader.state("reports").status).toBe("loaded");
  });

  it("matches a static segment of the module before its parameter", async () => {
    setUp();

    const starting = router.start("/reports/archive");

    await settle();
    reports.resolve();

    await expect(starting).resolves.toHaveProperty("name", "reports.archive");
  });

  it("loads the feature once when the address is its mount route: the mount's guard loads it", async () => {
    setUp();

    const starting = router.start("/reports");

    await settle();
    reports.resolve();

    await expect(starting).resolves.toHaveProperty("name", "reports");
    expect(reports.loads).toHaveLength(1);
  });

  it("tries the module once when the address is its mount route and the load fails, and lands on the mount", async () => {
    setUp();

    const starting = router.start("/reports");

    await settle();
    reports.reject();

    await expect(starting).resolves.toHaveProperty("name", "reports");
    expect(loader.state("reports").status).toBe("failed");
    expect(reports.loads).toHaveLength(1);
  });

  it("rejects a start() without an address as the router does", async () => {
    setUp();

    await expect(router.start()).rejects.toThrow(
      "[router.start] path must be a string",
    );
    expect(reports.loads).toHaveLength(0);
  });

  it("loads nothing for an address under no feature", async () => {
    setUp();

    await expect(router.start("/")).resolves.toHaveProperty("name", "home");

    router.stop();

    const state = await router.start("/reports-2024");

    expect(state.name).toBe(UNKNOWN_ROUTE);
    expect(reports.loads).toHaveLength(0);
    expect(billing.loads).toHaveLength(0);
  });

  it("is a 404 when the module fails to load, and retryAddress opens it once the module loads", async () => {
    setUp();

    const starting = router.start("/reports/churn");

    await settle();
    reports.reject();

    await expect(starting).resolves.toHaveProperty("name", UNKNOWN_ROUTE);

    const failed = loader.state("reports");

    expect(failed.status).toBe("failed");
    expect(failed.status === "failed" && failed.error.message).toBe(
      "Failed to fetch dynamically imported module",
    );

    const retrying = retryAddress(router, loader, "reports", "/reports/churn");

    await settle();
    reports.resolve();
    await retrying;

    expect(reports.loads).toHaveLength(2);
    expect(onScreen().name).toBe("reports.report");
    expect(onScreen().params).toStrictEqual({ id: "churn" });
  });

  it("retryAddress leaves the 404 of an address the module does not declare", async () => {
    setUp();

    const starting = router.start("/reports/churn/print");

    await settle();
    reports.reject();
    await starting;

    const retrying = retryAddress(
      router,
      loader,
      "reports",
      "/reports/churn/print",
    );

    await settle();
    reports.resolve();
    await retrying;

    expect(onScreen().name).toBe(UNKNOWN_ROUTE);
    expect(onScreen().path).toBe("/reports/churn/print");
    expect(loader.state("reports").status).toBe("loaded");
  });

  it("retryAddress leaves a user who went elsewhere while the module loaded where they are", async () => {
    setUp();

    const starting = router.start("/reports/churn");

    await settle();
    reports.reject();
    await starting;

    const retrying = retryAddress(router, loader, "reports", "/reports/churn");

    await router.navigate("home");
    await settle();
    reports.resolve();
    await retrying;

    expect(onScreen().name).toBe("home");
    expect(getRoutesApi(router).has("reports.report")).toBe(true);
  });
});

describe("a navigation into a feature", () => {
  afterEach(() => {
    router.dispose();
  });

  it("waits for the module on the mount's guard: the page on screen stays until it has loaded", async () => {
    setUp();
    await router.start("/");

    const opening = router.navigate("reports");

    await settle();

    expect(onScreen().name).toBe("home");
    expect(loader.state("reports").status).toBe("loading");

    reports.resolve();

    await expect(opening).resolves.toHaveProperty("name", "reports");
    expect(getRoutesApi(router).has("reports.archive")).toBe(true);
  });

  it("shares one load between navigations that wait for it", async () => {
    setUp();
    await router.start("/");

    const first = router.navigate("reports");

    await settle();

    const second = router.navigate("reports");

    await settle();
    reports.resolve();

    await expect(codeOf(first)).resolves.toBe(errorCodes.TRANSITION_CANCELLED);
    await expect(second).resolves.toHaveProperty("name", "reports");
    expect(reports.loads).toHaveLength(1);
  });

  it("is cancelled by a navigation elsewhere, and the module still adds its routes when it arrives", async () => {
    setUp();
    await router.start("/");

    const opening = router.navigate("reports");

    await settle();

    const leaving = router.navigate("billing");

    await settle();
    billing.resolve();

    await expect(codeOf(opening)).resolves.toBe(
      errorCodes.TRANSITION_CANCELLED,
    );
    await expect(leaving).resolves.toHaveProperty("name", "billing");

    reports.resolve();
    await settle();

    expect(onScreen().name).toBe("billing");
    expect(loader.state("reports").status).toBe("loaded");
    expect(getRoutesApi(router).has("reports.report")).toBe(true);
  });

  it("goes through when the module fails to load, so the mount shows the failure; load() again adds the routes", async () => {
    setUp();
    await router.start("/");

    const opening = router.navigate("reports");

    await settle();
    reports.reject("offline");

    await expect(opening).resolves.toHaveProperty("name", "reports");
    expect(loader.state("reports").status).toBe("failed");
    expect(getRoutesApi(router).has("reports.report")).toBe(false);

    const loading = loader.load("reports");

    await settle();
    reports.resolve();
    await loading;

    expect(loader.state("reports").status).toBe("loaded");
    expect(getRoutesApi(router).has("reports.report")).toBe(true);
  });

  it("lets canNavigateTo() through once the module has loaded: until then the guard answers asynchronously", async () => {
    setUp();
    await router.start("/");

    // canNavigateTo() asks the guards synchronously, and an asynchronous
    // answer counts as a refusal.
    expect(router.canNavigateTo("reports")).toBe(false);

    const opening = router.navigate("reports");

    await settle();
    reports.resolve();
    await opening;
    await router.navigate("home");

    // From Home, the mount route activates and its guard runs.
    expect(router.canNavigateTo("reports")).toBe(true);
    expect(router.canNavigateTo("reports.report", { id: "churn" })).toBe(true);
  });

  it("does not load a loaded module again", async () => {
    setUp();
    await router.start("/");

    const opening = router.navigate("reports");

    await settle();
    reports.resolve();
    await opening;
    await router.navigate("home");

    await expect(
      router.navigate("reports.report", { id: "churn" }),
    ).resolves.toHaveProperty("name", "reports.report");
    expect(reports.loads).toHaveLength(1);
  });
});

describe("the loader", () => {
  afterEach(() => {
    router.dispose();
  });

  it("owning() reads the path alone, and a longer segment is not under the mount", () => {
    setUp();

    expect(loader.owning("/reports")?.name).toBe("reports");
    expect(loader.owning("/reports?sort=date#top")?.name).toBe("reports");
    expect(loader.owning("/billing/invoices/1042")?.name).toBe("billing");
    expect(loader.owning("/reports-2024")).toBeUndefined();
    expect(loader.owning("/")).toBeUndefined();
  });

  it("hands back a loaded module without loading it again; a failed load rejects, and the next call loads again", async () => {
    setUp();

    const failing = loader.load("reports");

    await settle();
    reports.reject("offline");

    await expect(failing).rejects.toThrow("offline");

    const loading = loader.load("reports");

    await settle();
    reports.resolve();

    const loaded = await loading;

    await expect(loader.load("reports")).resolves.toBe(loaded);
    expect(reports.loads).toHaveLength(2);
  });

  it("refuses a name no feature has", async () => {
    setUp();

    await expect(loader.load("admin")).rejects.toThrow(
      'No feature is named "admin"',
    );
  });

  it("tells its subscribers of every change, until they unsubscribe", async () => {
    setUp();

    const seen: string[] = [];
    const unsubscribe = loader.subscribe(() => {
      seen.push(loader.state("reports").status);
    });

    const loading = loader.load("reports");

    await settle();
    reports.resolve();
    await loading;
    unsubscribe();
    loader.load("billing").catch(() => undefined);

    expect(seen).toStrictEqual(["loading", "loaded"]);
  });
});

describe("the plugin", () => {
  afterEach(() => {
    router.dispose();
  });

  it("removes its interceptor and its guards on teardown", async () => {
    reports = new HeldFeature("reports");
    router = createRouter(routes, routerOptions);
    loader = new FeatureLoader(router, [reports.feature]);

    const unsubscribe = router.usePlugin(featuresPluginFactory(loader));

    unsubscribe();

    await expect(router.start("/reports/q3-revenue")).resolves.toHaveProperty(
      "name",
      UNKNOWN_ROUTE,
    );
    await expect(router.navigate("reports")).resolves.toHaveProperty(
      "name",
      "reports",
    );
    expect(reports.loads).toHaveLength(0);
  });

  it("is torn down by dispose() with nothing in the log", async () => {
    const logged: string[] = [];

    router = createRouter(routes, {
      ...routerOptions,
      logger: {
        level: "all",
        callback: (level, context, message) => {
          logged.push(`${level} ${context} ${message}`);
        },
      },
    });
    loader = new FeatureLoader(router, appFeatures);
    router.usePlugin(featuresPluginFactory(loader));
    await router.start("/");
    router.dispose();

    expect(logged.filter((line) => !line.startsWith("log "))).toStrictEqual([]);
  });
});

describe("the real modules", () => {
  afterEach(() => {
    router.dispose();
  });

  it("each adds its routes under its mount", async () => {
    ({ router, loader } = createAppRouter());

    const modules: FeatureModule[] = await Promise.all(
      appFeatures.map((feature) => loader.load(feature.name)),
    );

    expect(modules.map((module) => module.routes.length)).toStrictEqual([2, 1]);
    expect(
      ["reports.archive", "reports.report", "billing.invoice"].map((name) =>
        getRoutesApi(router).has(name),
      ),
    ).toStrictEqual([true, true, true]);
    expect(router.buildPath("billing.invoice", { id: "1042" })).toBe(
      "/billing/invoices/1042",
    );
  });
});
