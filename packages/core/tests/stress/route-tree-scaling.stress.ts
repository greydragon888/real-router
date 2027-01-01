import { describe, it, expect } from "vitest";

import { createRouter } from "@real-router/core";
import { getPluginApi, getRoutesApi } from "@real-router/core/api";

import {
  createDeepRouteTree,
  createFlatRoutes,
  createParamRoutes,
  createStressRouter,
} from "./helpers";

import type { Route } from "@real-router/core";

describe("S6: Route tree scaling", () => {
  it("S6.1: Flat 500 routes — buildPath + matchPath correct for every route", () => {
    const router = createStressRouter(500);

    router.start("/route0").catch(() => {});

    const pluginApi = getPluginApi(router);

    for (let i = 0; i < 500; i++) {
      const path = router.buildPath(`route${i}`);
      const match = pluginApi.matchPath(path);

      expect(match?.name).toBe(`route${i}`);
    }

    router.stop();
    router.dispose();
  });

  it("S6.2: Deep tree depth=6 x breadth=4 — navigate to deepest leaf, state correct", async () => {
    const routes = createDeepRouteTree(6, 4);
    const router = createRouter(routes, { defaultRoute: "level0_0" });

    await router.start("/level0_0");

    const leafName = "level0_0.level1_0.level2_0.level3_0.level4_0.level5_0";

    await router.navigate(leafName);

    expect(router.getState()?.name).toBe(leafName);

    router.stop();
    router.dispose();
  });

  it("S6.3: Wide 200 flat + Deep 5 levels x 4 children (~1564 routes) — buildPath/matchPath for all leaves", async () => {
    const flatRoutes = createFlatRoutes(200);
    const deepRoutes = createDeepRouteTree(5, 4);
    const router = createRouter([...flatRoutes, ...deepRoutes], {
      defaultRoute: "route0",
    });

    await router.start("/route0");

    const pluginApi = getPluginApi(router);

    for (let i = 0; i < 200; i++) {
      const path = router.buildPath(`route${i}`);
      const match = pluginApi.matchPath(path);

      expect(match?.name).toBe(`route${i}`);
    }

    const deepLeaves = [
      "level0_0.level1_0.level2_0.level3_0.level4_0",
      "level0_0.level1_0.level2_0.level3_0.level4_3",
      "level0_0.level1_0.level2_0.level3_3.level4_0",
      "level0_1.level1_0.level2_0.level3_0.level4_0",
      "level0_2.level1_1.level2_0.level3_0.level4_0",
      "level0_3.level1_0.level2_0.level3_0.level4_0",
    ];

    for (const leafName of deepLeaves) {
      const path = router.buildPath(leafName);
      const match = pluginApi.matchPath(path);

      expect(match?.name).toBe(leafName);
    }

    router.stop();
    router.dispose();
  });

  it("S6.4: 200 routes with /:param — matchPath returns correct params for all", async () => {
    const routes = createParamRoutes(200);
    const router = createRouter(routes, { defaultRoute: "routeP0" });

    await router.start("/routeP0/start");

    const pluginApi = getPluginApi(router);

    for (let i = 0; i < 200; i++) {
      const path = `/routeP${i}/value${i}`;
      const match = pluginApi.matchPath(path);

      expect(match?.name).toBe(`routeP${i}`);
      expect(match?.params).toStrictEqual(
        expect.objectContaining({ id: `value${i}` }),
      );
    }

    router.stop();
    router.dispose();
  });

  it("S6.5: Route replacement 100 cycles — state valid after each replace", async () => {
    const router = createStressRouter(10);

    await router.start("/route0");

    const routesApi = getRoutesApi(router);

    for (let i = 0; i < 100; i++) {
      const newRoutes = createFlatRoutes(10 + (i % 5));

      routesApi.replace(newRoutes);

      await router.navigate(`route${i % 5}`).catch(() => {});

      // The committed state must still resolve to a real route in the *new*
      // tree after the replace. The old `toBeDefined()` passed even if
      // state.name dangled at a route the replace had removed.
      const state = router.getState();

      expect(state && routesApi.has(state.name)).toBe(true);
    }

    router.stop();
    router.dispose();
  });

  describe("S6.6: a name or a URL taken twice in a batch of 5000", () => {
    /** What `add` answers a batch with `taken` buried in it, and what stays. */
    const addBuried = (
      taken: Route,
    ): { refusal: string | undefined; left: string[] } => {
      const router = createRouter([{ name: "home", path: "/" }]);
      const routesApi = getRoutesApi(router);
      const batch = createFlatRoutes(5000);
      let refusal: string | undefined;

      batch.splice(2500, 0, taken);

      try {
        routesApi.add(batch);
      } catch (error) {
        refusal = (error as Error).message;
      }

      const left = ["home", ...batch.map(({ name }) => name)].filter((name) =>
        routesApi.has(name),
      );

      router.dispose();

      return { refusal, left };
    };

    // ⚑ The exact message discriminates: a walk that stops short of the buried
    // route adds the batch instead.
    it("the name is refused, and nothing of the batch stays", () => {
      expect(addBuried({ name: "route0", path: "/elsewhere" })).toStrictEqual({
        refusal: '[router.addRoute] Duplicate route "route0" in batch',
        left: ["home"],
      });
    });

    it("the URL is refused, and nothing of the batch stays", () => {
      expect(addBuried({ name: "elsewhere", path: "/route0" })).toStrictEqual({
        refusal:
          '[router] Duplicate route path: routes "route0" and "elsewhere" resolve to the same URL, and only one of them would open. Give them distinct paths.',
        left: ["home"],
      });
    });
  });
});
