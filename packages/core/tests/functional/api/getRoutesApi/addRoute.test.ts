import { describe, beforeEach, afterEach, it, expect, vi } from "vitest";

import { createRouter } from "@real-router/core";
import {
  getLifecycleApi,
  getPluginApi,
  getRoutesApi,
} from "@real-router/core/api";

import { createTestRouter } from "../../../helpers";

import type {
  GuardFnFactory,
  Params,
  Route,
  Router,
  RouterError,
} from "@real-router/core";
import type { LifecycleApi, RoutesApi } from "@real-router/core/api";

let router: Router;
let routesApi: RoutesApi;
let lifecycle: LifecycleApi;

describe("core/routes/addRoute", () => {
  beforeEach(async () => {
    router = createTestRouter();
    routesApi = getRoutesApi(router);
    lifecycle = getLifecycleApi(router);
    await router.start("/home");
  });

  afterEach(() => {
    router.stop();
  });

  it("should sort routes correctly on add", async () => {
    routesApi.add([{ name: "setting", path: "/setting" }]);

    const path = router.buildPath("setting");

    expect(path).toBe("/setting");
  });

  it("should sort routes correctly for batch add", async () => {
    routesApi.add([
      { name: "c", path: "/c" },
      { name: "a", path: "/a" },
      { name: "b", path: "/b" },
    ]);

    // Verify all routes are accessible (sorting is automatic)
    expect(getPluginApi(router).matchPath("/a")?.name).toBe("a");
    expect(getPluginApi(router).matchPath("/b")?.name).toBe("b");
    expect(getPluginApi(router).matchPath("/c")?.name).toBe("c");
  });

  it("should match routes after add and navigate", async () => {
    routesApi.add([{ name: "new-route", path: "/new" }]);

    // navigate works correctly
    await router.navigate("new-route");

    expect(router.getState()?.name).toBe("new-route");
  });

  it("should check isActiveRoute after add", async () => {
    routesApi.add([{ name: "check-route", path: "/check" }]);

    // Navigate to the route first
    await router.navigate("check-route");

    // isActiveRoute works correctly
    expect(router.isActiveRoute("check-route")).toBe(true);
  });

  it("should register canActivate function if defined on route", async () => {
    routesApi.add([
      {
        name: "secure",
        path: "/secure",
        canActivate: () => () => false, // blocking guard
      },
    ]);

    // Verify guard is registered by testing navigation behavior
    try {
      await router.navigate("secure");

      expect.fail("Should have thrown");
    } catch (error) {
      expect((error as RouterError).code).toBe("CANNOT_ACTIVATE");
    }
  });

  it("should register forwardTo and redirect during navigation", async () => {
    routesApi.add([
      {
        name: "old-route",
        path: "/old",
        forwardTo: "new-route",
      },
      {
        name: "new-route",
        path: "/new",
      },
    ]);

    // forwardState follows the forward rule and returns the resolved state
    const state = getPluginApi(router).forwardState("old-route", {});

    expect(state.name).toBe("new-route"); // Redirect happened
  });

  it("should register decodeParams and call it during matchPath", async () => {
    const decodeParams = vi.fn(({ params, search }) => ({
      params: { ...params, decoded: true },
      search,
    }));

    routesApi.add([
      {
        name: "item",
        path: "/item/:id",
        decodeParams,
      },
    ]);

    const state = getPluginApi(router).matchPath("/item/123");

    // Test behavior: decodeParams was called with both channels and transformed
    // the path channel.
    expect(decodeParams).toHaveBeenCalledWith({
      params: { id: "123" },
      search: {},
    });
    expect(state?.params).toStrictEqual({ id: "123", decoded: true });
  });

  it("should register encodeParams and call it during buildPath", async () => {
    const encodeParams = vi.fn(({ params, search }) => ({
      params: { ...params, encoded: true },
      search,
    }));

    routesApi.add([
      {
        name: "item",
        path: "/item/:id",
        encodeParams,
      },
    ]);

    router.buildPath("item", { id: "123" });

    // Test behavior: encodeParams was called with both channels
    expect(encodeParams).toHaveBeenCalledWith({
      params: { id: "123" },
      search: {},
    });
  });

  it("should use fallback params when decodeParams returns undefined (line 100)", async () => {
    const decodeParams = vi.fn(() => undefined as any);

    routesApi.add([
      {
        name: "decode-fallback",
        path: "/decode-fallback/:id",
        decodeParams,
      },
    ]);

    const state = getPluginApi(router).matchPath("/decode-fallback/123");

    expect(decodeParams).toHaveBeenCalledWith({
      params: { id: "123" },
      search: {},
    });
    // Falls back to input channels when decodeParams returns undefined
    expect(state?.params).toStrictEqual({ id: "123" });
  });

  it("should use fallback params when encodeParams returns undefined (line 105)", async () => {
    const encodeParams = vi.fn(() => undefined as any);

    routesApi.add([
      {
        name: "encode-fallback",
        path: "/encode-fallback/:id",
        encodeParams,
      },
    ]);

    const path = router.buildPath("encode-fallback", { id: "456" });

    expect(encodeParams).toHaveBeenCalledWith({
      params: { id: "456" },
      search: {},
    });
    // Falls back to input channels when encodeParams returns undefined
    expect(path).toBe("/encode-fallback/456");
  });

  it("should add route with valid children successfully", async () => {
    routesApi.add({
      name: "valid-section",
      path: "/valid-section",
      children: [
        { name: "page", path: "/page" },
        { name: "other", path: "/other" },
      ],
    });

    const path = router.buildPath("valid-section.page");

    expect(path).toBe("/valid-section/page");
  });

  describe("children handlers registration", () => {
    it("should register canActivate for children routes", async () => {
      routesApi.add({
        name: "parent",
        path: "/parent",
        children: [
          {
            name: "child",
            path: "/child",
            canActivate: () => () => false, // blocking guard
          },
        ],
      });

      // Verify guard is registered by testing navigation behavior
      try {
        await router.navigate("parent.child");

        expect.fail("Should have thrown");
      } catch (error) {
        expect((error as RouterError).code).toBe("CANNOT_ACTIVATE");
      }
    });

    it("should register canActivate for deeply nested children", async () => {
      routesApi.add({
        name: "level1",
        path: "/level1",
        children: [
          {
            name: "level2",
            path: "/level2",
            canActivate: () => () => false, // blocking guard
            children: [
              {
                name: "level3",
                path: "/level3",
                canActivate: () => () => true, // allowing guard
              },
            ],
          },
        ],
      });

      // level2 guard blocks navigation to level2
      try {
        await router.navigate("level1.level2");

        expect.fail("Should have thrown");
      } catch (error) {
        expect((error as RouterError).code).toBe("CANNOT_ACTIVATE");
      }

      // level2 guard also blocks navigation to level3 (parent guard runs first)
      try {
        await router.navigate("level1.level2.level3");

        expect.fail("Should have thrown");
      } catch (error) {
        expect((error as RouterError).code).toBe("CANNOT_ACTIVATE");
      }
    });

    it("should register forwardTo for children routes", async () => {
      routesApi.add({ name: "target", path: "/target" });

      routesApi.add({
        name: "container",
        path: "/container",
        children: [
          {
            name: "redirect",
            path: "/redirect",
            forwardTo: "target",
          },
        ],
      });

      // forwardState follows the forward rule for nested routes
      const state = getPluginApi(router).forwardState("container.redirect", {});

      expect(state.name).toBe("target");
    });

    it("should register decodeParams for children routes", async () => {
      const childDecoder = vi.fn(({ params, search }) => ({
        params: { ...params, childDecoded: true },
        search,
      }));

      routesApi.add({
        name: "api",
        path: "/api",
        children: [
          {
            name: "resource",
            path: "/resource/:id",
            decodeParams: childDecoder,
          },
        ],
      });

      const state = getPluginApi(router).matchPath("/api/resource/123");

      expect(childDecoder).toHaveBeenCalledWith({
        params: { id: "123" },
        search: {},
      });
      expect(state?.params).toStrictEqual({ id: "123", childDecoded: true });
    });

    it("should register encodeParams for children routes", async () => {
      const childEncoder = vi.fn(({ params, search }) => ({
        params: { ...params, childEncoded: true },
        search,
      }));

      routesApi.add({
        name: "api",
        path: "/api",
        children: [
          {
            name: "item",
            path: "/item/:id",
            encodeParams: childEncoder,
          },
        ],
      });

      router.buildPath("api.item", { id: "456" });

      expect(childEncoder).toHaveBeenCalledWith({
        params: { id: "456" },
        search: {},
      });
    });

    it("should register defaultParams for children routes", async () => {
      routesApi.add({
        name: "search",
        path: "/search",
        children: [
          {
            name: "results",
            path: "/results",
            defaultParams: { page: 1, limit: 10 },
          },
        ],
      });

      // Default params should be applied when creating state without params
      const state = getPluginApi(router).makeState("search.results");

      expect(state.params).toStrictEqual({ page: 1, limit: 10 });
    });

    it("should register all handlers for parent and children in same call", async () => {
      let parentGuardCalled = false;
      let childGuardCalled = false;

      routesApi.add({
        name: "wrapper",
        path: "/wrapper",
        canActivate: () => () => {
          parentGuardCalled = true;

          return true;
        },
        defaultParams: { parentParam: "value" },
        children: [
          {
            name: "inner",
            path: "/inner",
            canActivate: () => () => {
              childGuardCalled = true;

              return true;
            },
            defaultParams: { childParam: "value" },
          },
        ],
      });

      // Navigate to inner to trigger both guards
      await router.navigate("wrapper.inner");

      expect(parentGuardCalled).toBe(true);
      expect(childGuardCalled).toBe(true);

      // Default params should be applied when creating state without params
      // Note: makeState only applies the route's OWN defaultParams, not ancestors'
      const wrapperState = getPluginApi(router).makeState("wrapper");
      const innerState = getPluginApi(router).makeState("wrapper.inner");

      expect(wrapperState.params).toStrictEqual({ parentParam: "value" });
      expect(innerState.params).toStrictEqual({ childParam: "value" });
    });
  });

  describe("{ parent } option", () => {
    it("should add route with { parent } option when parent exists", () => {
      routesApi.add({ name: "products", path: "/products" });

      routesApi.add({ name: "detail", path: "/:id" }, { parent: "products" });

      expect(routesApi.has("products.detail")).toBe(true);
      expect(router.buildPath("products.detail", { id: "123" })).toBe(
        "/products/123",
      );
    });

    it("should add multiple routes with same { parent } in batch", () => {
      routesApi.add({ name: "dashboard", path: "/dashboard" });

      routesApi.add(
        [
          { name: "widgets", path: "/widgets" },
          { name: "charts", path: "/charts" },
        ],
        { parent: "dashboard" },
      );

      expect(routesApi.has("dashboard.widgets")).toBe(true);
      expect(routesApi.has("dashboard.charts")).toBe(true);
    });

    it("should support nested parent names (fullName) in { parent } option", () => {
      routesApi.add({
        name: "shop",
        path: "/shop",
        children: [{ name: "category", path: "/:category" }],
      });

      routesApi.add(
        { name: "items", path: "/items" },
        { parent: "shop.category" },
      );

      expect(routesApi.has("shop.category.items")).toBe(true);
      expect(
        router.buildPath("shop.category.items", { category: "books" }),
      ).toBe("/shop/books/items");
    });

    it("should correctly resolve navigation after adding route with { parent }", async () => {
      routesApi.add({ name: "products", path: "/products" });

      routesApi.add({ name: "detail", path: "/:id" }, { parent: "products" });

      const state = await router.navigate("products.detail", { id: "42" });

      expect(state.name).toBe("products.detail");
      expect(state.params.id).toBe("42");
      expect(state.path).toBe("/products/42");
    });

    it("should correctly build path after adding route with { parent }", () => {
      routesApi.add({ name: "api", path: "/api" });

      routesApi.add({ name: "v1", path: "/v1" }, { parent: "api" });

      const path = router.buildPath("api.v1");

      expect(path).toBe("/api/v1");
    });

    it("throws when { parent } is an empty string (treated as a missing parent)", () => {
      // Core asks for the parent whenever the option is passed, so an empty one
      // is a missing parent and not a top-level add.
      expect(() => {
        routesApi.add({ name: "detached", path: "/detached" }, { parent: "" });
      }).toThrow(/Parent route "" does not exist/);
      // The parent is asked before the names, a taken one too.
      expect(() => {
        routesApi.add({ name: "home", path: "/detached" }, { parent: "" });
      }).toThrow(/Parent route "" does not exist/);

      expect(routesApi.has("detached")).toBe(false);
      expect(getPluginApi(router).matchPath("/detached")).toBeUndefined();
    });
  });

  describe("encodeParams/decodeParams validation", () => {
    it("should accept valid function for decodeParams", async () => {
      expect(() => {
        routesApi.add({
          name: "valid-decoder",
          path: "/valid-decoder/:id",
          decodeParams: ({ params, search }) => ({
            params: { ...params, decoded: true },
            search,
          }),
        });
      }).not.toThrow();
    });

    it("should accept valid function for encodeParams", async () => {
      expect(() => {
        routesApi.add({
          name: "valid-encoder",
          path: "/valid-encoder/:id",
          encodeParams: ({ params, search }) => ({
            params: { ...params, encoded: true },
            search,
          }),
        });
      }).not.toThrow();
    });

    it("without validation plugin, async decodeParams does NOT throw", async () => {
      expect(() => {
        routesApi.add({
          name: "async-decoder",
          path: "/async-decoder/:id",
          decodeParams: (async (params: Params) => params) as any,
        });
      }).not.toThrow();
    });

    it("without validation plugin, async encodeParams does NOT throw", async () => {
      expect(() => {
        routesApi.add({
          name: "async-encoder",
          path: "/async-encoder/:id",
          encodeParams: (async (params: Params) => params) as any,
        });
      }).not.toThrow();
    });
  });

  describe("empty children handling", () => {
    it("should preserve empty children array in route object", async () => {
      const route = {
        name: "parent-with-empty-children",
        path: "/parent",
        children: [] as Route[],
      };

      routesApi.add(route);

      // Empty children should be preserved in the route object
      expect(route).toHaveProperty("children");
      expect(route.children).toStrictEqual([]);
      // But the route should work correctly
      expect(getPluginApi(router).matchPath("/parent")).toBeDefined();
    });

    it("should preserve empty children in nested routes", async () => {
      const nestedRoute = {
        name: "nested",
        path: "/nested",
        children: [] as Route[],
      };

      const route = {
        name: "root",
        path: "/root",
        children: [nestedRoute],
      };

      routesApi.add(route);

      // Empty children should be preserved
      expect(nestedRoute).toHaveProperty("children");
      expect(nestedRoute.children).toStrictEqual([]);
      // But routes should work correctly
      expect(getPluginApi(router).matchPath("/root/nested")).toBeDefined();
    });

    it("should preserve undefined children in route object", async () => {
      const route = {
        name: "no-children",
        path: "/no-children",
        children: undefined,
      } as any;

      routesApi.add(route);

      // undefined children should be preserved
      expect(route.children).toBeUndefined();
      // But route should work correctly
      expect(getPluginApi(router).matchPath("/no-children")).toBeDefined();
    });

    it("should work with frozen routes with empty children", async () => {
      const frozenRoute = Object.freeze({
        name: "frozen",
        path: "/frozen",
        children: [] as Route[],
      });

      // Should not throw when adding frozen route
      expect(() => {
        routesApi.add(frozenRoute);
      }).not.toThrow();

      // Route should work correctly
      expect(getPluginApi(router).matchPath("/frozen")).toBeDefined();
      // Original object unchanged
      expect(frozenRoute.children).toStrictEqual([]);
    });

    it("should keep non-empty children", async () => {
      const route = {
        name: "parent-ok",
        path: "/parent-ok",
        children: [{ name: "child", path: "/child" }],
      };

      routesApi.add(route);

      expect(route).toHaveProperty("children");
      expect(route.children).toHaveLength(1);
      expect(getPluginApi(router).matchPath("/parent-ok/child")).toBeDefined();
    });
  });

  describe("forwardTo chain resolution", () => {
    it("should resolve simple forwardTo chain (A → B → C)", async () => {
      routesApi.add([
        { name: "A", path: "/a", forwardTo: "B" },
        { name: "B", path: "/b", forwardTo: "C" },
        { name: "C", path: "/c" },
      ]);

      // forwardState should resolve the full chain to C
      const state = getPluginApi(router).forwardState("A", {});

      expect(state.name).toBe("C");
    });

    it("should handle route without forwardTo", async () => {
      routesApi.add({ name: "no-forward", path: "/no-forward" });

      const state = getPluginApi(router).forwardState("no-forward", {});

      expect(state.name).toBe("no-forward");
    });

    it("should detect circular forwardTo (A → B → A)", async () => {
      expect(() => {
        routesApi.add([
          { name: "A", path: "/a", forwardTo: "B" },
          { name: "B", path: "/b", forwardTo: "A" },
        ]);
      }).toThrow(/Circular forwardTo: A → B → A/);
    });

    it("should detect circular forwardTo (A → B → C → B)", async () => {
      expect(() => {
        routesApi.add([
          { name: "A", path: "/a", forwardTo: "B" },
          { name: "B", path: "/b", forwardTo: "C" },
          { name: "C", path: "/c", forwardTo: "B" },
        ]);
      }).toThrow(/Circular forwardTo: B → C → B/);
    });

    it("should detect self-referencing forwardTo (A → A)", async () => {
      expect(() => {
        routesApi.add({ name: "A", path: "/a", forwardTo: "A" });
      }).toThrow(/Circular forwardTo: A → A/);
    });

    it("should allow forwardTo if target exists in same batch", async () => {
      routesApi.add([
        { name: "redirect", path: "/redirect", forwardTo: "target" },
        { name: "target", path: "/target" },
      ]);

      const state = getPluginApi(router).forwardState("redirect", {});

      expect(state.name).toBe("target");
    });

    it("should allow forwardTo if target already exists", async () => {
      routesApi.add({ name: "existing", path: "/existing" });

      routesApi.add({
        name: "new-redirect",
        path: "/new",
        forwardTo: "existing",
      });

      const state = getPluginApi(router).forwardState("new-redirect", {});

      expect(state.name).toBe("existing");
    });

    it("should handle forwardTo after removeRoute target", async () => {
      routesApi.add([
        { name: "A", path: "/a", forwardTo: "B" },
        { name: "B", path: "/b" },
      ]);

      // A forwards to B
      expect(getPluginApi(router).forwardState("A", {}).name).toBe("B");

      // Removing B drops A's forward to it
      routesApi.remove("B");

      // forwardState should return A itself since B no longer exists
      expect(getPluginApi(router).forwardState("A", {}).name).toBe("A");
    });

    it("should resolve forwardTo chains correctly", async () => {
      routesApi.add([
        { name: "level1", path: "/1", forwardTo: "level2" },
        { name: "level2", path: "/2", forwardTo: "level3" },
        { name: "level3", path: "/3", forwardTo: "level4" },
        { name: "level4", path: "/4", forwardTo: "final" },
        { name: "final", path: "/final" },
      ]);

      // All levels should resolve to "final"
      expect(getPluginApi(router).forwardState("level1", {}).name).toBe(
        "final",
      );
      expect(getPluginApi(router).forwardState("level2", {}).name).toBe(
        "final",
      );
      expect(getPluginApi(router).forwardState("level3", {}).name).toBe(
        "final",
      );
      expect(getPluginApi(router).forwardState("level4", {}).name).toBe(
        "final",
      );
    });

    it("should handle very long chains without stack overflow", async () => {
      // Create a chain of 50 routes
      const routes: Route[] = [];

      for (let i = 1; i < 50; i++) {
        routes.push({
          name: `route${i}`,
          path: `/route${i}`,
          forwardTo: `route${i + 1}`,
        });
      }

      // Last route has no forwardTo
      routes.push({
        name: "route50",
        path: "/route50",
      });

      routesApi.add(routes);

      // First route should resolve to last route
      const state = getPluginApi(router).forwardState("route1", {});

      expect(state.name).toBe("route50");
    });

    it("should reject chain exceeding maximum depth", async () => {
      // Create a chain exceeding default maxDepth (100)
      const routes: Route[] = [];

      for (let i = 1; i < 101; i++) {
        routes.push({
          name: `deep${i}`,
          path: `/deep${i}`,
          forwardTo: `deep${i + 1}`,
        });
      }

      // Last route has no forwardTo
      routes.push({
        name: "deep101",
        path: "/deep101",
      });

      expect(() => {
        routesApi.add(routes);
      }).toThrow(/forwardTo chain exceeds maximum depth/);
    });

    it("should handle forwardTo with nested routes", async () => {
      routesApi.add([
        { name: "old", path: "/old", forwardTo: "new.page" },
        {
          name: "new",
          path: "/new",
          children: [{ name: "page", path: "/page" }],
        },
      ]);

      const state = getPluginApi(router).forwardState("old", {});

      expect(state.name).toBe("new.page");
    });

    it("should preserve params when forwarding", async () => {
      routesApi.add([
        { name: "redirect", path: "/redirect/:id", forwardTo: "target" },
        { name: "target", path: "/target/:id" },
      ]);

      const state = getPluginApi(router).forwardState("redirect", {
        id: "123",
      });

      expect(state.name).toStrictEqual("target");
      expect(state.params).toStrictEqual({ id: "123" });
    });

    it("should preserve splat params when forwarding", async () => {
      // First add target route with splat param to tree
      routesApi.add({ name: "newfiles", path: "/newfiles/*filepath" });

      // Then add source route with forwardTo - this triggers getRequiredParams on existing tree
      routesApi.add({
        name: "files",
        path: "/files/*filepath",
        forwardTo: "newfiles",
      });

      const state = getPluginApi(router).forwardState("files", {
        filepath: "docs/readme.md",
      });

      expect(state.name).toBe("newfiles");
      expect(state.params).toStrictEqual({ filepath: "docs/readme.md" });
    });

    it("should allow adding forwards dynamically via updateRoute()", async () => {
      routesApi.add([
        { name: "oldRoute", path: "/old" },
        { name: "newRoute", path: "/new" },
      ]);

      // Use updateRoute() API to dynamically add a redirect
      routesApi.update("oldRoute", { forwardTo: "newRoute" });

      // Verify behavior: forwardState should follow the new rule
      const state = getPluginApi(router).forwardState("oldRoute", {});

      expect(state.name).toBe("newRoute");
    });

    it("should warn when route has both forwardTo and canActivate", async () => {
      // Spy on console.warn
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

      routesApi.add([
        {
          name: "redirectWithGuard",
          path: "/redirect",
          forwardTo: "target",
          canActivate: () => () => true, // Factory returns middleware - will be ignored!
        },
        { name: "target", path: "/target" },
      ]);

      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining("forwardTo and canActivate"),
      );
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining("redirectWithGuard"),
      );
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('target route "target"'),
      );

      warnSpy.mockRestore();
    });

    it("should not warn when route has only forwardTo without canActivate", async () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

      routesApi.add([
        { name: "redirect", path: "/redirect", forwardTo: "target" },
        { name: "target", path: "/target" },
      ]);

      expect(warnSpy).not.toHaveBeenCalled();

      warnSpy.mockRestore();
    });
  });

  describe("Edge cases", () => {
    it("should handle empty batch addRoute([])", async () => {
      // Should not throw when adding empty array
      expect(() => {
        routesApi.add([]);
      }).not.toThrow();
    });

    it("should allow addRoute on stopped router", async () => {
      router.stop();

      // Should not throw
      expect(() => {
        routesApi.add({ name: "after-stop", path: "/after-stop" });
      }).not.toThrow();

      // Route should be registered
      await router.start("/home");

      expect(getPluginApi(router).matchPath("/after-stop")?.name).toBe(
        "after-stop",
      );
    });

    it("should handle child route with forwardTo to sibling", async () => {
      routesApi.add({
        name: "container",
        path: "/container",
        children: [
          {
            name: "sibling1",
            path: "/sibling1",
            forwardTo: "container.sibling2",
          },
          { name: "sibling2", path: "/sibling2" },
        ],
      });

      const state = getPluginApi(router).forwardState("container.sibling1", {});

      expect(state.name).toBe("container.sibling2");
    });

    it("should handle route with query parameters in path", async () => {
      routesApi.add({
        name: "search",
        path: "/search?q&page&sort",
      });

      const state = getPluginApi(router).matchPath(
        "/search?q=test&page=1&sort=asc",
      );

      expect(state?.name).toBe("search");
      expect(state?.search?.q).toBe("test");
      expect(state?.search?.page).toBe(1);
      expect(state?.search?.sort).toBe("asc");
    });

    it("should handle route with all options combined", async () => {
      const canActivate = vi.fn(() => () => true);
      const nestedCanActivate = vi.fn(() => () => true);
      const decodeParams = vi.fn(({ params, search }) => ({
        params: { ...params, decoded: true },
        search,
      }));
      const encodeParams = vi.fn(({ params, search }) => ({
        params: { ...params, encoded: true },
        search,
      }));

      routesApi.add({ name: "target", path: "/target/:id" });

      routesApi.add({
        name: "complete",
        path: "/complete/:id",
        canActivate,
        decodeParams,
        encodeParams,
        defaultParams: { id: "default" },
        forwardTo: "target",
        children: [
          {
            name: "nested",
            path: "/nested",
            canActivate: nestedCanActivate,
          },
        ],
      });

      // Verify canActivate registration by checking factory was called
      // (factory is invoked during registration to compile the guard)
      expect(canActivate).toHaveBeenCalled();
      expect(nestedCanActivate).toHaveBeenCalled();

      // Verify decodeParams works
      const matchedState = getPluginApi(router).matchPath("/complete/123");

      expect(decodeParams).toHaveBeenCalledWith({
        params: { id: "123" },
        search: {},
      });
      expect(matchedState?.params).toStrictEqual({ id: "123", decoded: true });

      // Verify encodeParams works
      router.buildPath("complete", { id: "456" });

      expect(encodeParams).toHaveBeenCalledWith({
        params: { id: "456" },
        search: {},
      });

      // Verify defaultParams works
      const defaultState = getPluginApi(router).makeState("complete");

      expect(defaultState.params).toStrictEqual({ id: "default" });

      // Verify forwardTo works
      const forwardedState = getPluginApi(router).forwardState("complete", {
        id: "789",
      });

      expect(forwardedState.name).toBe("target");
    });

    it("should handle adding route to deeply nested parent via { parent } option", async () => {
      routesApi.add({
        name: "level1",
        path: "/level1",
        children: [
          {
            name: "level2",
            path: "/level2",
            children: [
              {
                name: "level3",
                path: "/level3",
              },
            ],
          },
        ],
      });

      // Add a child to level3 via { parent } option with nested fullName
      routesApi.add(
        {
          name: "level4",
          path: "/level4",
        },
        { parent: "level1.level2.level3" },
      );

      expect(
        getPluginApi(router).matchPath("/level1/level2/level3/level4")?.name,
      ).toBe("level1.level2.level3.level4");
    });

    it("should handle route path with optional query params", async () => {
      routesApi.add({
        name: "docs",
        path: "/docs?section",
      });

      // With query param
      expect(getPluginApi(router).matchPath("/docs?section=intro")?.name).toBe(
        "docs",
      );
      expect(
        getPluginApi(router).matchPath("/docs?section=intro")?.search?.section,
      ).toBe("intro");

      // Without query param
      expect(getPluginApi(router).matchPath("/docs")?.name).toBe("docs");
    });

    it("should handle route path with splat/wildcard", async () => {
      routesApi.add({
        name: "files",
        path: "/files/*path",
      });

      const state = getPluginApi(router).matchPath("/files/docs/readme.md");

      expect(state?.name).toBe("files");
      expect(state?.params.path).toBe("docs/readme.md");
    });

    it("should handle multiple routes with same prefix", async () => {
      routesApi.add([
        { name: "products", path: "/products" },
        { name: "products-list", path: "/products/list" },
        { name: "products-detail", path: "/products/:id" },
      ]);

      expect(getPluginApi(router).matchPath("/products")?.name).toBe(
        "products",
      );
      expect(getPluginApi(router).matchPath("/products/list")?.name).toBe(
        "products-list",
      );
      expect(getPluginApi(router).matchPath("/products/123")?.name).toBe(
        "products-detail",
      );
    });

    it("should handle forwardTo chain added in multiple batches", async () => {
      routesApi.add({ name: "final", path: "/final" });
      routesApi.add({
        name: "middle",
        path: "/middle",
        forwardTo: "final",
      });
      routesApi.add({
        name: "start",
        path: "/start",
        forwardTo: "middle",
      });

      // Chain resolves correctly: start → middle → final
      expect(getPluginApi(router).forwardState("start", {}).name).toBe("final");
      expect(getPluginApi(router).forwardState("middle", {}).name).toBe(
        "final",
      );
    });
  });

  describe("path validation", () => {
    it("should allow path without whitespace", async () => {
      expect(() => {
        routesApi.add({ name: "clean", path: "/clean-path" });
      }).not.toThrow();
    });
  });

  describe("plain object validation", () => {
    it("should allow Object.create(null) route", async () => {
      const nullProtoRoute = Object.create(null) as Route;

      nullProtoRoute.name = "null-proto";
      nullProtoRoute.path = "/null-proto";

      expect(() => {
        routesApi.add(nullProtoRoute);
      }).not.toThrow();
    });

    it("should allow plain object route", async () => {
      expect(() => {
        routesApi.add({ name: "plain", path: "/plain" });
      }).not.toThrow();
    });
  });

  describe("array mutation protection", () => {
    it("should handle array copy for Proxy protection", async () => {
      const routes = [
        { name: "proxy-a", path: "/proxy-a" },
        { name: "proxy-b", path: "/proxy-b" },
      ];

      // Verify routes are added correctly even if original array is mutated after
      routesApi.add(routes);
      routes.push({ name: "proxy-c", path: "/proxy-c" });

      // Only first two routes should be added
      expect(getPluginApi(router).matchPath("/proxy-a")?.name).toBe("proxy-a");
      expect(getPluginApi(router).matchPath("/proxy-b")?.name).toBe("proxy-b");
      expect(getPluginApi(router).matchPath("/proxy-c")).toBeUndefined();
    });

    it("should protect against mutations between validation and registration", async () => {
      // Attack scenario: External code mutates original array between
      // validation phase and registration phase of addRoute
      //
      // Protection mechanism: [...addedRoutes] creates a snapshot,
      // so all phases work with the same frozen state

      const routes = [
        { name: "valid-a", path: "/valid-a" },
        { name: "valid-b", path: "/valid-b" },
      ];

      // Simulate external mutation after addRoute starts
      // In real attack, this could be async code or Proxy
      const originalPush = routes.push.bind(routes);

      routes.push = function (...items) {
        // This mutation happens, but copy was already made
        return originalPush(...items);
      };

      routesApi.add(routes);

      // Now mutate the original array
      routes.push({ name: "injected", path: "/injected" });

      // Only original routes should be in router
      expect(getPluginApi(router).matchPath("/valid-a")?.name).toBe("valid-a");
      expect(getPluginApi(router).matchPath("/valid-b")?.name).toBe("valid-b");
      expect(getPluginApi(router).matchPath("/injected")).toBeUndefined();

      // Original array was mutated but router is unaffected
      expect(routes).toHaveLength(3);
    });

    it("should isolate from array-like object mutations", async () => {
      // Verify that spread operator creates independent copy
      const routes = [{ name: "original", path: "/original" }];

      routesApi.add(routes);

      // Mutate original
      routes[0] = { name: "mutated", path: "/mutated" };
      routes.push({ name: "added", path: "/added" });

      // Router should have the original route (shallow copy protects array structure)
      // Note: shallow copy doesn't protect against object property mutations
      // but it does protect against array structure changes
      expect(getPluginApi(router).matchPath("/original")?.name).toBe(
        "original",
      );
      expect(getPluginApi(router).matchPath("/added")).toBeUndefined();
    });
  });

  describe("forwardTo function", () => {
    it("should register forwardTo callback and resolve dynamically", async () => {
      const routerWithDeps = createRouter(
        [
          {
            name: "dashboard",
            path: "/dashboard",
            forwardTo: (getDep) =>
              getDep("user").isAdmin ? "admin-dash" : "user-dash",
          },
          { name: "admin-dash", path: "/admin-dash" },
          { name: "user-dash", path: "/user-dash" },
        ],
        { defaultRoute: "admin-dash" },
        { user: { isAdmin: true } },
      );

      await routerWithDeps.start("").catch(() => {});

      const result = getPluginApi(routerWithDeps).forwardState("dashboard", {});

      expect(result.name).toBe("admin-dash");

      routerWithDeps.stop();
    });

    it("should reject async forwardTo callback (native async)", async () => {
      expect(() => {
        routesApi.add({
          name: "async-forward",
          path: "/async-forward",
          forwardTo: (async () => "target") as any,
        });
      }).toThrow(TypeError);

      expect(() => {
        routesApi.add({
          name: "async-forward",
          path: "/async-forward",
          forwardTo: (async () => "target") as any,
        });
      }).toThrow(/cannot be async/);
    });

    it("should reject async forwardTo callback (transpiled async with __awaiter)", async () => {
      // Simulate transpiled async function with __awaiter in toString()

      // eslint-disable-next-line @typescript-eslint/no-implied-eval
      const transpiledAsync = new Function(
        "return function() { return __awaiter(this, void 0, void 0, function*() { return 'target'; }); }",
      )();

      expect(() => {
        routesApi.add({
          name: "transpiled-async-forward",
          path: "/transpiled-async-forward",
          forwardTo: transpiledAsync,
        });
      }).toThrow(TypeError);

      expect(() => {
        routesApi.add({
          name: "transpiled-async-forward",
          path: "/transpiled-async-forward",
          forwardTo: transpiledAsync,
        });
      }).toThrow(/cannot be async/);
    });
  });

  describe("canDeactivate", () => {
    it("should add canDeactivate that blocks navigation", async () => {
      const guard = vi.fn().mockReturnValue(false);
      const guardFactory: GuardFnFactory = () => guard;

      routesApi.add({
        name: "editor",
        path: "/editor",
        canDeactivate: guardFactory,
      });

      // Navigate TO route (should succeed)
      await router.navigate("editor");

      expect(router.getState()?.name).toBe("editor");

      guard.mockClear();

      // Navigate AWAY from route (should fail)
      try {
        await router.navigate("home");

        expect.fail("Should have thrown");
      } catch (error) {
        expect((error as RouterError).code).toBe("CANNOT_DEACTIVATE");
        expect(guard).toHaveBeenCalled();
        expect(router.getState()?.name).toBe("editor"); // Still on editor
      }
    });

    it("should add canDeactivate that allows navigation", async () => {
      const guard = vi.fn().mockReturnValue(true);
      const guardFactory: GuardFnFactory = () => guard;

      routesApi.add({
        name: "form",
        path: "/form",
        canDeactivate: guardFactory,
      });

      // Navigate TO route
      await router.navigate("form");

      guard.mockClear();

      // Navigate AWAY from route (should succeed)
      await router.navigate("home");

      expect(guard).toHaveBeenCalled();
      expect(router.getState()?.name).toBe("home");
    });

    it("should fire canDeactivate for all nested levels in reverse order", async () => {
      const parentGuard = vi.fn().mockReturnValue(true);
      const childGuard = vi.fn().mockReturnValue(true);

      routesApi.add({
        name: "dashboard",
        path: "/dashboard",
        canDeactivate: () => parentGuard,
        children: [
          {
            name: "settings",
            path: "/settings",
            canDeactivate: () => childGuard,
          },
        ],
      });

      // Navigate to child
      await router.navigate("dashboard.settings");

      parentGuard.mockClear();
      childGuard.mockClear();

      // Navigate away - both guards should fire, child first
      await router.navigate("home");

      // Both guards were called
      expect(childGuard).toHaveBeenCalled();
      expect(parentGuard).toHaveBeenCalled();

      // Child guard called before parent (reverse order)
      const childCallOrder = childGuard.mock.invocationCallOrder[0];
      const parentCallOrder = parentGuard.mock.invocationCallOrder[0];

      expect(childCallOrder).toBeLessThan(parentCallOrder);
    });

    it("should allow addDeactivateGuard to overwrite route config canDeactivate", async () => {
      const guard1 = vi.fn().mockReturnValue(false);
      const guard2 = vi.fn().mockReturnValue(true);

      routesApi.add({
        name: "workspace",
        path: "/workspace",
        canDeactivate: () => guard1,
      });

      // Overwrite with addDeactivateGuard
      lifecycle.addDeactivateGuard("workspace", () => guard2);

      // Navigate to route
      await router.navigate("workspace");

      guard1.mockClear();
      guard2.mockClear();

      // Navigate away - guard2 should fire, guard1 should NOT
      await router.navigate("home");

      expect(guard2).toHaveBeenCalled();
      expect(guard1).not.toHaveBeenCalled();
    });

    it("should return canDeactivate from getRoute() after addRoute", async () => {
      const guardFactory: GuardFnFactory = () => () => true;

      routesApi.add({
        name: "account-settings",
        path: "/account-settings",
        canDeactivate: guardFactory,
      });

      const route = routesApi.get("account-settings");

      expect(route).toBeDefined();
      expect(route?.canDeactivate).toBe(guardFactory);
    });

    it("should register canDeactivate from constructor routes (pending flush)", async () => {
      const guard = vi.fn().mockReturnValue(false);
      const guardFactory: GuardFnFactory = () => guard;

      // Create router with canDeactivate in constructor
      const testRouter = createRouter([
        { name: "home", path: "/" },
        { name: "users", path: "/users" },
        {
          name: "document",
          path: "/document",
          canDeactivate: guardFactory,
        },
      ]);

      // Guards from constructor routes were already flushed at construction
      // (flushPendingGuards, the constructor's final step — #1331); start()
      // just activates the initial route.
      await testRouter.start("/");

      // Navigate to document
      await testRouter.navigate("document");

      guard.mockClear();

      // Navigate away - canDeactivate should fire (proves flush worked)
      try {
        await testRouter.navigate("home");

        expect.fail("Should have thrown");
      } catch (error) {
        expect((error as RouterError).code).toBe("CANNOT_DEACTIVATE");
        expect(guard).toHaveBeenCalled();
      }

      testRouter.stop();
    });

    it("should warn when route has both forwardTo and canDeactivate", async () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

      routesApi.add([
        {
          name: "old-page",
          path: "/old-page",
          forwardTo: "new-page",
          canDeactivate: () => () => true, // Will be ignored
        },
        { name: "new-page", path: "/new-page" },
      ]);

      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining("forwardTo and canDeactivate"),
      );
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("old-page"));

      warnSpy.mockRestore();
    });
  });

  // Prepare-then-commit atomicity (issue #698): without validation-plugin, a
  // failing add must throw BEFORE mutating the store — never leave a torn tree.
  describe("atomicity (issue #698)", () => {
    it("duplicate name vs existing route → throws, existing route unchanged", () => {
      expect(() => {
        routesApi.add({ name: "home", path: "/home-2" });
      }).toThrow(/already exists/);

      // The live "home" route is untouched (not silently overwritten).
      expect(router.buildPath("home")).toBe("/home");
      expect(getPluginApi(router).matchPath("/home")?.name).toBe("home");
      expect(getPluginApi(router).matchPath("/home-2")).toBeUndefined();
    });

    it("missing parent → clean error (not a TypeError), nothing added", () => {
      expect(() => {
        routesApi.add({ name: "orphan", path: "/orphan" }, { parent: "nope" });
      }).toThrow(/Parent route "nope" does not exist/);

      expect(routesApi.has("orphan")).toBe(false);
      // Existing tree intact.
      expect(router.buildPath("home")).toBe("/home");
    });

    it("a missing parent is refused before a name the batch repeats under it", () => {
      // The other refusal would print `nope.twin`, a name no route can have.
      expect(() => {
        routesApi.add(
          [
            { name: "twin", path: "/twin" },
            { name: "twin", path: "/twin-2" },
          ],
          { parent: "nope" },
        );
      }).toThrow('[router.addRoute] Parent route "nope" does not exist');
    });

    it("circular forwardTo batch → throws, no route from the batch is added", () => {
      expect(() => {
        routesApi.add([
          { name: "cycA", path: "/cyc-a", forwardTo: "cycB" },
          { name: "cycB", path: "/cyc-b", forwardTo: "cycA" },
        ]);
      }).toThrow(/Circular forwardTo/);

      expect(routesApi.has("cycA")).toBe(false);
      expect(routesApi.has("cycB")).toBe(false);
      // Existing routes still usable.
      expect(router.buildPath("home")).toBe("/home");
    });

    it("invalid constraint → throws, store not dirtied (subsequent add works)", () => {
      expect(() => {
        routesApi.add({ name: "bad", path: "/:id<[>" });
      }).toThrow();

      expect(routesApi.has("bad")).toBe(false);
      // definitions were not left in a torn state — a later valid add succeeds.
      expect(() => {
        routesApi.add({ name: "good-after-bad", path: "/good-after-bad" });
      }).not.toThrow();
      expect(routesApi.has("good-after-bad")).toBe(true);
      expect(router.buildPath("home")).toBe("/home");
    });
  });

  // add() has no isTransitioning() guard (unlike clear/replace which no-op, and
  // remove which warns) — adding mid-navigation is intentional and benign: the
  // in-flight transition already resolved its target and is not corrupted.
  describe("during active navigation", () => {
    it("is allowed mid-async-navigation and does not disturb the in-flight nav", async () => {
      const navRouter = createRouter([
        { name: "home", path: "/home" },
        {
          name: "slow",
          path: "/slow",
          canActivate: () => () =>
            new Promise<boolean>((resolve) => {
              setTimeout(() => {
                resolve(true);
              }, 20);
            }),
        },
      ]);
      const navApi = getRoutesApi(navRouter);

      await navRouter.start("/home");

      const navPromise = navRouter.navigate("slow"); // async guard → in-flight

      let addThrew = false;

      try {
        navApi.add({ name: "injected", path: "/injected" });
      } catch {
        addThrew = true;
      }

      const finalState = await navPromise;

      expect(addThrew).toBe(false);
      expect(finalState.name).toBe("slow"); // in-flight nav reached its target
      expect(navApi.has("injected")).toBe(true); // new route available afterward

      navRouter.stop();
    });

    it("called reentrantly from a canActivate guard is benign — nav completes, route added", async () => {
      const navRouter = createRouter([
        { name: "home", path: "/home" },
        {
          name: "target",
          path: "/target",
          canActivate: (r) => () => {
            getRoutesApi(r).add({ name: "from-guard", path: "/from-guard" });

            return true;
          },
        },
      ]);
      const navApi = getRoutesApi(navRouter);

      await navRouter.start("/home");

      const finalState = await navRouter.navigate("target");

      expect(finalState.name).toBe("target"); // nav completed despite reentrant add
      expect(navApi.has("from-guard")).toBe(true); // route added from the guard

      navRouter.stop();
    });

    // #1204: add() during the STARTING window — inside an async start
    // interceptor, before next(). isTransitioning() spans only
    // TRANSITION_STARTED/LEAVE_APPROVED, so the STARTING phase has NO route-CRUD
    // gate: add() proceeds (as it does everywhere — add is ungated) and the
    // in-flight start(path) resolves into the just-registered route. This pins
    // browser-plugin-style lazy registration: a plugin can add a route in its
    // own start interceptor and have the initial start(path) land on it.
    it("proceeds mid-STARTING (async start interceptor) — start() lands in the lazily-added route", async () => {
      const lazyRouter = createRouter([{ name: "home", path: "/home" }], {
        allowNotFound: false, // a miss REJECTS, so resolving to 'lazy' is load-bearing
      });
      const lazyApi = getRoutesApi(lazyRouter);
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

      getPluginApi(lazyRouter).addInterceptor("start", async (next, path) => {
        lazyApi.add({ name: "lazy", path: "/lazy" }); // FSM is STARTING here

        return next(path);
      });

      const state = await lazyRouter.start("/lazy");

      expect(state.name).toBe("lazy"); // start resolved into the just-added route
      expect(lazyApi.has("lazy")).toBe(true);
      // add mid-STARTING is NOT a logged no-op (unlike clear/replace mid-navigation)
      expect(errorSpy).not.toHaveBeenCalled();

      errorSpy.mockRestore();
      lazyRouter.dispose();
    });
  });

  // A guard factory that throws on compile now surfaces during the PRE-SWAP
  // compile in adoptRouteArtifacts (#956): pending guards are compiled before
  // the tree/config swap, so a throwing factory aborts add()/replace() with the
  // store untouched — full prepare-then-commit atomicity (issue #698).
  describe("guard factory that throws on compile", () => {
    it("propagates the factory error out of add() and leaves the store untouched (#956)", () => {
      const router = createTestRouter();
      const api = getRoutesApi(router);

      const boom: GuardFnFactory = () => {
        throw new Error("guard factory boom");
      };

      expect(() => {
        api.add({ name: "boomRoute", path: "/boom", canActivate: boom });
      }).toThrow("guard factory boom");

      // ATOMIC (#956): guard factories are compiled BEFORE the tree swap, so a
      // throwing factory aborts add() with the route NOT in the tree. (Before
      // #956 the swap ran first and the route leaked in despite the throw.)
      expect(api.has("boomRoute")).toBe(false);

      router.dispose();
    });

    it("is atomic across a multi-route batch and preserves unrelated external guards (#956)", () => {
      // Pre-existing EXTERNAL guard on a route NOT in the failing batch.
      lifecycle.addActivateGuard("users", () => () => false);

      expect(router.canNavigateTo("users")).toBe(false);

      const boom: GuardFnFactory = () => {
        throw new Error("guard factory boom");
      };

      expect(() => {
        routesApi.add([
          { name: "alpha", path: "/alpha" }, // valid, no guard
          { name: "beta", path: "/beta", canActivate: boom }, // throws on compile
        ]);
      }).toThrow("guard factory boom");

      // NEITHER route from the batch landed — the whole add is rolled back.
      expect(routesApi.has("alpha")).toBe(false);
      expect(routesApi.has("beta")).toBe(false);

      // The unrelated external guard is untouched.
      expect(router.canNavigateTo("users")).toBe(false);
    });
  });

  describe("guard origin on add", () => {
    it("external guard survives an unrelated add()", () => {
      routesApi.add({ name: "secure", path: "/secure" });
      lifecycle.addActivateGuard("secure", () => () => false); // external guard

      expect(router.canNavigateTo("secure")).toBe(false);

      routesApi.add({ name: "unrelated", path: "/unrelated" });

      expect(router.canNavigateTo("secure")).toBe(false); // guard untouched by add
    });

    it("add({ canActivate }) registers a DEFINITION guard — replace() clears it", () => {
      routesApi.add({
        name: "sec",
        path: "/sec",
        canActivate: () => () => false,
      });

      expect(router.canNavigateTo("sec")).toBe(false); // config guard blocks

      // replace() clears definition-sourced guards (an external guard would survive).
      routesApi.replace([
        { name: "home", path: "/home" },
        { name: "sec", path: "/sec" }, // re-added without the guard
      ]);

      expect(router.canNavigateTo("sec")).toBe(true); // definition guard cleared
    });
  });
});
