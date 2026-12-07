import { createRouter } from "@real-router/core";
import { getRoutesApi } from "@real-router/core/api";
import { describe, afterEach, it, expect, vi } from "vitest";

import { searchSchemaPlugin } from "@real-router/search-schema-plugin";

import {
  createMockSchema,
  passThroughSchema,
  failingSchema,
  asyncSchema,
} from "./test-utils";

import type { Router } from "@real-router/core";

let router: Router;

describe("Search schema plugin", () => {
  afterEach(() => {
    router.stop();
  });

  describe("Dev-time defaultSearch validation", () => {
    it("should console.warn when defaultSearch fails schema at usePlugin() time", () => {
      const consoleSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

      router = createRouter(
        [
          { name: "home", path: "/" },
          {
            name: "search",
            path: "/search?q&page",
            defaultSearch: { page: "not-a-number" },
            searchSchema: createMockSchema({
              validate: (value) => {
                const params = value as Record<string, unknown>;

                if (typeof params.page !== "number") {
                  return {
                    issues: [
                      { message: "page must be number", path: ["page"] },
                    ],
                  };
                }

                return { value: params };
              },
            }),
          },
        ],
        {
          defaultRoute: "home",
        },
      );

      router.usePlugin(searchSchemaPlugin({ mode: "development" }));

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("[search-schema-plugin]"),
        expect.anything(),
      );

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("defaultSearch does not pass searchSchema"),
        expect.anything(),
      );

      consoleSpy.mockRestore();
    });

    it("should not warn when defaultSearch passes schema", () => {
      const consoleSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

      router = createRouter(
        [
          { name: "home", path: "/" },
          {
            name: "search",
            path: "/search?q&page",
            defaultSearch: { page: 1 },
            searchSchema: passThroughSchema(),
          },
        ],
        {
          defaultRoute: "home",
        },
      );

      router.usePlugin(searchSchemaPlugin({ mode: "development" }));

      expect(consoleSpy).not.toHaveBeenCalled();

      consoleSpy.mockRestore();
    });

    it("should not warn for routes without defaultSearch", () => {
      const consoleSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

      router = createRouter(
        [
          { name: "home", path: "/" },
          {
            name: "search",
            path: "/search?q",
            searchSchema: failingSchema([{ message: "invalid", path: ["q"] }]),
          },
        ],
        {
          defaultRoute: "home",
        },
      );

      router.usePlugin(searchSchemaPlugin({ mode: "development" }));

      expect(consoleSpy).not.toHaveBeenCalled();

      consoleSpy.mockRestore();
    });

    it("should not warn for routes without schema", () => {
      const consoleSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

      router = createRouter(
        [
          { name: "home", path: "/" },
          {
            name: "search",
            path: "/search?q",
            defaultSearch: { q: "test" },
          },
        ],
        {
          defaultRoute: "home",
        },
      );

      router.usePlugin(searchSchemaPlugin({ mode: "development" }));

      expect(consoleSpy).not.toHaveBeenCalled();

      consoleSpy.mockRestore();
    });

    /**
     * Async schema asymmetry (by design):
     * - The dev-time check (usePlugin, then a TREE_CHANGED subscription) silently
     *   skips a Promise that resolves, because it cannot block router startup with
     *   an await. A rejected one is logged (standard-schema-result-2851.test.ts).
     * - Runtime forwardState throws TypeError on async schemas because forwardState
     *   is synchronous — a Promise return breaks the interceptor chain.
     *
     * See forwardState.test.ts "Async schema rejection" for the runtime counterpart.
     */
    it("should silently skip async schema during defaultSearch validation", () => {
      const consoleSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

      router = createRouter(
        [
          { name: "home", path: "/" },
          {
            name: "search",
            path: "/search?q",
            defaultSearch: { q: "test" },
            searchSchema: asyncSchema(),
          },
        ],
        {
          defaultRoute: "home",
        },
      );

      expect(() => {
        router.usePlugin(searchSchemaPlugin({ mode: "development" }));
      }).not.toThrow();

      expect(consoleSpy).not.toHaveBeenCalled();

      consoleSpy.mockRestore();
    });
  });

  describe("Dev-time validation skipped in production mode", () => {
    it("should not console.warn in production mode even with bad defaultSearch", () => {
      const consoleSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

      router = createRouter(
        [
          { name: "home", path: "/" },
          {
            name: "search",
            path: "/search?q&page",
            defaultSearch: { page: "not-a-number" },
            searchSchema: failingSchema([
              { message: "page must be number", path: ["page"] },
            ]),
          },
        ],
        {
          defaultRoute: "home",
        },
      );

      router.usePlugin(searchSchemaPlugin({ mode: "production" }));

      expect(consoleSpy).not.toHaveBeenCalled();

      consoleSpy.mockRestore();
    });
  });

  describe("Dynamic routes (add interceptor)", () => {
    it("should validate defaultSearch for dynamically added routes in dev mode", () => {
      const consoleSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

      router = createRouter([{ name: "home", path: "/" }], {
        defaultRoute: "home",
      });

      router.usePlugin(searchSchemaPlugin({ mode: "development" }));

      const routesApi = getRoutesApi(router);

      routesApi.add([
        {
          name: "dynamic",
          path: "/dynamic?q",
          defaultSearch: { q: "invalid" },
          searchSchema: failingSchema([
            { message: "q is invalid", path: ["q"] },
          ]),
        },
      ]);

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("[search-schema-plugin]"),
        expect.anything(),
      );

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("defaultSearch does not pass searchSchema"),
        expect.anything(),
      );

      consoleSpy.mockRestore();
    });

    it("should not validate dynamically added routes in production mode", () => {
      const consoleSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

      router = createRouter([{ name: "home", path: "/" }], {
        defaultRoute: "home",
      });

      router.usePlugin(searchSchemaPlugin({ mode: "production" }));

      const routesApi = getRoutesApi(router);

      routesApi.add([
        {
          name: "dynamic",
          path: "/dynamic?q",
          defaultSearch: { q: "invalid" },
          searchSchema: failingSchema([
            { message: "q is invalid", path: ["q"] },
          ]),
        },
      ]);

      expect(consoleSpy).not.toHaveBeenCalled();

      consoleSpy.mockRestore();
    });

    it("should validate the children of dynamically added routes, which the add event lists flat", () => {
      const consoleSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

      router = createRouter([{ name: "home", path: "/" }], {
        defaultRoute: "home",
      });

      router.usePlugin(searchSchemaPlugin({ mode: "development" }));

      const routesApi = getRoutesApi(router);

      routesApi.add([
        {
          name: "parent",
          path: "/parent",
          children: [
            {
              name: "child",
              path: "/child?q",
              defaultSearch: { q: "bad" },
              searchSchema: failingSchema([
                { message: "q is invalid", path: ["q"] },
              ]),
            },
          ],
        },
      ]);

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('Route "parent.child"'),
        expect.anything(),
      );

      consoleSpy.mockRestore();
    });
  });

  describe("Nested route tree defaultSearch validation", () => {
    it("should validate defaultSearch for nested routes in the tree", () => {
      const consoleSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

      router = createRouter(
        [
          { name: "home", path: "/" },
          {
            name: "parent",
            path: "/parent",
            children: [
              {
                name: "child",
                path: "/child?q",
                defaultSearch: { q: "bad" },
                searchSchema: failingSchema([
                  { message: "q is invalid", path: ["q"] },
                ]),
              },
            ],
          },
        ],
        {
          defaultRoute: "home",
        },
      );

      router.usePlugin(searchSchemaPlugin({ mode: "development" }));

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('Route "parent.child"'),
        expect.anything(),
      );

      consoleSpy.mockRestore();
    });
  });

  describe("Dynamic route with { parent } option", () => {
    it("should validate defaultSearch using full dotted name", () => {
      const consoleSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

      router = createRouter(
        [
          { name: "home", path: "/" },
          { name: "dashboard", path: "/dashboard" },
        ],
        { defaultRoute: "home" },
      );

      router.usePlugin(searchSchemaPlugin({ mode: "development" }));

      const routesApi = getRoutesApi(router);

      routesApi.add(
        [
          {
            name: "settings",
            path: "/settings?theme",
            defaultSearch: { theme: 123 },
            searchSchema: failingSchema([
              { message: "theme must be string", path: ["theme"] },
            ]),
          },
        ],
        { parent: "dashboard" },
      );

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('Route "dashboard.settings"'),
        expect.anything(),
      );

      consoleSpy.mockRestore();
    });
  });

  describe("Runtime mutations via TREE_CHANGED (update / replace / remove / clear)", () => {
    it("validates defaultSearch when update() changes them (dev mode)", () => {
      const consoleSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

      router = createRouter(
        [
          { name: "home", path: "/" },
          {
            name: "search",
            path: "/search?q",
            searchSchema: failingSchema([
              { message: "q is invalid", path: ["q"] },
            ]),
          },
        ],
        { defaultRoute: "home" },
      );

      router.usePlugin(searchSchemaPlugin({ mode: "development" }));

      getRoutesApi(router).update("search", { defaultSearch: { q: "bad" } });

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('Route "search"'),
        expect.anything(),
      );

      consoleSpy.mockRestore();
    });

    it("does not validate on a non-defaultSearch update (dev mode)", () => {
      const consoleSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

      router = createRouter(
        [
          { name: "home", path: "/" },
          { name: "other", path: "/other" },
          {
            name: "search",
            path: "/search?q",
            searchSchema: failingSchema([
              { message: "q is invalid", path: ["q"] },
            ]),
          },
        ],
        { defaultRoute: "home" },
      );

      router.usePlugin(searchSchemaPlugin({ mode: "development" }));

      getRoutesApi(router).update("search", { forwardTo: "other" });

      expect(consoleSpy).not.toHaveBeenCalled();

      consoleSpy.mockRestore();
    });

    it("validates the new route set after replace() (dev mode)", () => {
      const consoleSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

      router = createRouter([{ name: "home", path: "/" }], {
        defaultRoute: "home",
      });

      router.usePlugin(searchSchemaPlugin({ mode: "development" }));

      getRoutesApi(router).replace([
        { name: "home", path: "/" },
        {
          name: "results",
          path: "/results?q",
          defaultSearch: { q: "bad" },
          searchSchema: failingSchema([
            { message: "q is invalid", path: ["q"] },
          ]),
        },
      ]);

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('Route "results"'),
        expect.anything(),
      );

      consoleSpy.mockRestore();
    });

    it("does not validate route mutations in production mode", () => {
      const consoleSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

      router = createRouter([{ name: "home", path: "/" }], {
        defaultRoute: "home",
      });

      const unsubscribe = router.usePlugin(
        searchSchemaPlugin({ mode: "production" }),
      );

      getRoutesApi(router).replace([
        {
          name: "results",
          path: "/results?q",
          defaultSearch: { q: "bad" },
          searchSchema: failingSchema([
            { message: "q is invalid", path: ["q"] },
          ]),
        },
      ]);

      // Teardown exercises the production no-op unsubscribe path.
      unsubscribe();

      expect(consoleSpy).not.toHaveBeenCalled();

      consoleSpy.mockRestore();
    });

    it("does nothing on remove() and clear() (dev mode)", () => {
      const consoleSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

      router = createRouter(
        [
          { name: "home", path: "/" },
          {
            name: "search",
            path: "/search?q",
            searchSchema: passThroughSchema(),
          },
        ],
        { defaultRoute: "home" },
      );

      router.usePlugin(searchSchemaPlugin({ mode: "development" }));

      const routesApi = getRoutesApi(router);

      expect(() => {
        routesApi.remove("search");
        routesApi.clear();
      }).not.toThrow();

      expect(consoleSpy).not.toHaveBeenCalled();

      consoleSpy.mockRestore();
    });
  });
});
