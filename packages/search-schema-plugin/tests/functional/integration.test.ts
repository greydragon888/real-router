import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import { describe, afterEach, it, expect, vi } from "vitest";

import { searchSchemaPlugin } from "@real-router/search-schema-plugin";

import {
  createMockSchema,
  failingSchema,
  passThroughSchema,
  searchSchema,
  schemaWithDefaults,
} from "./test-utils";

import type { StandardSchemaV1Issue } from "./test-utils";
import type { Router } from "@real-router/core";

let router: Router;

describe("Search schema plugin", () => {
  afterEach(() => {
    router.stop();
  });

  describe("Teardown", () => {
    it("should remove interceptors on unsubscribe", async () => {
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

      const consoleSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});

      const unsubscribe = router.usePlugin(
        searchSchemaPlugin({ mode: "development" }),
      );

      await router.start("/");

      await router.navigate("search", {}, { q: "test" });

      expect(consoleSpy).toHaveBeenCalledTimes(1);

      consoleSpy.mockClear();

      unsubscribe();

      await router.navigate("home");
      await router.navigate("search", {}, { q: "test2" });

      expect(consoleSpy).not.toHaveBeenCalled();

      consoleSpy.mockRestore();
    });

    it("should allow re-registration after teardown", async () => {
      router = createRouter(
        [
          { name: "home", path: "/" },
          {
            name: "search",
            path: "/search?q",
            searchSchema: passThroughSchema(),
          },
        ],
        {
          defaultRoute: "home",
        },
      );

      const unsubscribe1 = router.usePlugin(
        searchSchemaPlugin({ mode: "development" }),
      );

      unsubscribe1();

      expect(() => {
        router.usePlugin(searchSchemaPlugin({ mode: "production" }));
      }).not.toThrow();
    });
  });

  describe("LIFO ordering (interceptor composition)", () => {
    it("should validate AFTER earlier interceptors inject params (LIFO order)", async () => {
      router = createRouter(
        [
          { name: "home", path: "/" },
          {
            name: "search",
            path: "/search?q&lang",
            searchSchema: createMockSchema({
              validate: (value) => {
                const params = value as Record<string, unknown>;

                if (!params.lang) {
                  return {
                    issues: [{ message: "lang is required", path: ["lang"] }],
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

      const pluginApi = getPluginApi(router);

      pluginApi.addInterceptor(
        "forwardState",
        (next, routeName, params, search) => {
          // Injects into the SEARCH channel and forwards the caller's `search`
          // through — that is what `persistent-params` does since #1563, and a
          // 2-arg passthrough would silently drop the caller's query bag.
          const result = next(routeName, params, search);

          return { ...result, search: { ...result.search, lang: "en" } };
        },
      );

      router.usePlugin(searchSchemaPlugin({ mode: "development" }));
      await router.start("/");

      const consoleSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});

      await router.navigate("search", {}, { q: "hello" });

      const state = router.getState();

      expect(state?.search).toMatchObject({ q: "hello", lang: "en" });

      expect(consoleSpy).not.toHaveBeenCalled();

      consoleSpy.mockRestore();
    });

    // Composition-order lock (#801). A raw `forwardState` interceptor stands in
    // for persistent-params-plugin (same "inject on top of next()" shape), so the
    // lock stays inside this package with no cross-plugin dependency. It pins the
    // strip-vs-leak asymmetry the CLAUDE.md "Composition order" section and the
    // wiki's "Interaction with Other Plugins" describe: an INVALID value injected
    // by an EARLIER interceptor (schema outermost → recommended order) is
    // stripped; one injected by a LATER interceptor (schema innermost →
    // alternative order) leaks past validation.
    it("STRIPS an invalid value injected by an EARLIER interceptor (schema outermost — recommended)", async () => {
      router = createRouter(
        [
          { name: "home", path: "/" },
          {
            name: "search",
            path: "/search?q&page",
            searchSchema: searchSchema(),
          },
        ],
        { defaultRoute: "home" },
      );

      const pluginApi = getPluginApi(router);

      // Injector registered FIRST → search-schema (registered second) is outermost.
      pluginApi.addInterceptor(
        "forwardState",
        (next, routeName, params, search) => {
          // Injects into the SEARCH channel and forwards the caller's `search`
          // through — that is what `persistent-params` does since #1563, and a
          // 2-arg passthrough would silently drop the caller's query bag.
          const result = next(routeName, params, search);

          return {
            ...result,
            search: { ...result.search, page: "INVALID-INJECTED" },
          };
        },
      );
      router.usePlugin(searchSchemaPlugin({ mode: "production" }));
      await router.start("/");

      await router.navigate("search", {}, { q: "hello" });

      // schema (outermost) validated the injected page (a string, not a number) → stripped.
      expect(router.getState()?.search.page).toBeUndefined();
      expect(router.getState()?.search.q).toBe("hello");
    });

    it("REFUSES an invalid value injected by a LATER interceptor (the leak is closed)", async () => {
      router = createRouter(
        [
          { name: "home", path: "/" },
          {
            name: "search",
            path: "/search?q&page",
            searchSchema: searchSchema(),
          },
        ],
        { defaultRoute: "home" },
      );

      const pluginApi = getPluginApi(router);

      // search-schema registered FIRST → the injector (registered second) is outermost.
      router.usePlugin(searchSchemaPlugin({ mode: "production" }));
      pluginApi.addInterceptor("forwardState", (next, routeName, params) => {
        const result = next(routeName, params);

        return {
          ...result,
          params: { ...result.params, page: "INVALID-INJECTED" },
        };
      });
      await router.start("/");

      // The injector (outermost) adds `page` AFTER the schema ran, so the value
      // never faced validation. It used to reach `state.search` anyway: the
      // `forwardState` seam moved a declared `?page` out of the params bag into
      // the query channel, laundering an unvalidated value into the very channel
      // the schema owns — a leak this suite documented rather than fixed.
      //
      // The seam refuses the mis-channelled bag now, so the composition hazard
      // is structurally gone: an interceptor that wants to write the query
      // channel has to write `search`, where the schema can see it.
      await expect(
        router.navigate("search", {}, { q: "hello" }),
      ).rejects.toThrow(/"search" declares `page` as a query param/);

      expect(router.getState()?.name).toBe("home");
    });
  });

  describe("buildPath with schema validation", () => {
    it("should validate params on buildPath calls", async () => {
      router = createRouter(
        [
          { name: "home", path: "/" },
          {
            name: "search",
            path: "/search?q&page&sort",
            defaultSearch: { page: 1, sort: "asc" },
            searchSchema: schemaWithDefaults(),
          },
        ],
        {
          defaultRoute: "home",
          queryParams: { numberFormat: "auto" },
        },
      );

      router.usePlugin(
        searchSchemaPlugin({ mode: "development", strict: false }),
      );
      await router.start("/");

      const path = router.buildPath(
        "search",
        {},
        {
          q: "test",
          page: 5,
          sort: "desc",
        },
      );

      expect(path).toContain("q=test");
      expect(path).toContain("page=5");
      expect(path).toContain("sort=desc");
    });
  });

  describe("URL → State direction", () => {
    // RFC-4 M2 (#1548): under the params/search split the matched query arrives
    // on `state.search`, validated through the forwardState(+search) contract
    // (§2.3, B1.5) — matchPath threads `matchResult.search` through forwardState,
    // marking the URL→State path, so this plugin's interceptor validates the
    // query channel there (not just on the navigate→State path).
    it("should validate params from URL on router.start()", async () => {
      const consoleSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});

      router = createRouter(
        [
          { name: "home", path: "/" },
          {
            name: "search",
            path: "/search?q&page",
            defaultSearch: { page: 1 },
            searchSchema: searchSchema(),
          },
        ],
        {
          defaultRoute: "home",
          queryParams: { numberFormat: "auto" },
        },
      );

      router.usePlugin(searchSchemaPlugin({ mode: "development" }));
      await router.start("/search?q=hello&page=abc");

      const state = router.getState();

      expect(state?.name).toBe("search");
      expect(state?.search.q).toBe("hello");
      expect(state?.search.page).toBe(1);
      // Anti-masking: the recovered query default must also surface in the URL,
      // so the search and path channels agree (RFC-4 M2 / #1548).
      expect(state?.path).toBe("/search?q=hello&page=1");
      expect(consoleSpy).toHaveBeenCalled();

      consoleSpy.mockRestore();
    });
  });

  describe("forwardTo + searchSchema", () => {
    it("should validate target route schema when forwarded", async () => {
      router = createRouter(
        [
          { name: "home", path: "/" },
          {
            name: "old-search",
            path: "/old-search",
            forwardTo: "search",
          },
          {
            name: "search",
            path: "/search?q&page",
            defaultSearch: { page: 1 },
            searchSchema: schemaWithDefaults(),
          },
        ],
        {
          defaultRoute: "home",
          queryParams: { numberFormat: "auto" },
        },
      );

      router.usePlugin(searchSchemaPlugin({ mode: "production" }));
      await router.start("/");

      await router.navigate("old-search");

      const state = router.getState();

      expect(state?.name).toBe("search");
      // The query-declared default lands in the search channel (#1549).
      expect(state?.search.page).toBe(1);
    });
  });

  describe("strict: true + validation failure", () => {
    it("should use error recovery (not strict output) when validation fails", async () => {
      router = createRouter(
        [
          { name: "home", path: "/" },
          {
            name: "search",
            path: "/search?q&page",
            defaultSearch: { page: 1 },
            searchSchema: failingSchema([
              { message: "page is bad", path: ["page"] },
            ]),
          },
        ],
        {
          defaultRoute: "home",
          queryParams: { numberFormat: "auto" },
        },
      );

      const consoleSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});

      router.usePlugin(
        searchSchemaPlugin({ mode: "development", strict: true }),
      );
      await router.start("/");

      await router.navigate("search", {}, { q: "hello", page: "bad" });

      const state = router.getState();

      expect(state?.search.q).toBe("hello");
      expect(state?.search.page).toBe(1);

      consoleSpy.mockRestore();
    });
  });

  describe("buildPath runs the schema, like every other door (#2087)", () => {
    it("refuses an invalid value on the href, not only on the click", async () => {
      router = createRouter(
        [
          { name: "home", path: "/" },
          {
            name: "search",
            path: "/search?q&page",
            defaultSearch: { page: 1 },
            searchSchema: failingSchema([
              { message: "page invalid", path: ["page"] },
            ]),
          },
        ],
        {
          defaultRoute: "home",
          queryParams: { numberFormat: "auto" },
        },
      );

      router.usePlugin(searchSchemaPlugin({ mode: "production" }));
      await router.start("/");

      const intent = { q: "hello", page: "bad" };
      const path = router.buildPath("search", {}, intent);

      // The rejected value does not reach the href either: the route default
      // fills the slot the schema emptied, exactly as it does on navigate.
      expect(path).toBe("/search?q=hello&page=1");

      const committed = await router.navigate("search", {}, intent);

      expect(path).toBe(committed.path);
    });
  });

  describe("Empty issues array", () => {
    it("should trigger error handler but strip nothing", async () => {
      const consoleSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});

      router = createRouter(
        [
          { name: "home", path: "/" },
          {
            name: "search",
            path: "/search?q",
            defaultSearch: { q: "default" },
            searchSchema: failingSchema([]),
          },
        ],
        { defaultRoute: "home" },
      );

      router.usePlugin(searchSchemaPlugin({ mode: "development" }));
      await router.start("/");

      await router.navigate("search", {}, { q: "hello" });

      const state = router.getState();

      expect(state?.search.q).toBe("hello");
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('[search-schema-plugin] Route "search"'),
        expect.anything(),
      );

      consoleSpy.mockRestore();
    });
  });

  // Documented contract boundary for #802. The plugin gates invalid user INPUT
  // (see the stripping tests above); `defaultSearch` is trusted config injected
  // by core BELOW the interceptor seam the plugin hooks, so an invalid default
  // reaches state and the URL at runtime. These tests PIN that documented
  // limitation deliberately — a tripwire: if core ever starts stripping invalid
  // defaults (e.g. a single-merge-point refactor), they fail and flag that the
  // wiki / CLAUDE contract must be revisited.
  describe("Documented limitation: invalid defaultSearch reaches state (#802)", () => {
    /** `page` must be a positive number when present; no defaults, no coercion. */
    function positivePageSchema() {
      return createMockSchema({
        validate: (value) => {
          const params = value as Record<string, unknown>;

          if (
            "page" in params &&
            !(typeof params.page === "number" && params.page > 0)
          ) {
            return {
              issues: [{ message: "page must be positive", path: ["page"] }],
            };
          }

          return { value: params };
        },
      });
    }

    it("guarantee HOLDS for user input: invalid input is stripped, nothing revives it", async () => {
      router = createRouter(
        [
          { name: "home", path: "/" },
          {
            name: "clean",
            path: "/clean?page",
            searchSchema: positivePageSchema(),
          },
        ],
        { defaultRoute: "home" },
      );
      router.usePlugin(searchSchemaPlugin({ mode: "production" }));
      await router.start("/");

      await router.navigate("clean", {}, { page: -3 });

      expect(router.getState()?.search).toStrictEqual({});
    });

    it("limitation: an invalid defaultSearch value reaches state.search AND state.path (mode: production)", async () => {
      router = createRouter(
        [
          { name: "home", path: "/" },
          {
            name: "bad",
            path: "/bad?page",
            defaultSearch: { page: -5 },
            searchSchema: positivePageSchema(),
          },
        ],
        { defaultRoute: "home" },
      );
      router.usePlugin(searchSchemaPlugin({ mode: "production" }));
      await router.start("/");

      // No input supplied by the caller — the invalid default is injected by
      // core. Since #1549 the query-declared default lands in state.search
      // (previously state.params); it still bypasses schema validation.
      await router.navigate("bad");

      const state = router.getState();

      expect(state?.search).toStrictEqual({ page: -5 });
      expect(state?.params).toStrictEqual({});
      expect(state?.path).toBe("/bad?page=-5");
    });
  });

  // The regression the whole `defaultSearch` work chased. On the URL→State path
  // (`start(url)` / matchPath) invalid query is stripped and RECOVERED from
  // `defaultSearch` — and the committed `state.path` MUST show the RECOVERED
  // value, not the raw invalid one. The bug: `state.search` was recovered while
  // `state.path` was rebuilt from the RAW matched query → the two channels
  // diverged. Recovery unit tests asserting ONLY `state.search` could not see
  // it; the e2e (which asserts the URL) did. This locks BOTH channels together
  // on the recovery path — an anti-remask tripwire. (Reverting the matchPath
  // rebuild to feed the raw query fails this on `state.path`, not `state.search`.)
  describe("URL→State recovery keeps state.path in step with recovered state.search (#1548)", () => {
    function guardSchema() {
      return createMockSchema({
        validate: (value) => {
          const p = value as Record<string, unknown>;
          const issues: StandardSchemaV1Issue[] = [];

          if ("page" in p && !(typeof p.page === "number" && p.page > 0)) {
            issues.push({ message: "page must be positive", path: ["page"] });
          }

          if ("sort" in p && p.sort !== "name" && p.sort !== "date") {
            issues.push({ message: "sort invalid", path: ["sort"] });
          }

          return issues.length > 0 ? { issues } : { value: p };
        },
      });
    }

    it("start(url) with invalid query: state.search AND state.path show the recovered defaults", async () => {
      router = createRouter(
        [
          { name: "home", path: "/" },
          {
            name: "products",
            path: "/products?page&sort",
            defaultSearch: { page: 1, sort: "name" },
            searchSchema: guardSchema(),
          },
        ],
        { defaultRoute: "home", queryParams: { numberFormat: "auto" } },
      );
      router.usePlugin(searchSchemaPlugin({ mode: "production" }));

      // URL→State: both query values are invalid → stripped → recovered from
      // defaultSearch. `page=-1` parses to the number -1 (numberFormat auto),
      // failing `> 0`; `sort=invalid` is not in the allowed set.
      await router.start("/products?page=-1&sort=invalid");

      const state = router.getState();

      expect(state?.name).toBe("products");
      // Recovered query channel.
      expect(state?.search).toStrictEqual({ page: 1, sort: "name" });
      expect(state?.params).toStrictEqual({});
      // ANTI-REMASK: the committed URL shows the RECOVERED values, never the raw
      // `page=-1&sort=invalid` — the assertion the masked recovery tests lacked.
      expect(state?.path).toBe("/products?page=1&sort=name");
    });
  });
});
