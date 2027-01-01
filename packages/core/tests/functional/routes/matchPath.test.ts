import { describe, beforeEach, afterEach, it, expect } from "vitest";

import { constants, createRouter } from "@real-router/core";
import { getPluginApi, getRoutesApi } from "@real-router/core/api";

import { getInternals } from "../../../src/internals";
import { createTestRouter } from "../../helpers";

import type { Params, Route, Router, State } from "@real-router/core";
import type { RoutesApi } from "@real-router/core/api";

interface TypedParams extends Params {
  id: string;
}

let router: Router;
let routesApi: RoutesApi;

/** Both values of `rewritePathOnMatch`. */
const REWRITES = [true, false];

describe("core/routes/routePath/matchPath", () => {
  beforeEach(async () => {
    router = createTestRouter();
    routesApi = getRoutesApi(router);
    await router.start("/home");
  });

  afterEach(() => {
    router.stop();
  });

  describe("rootNode", () => {
    it("should resolve rootNode paths correctly", () => {
      const state = getPluginApi(router).matchPath("/home");

      expect(state?.name).toBe("home");
    });
  });

  it("should accept empty string (matches root route)", () => {
    // Empty string is a valid string input, matches "/" (root)
    expect(() => getPluginApi(router).matchPath("")).not.toThrow();
    // Empty string matches index route (path: "/")
    expect(getPluginApi(router).matchPath("")?.name).toBe("index");
  });

  describe("matchPath", () => {
    it("should return state for matched path", () => {
      const state = getPluginApi(router).matchPath("/home");

      expect(state?.name).toBe("home");
    });

    it("should return undefined for unmatched path", () => {
      const state = getPluginApi(router).matchPath("/unknown");

      expect(state).toBeUndefined();
    });

    it("should return matched path as-is when rewritePathOnMatch is false", () => {
      const customRouter = createTestRouter({ rewritePathOnMatch: false });

      getRoutesApi(customRouter).add({ name: "static", path: "/static" });

      const state = getPluginApi(customRouter).matchPath("/static");

      expect(state?.path).toBe("/static");
    });

    it("should match path with query params", () => {
      routesApi.add({ name: "search", path: "/search?q" });
      const state = getPluginApi(router).matchPath("/search?q=test");

      expect(state?.name).toBe("search");
      expect(state?.search?.q).toBe("test");
    });

    it("should match first query param correctly (regression test)", () => {
      // This tests the fix for search-params bug where first param
      // with ? prefix was not properly parsed
      routesApi.add({ name: "search", path: "/search?first&second" });
      const state = getPluginApi(router).matchPath("/search?first=1&second=2");

      expect(state?.name).toBe("search");
      expect(state?.search?.first).toBe(1);
      expect(state?.search?.second).toBe(2);
    });

    it("splits a path/query name collision into both channels (RFC-4 M2 / #1548)", () => {
      // The motivating case: `id` is BOTH a path param and a query param. The
      // former collision gate rejected this; under M2 the two coexist as
      // separate channels, and the query does NOT overwrite the path (#843 is
      // gone), so the rebuilt path keeps the path value.
      routesApi.add({ name: "collide", path: "/coll/:id?id" });
      const state = getPluginApi(router).matchPath("/coll/5?id=7");

      expect(state?.name).toBe("collide");
      expect(state?.params).toStrictEqual({ id: "5" });
      expect(state?.search).toStrictEqual({ id: 7 });
      expect(state?.path.startsWith("/coll/5")).toBe(true);
    });
  });

  describe("unicode", () => {
    it("should match URL-encoded unicode parameter (Japanese)", () => {
      routesApi.add({ name: "user", path: "/user/:name" });

      // 日本語 URL-encoded
      const state = getPluginApi(router).matchPath(
        "/user/%E6%97%A5%E6%9C%AC%E8%AA%9E",
      );

      expect(state?.name).toBe("user");
      expect(state?.params.name).toBe("日本語");
    });

    it("should match URL-encoded unicode parameter (Cyrillic)", () => {
      routesApi.add({ name: "article", path: "/article/:title" });

      // "Привет" URL-encoded
      const state = getPluginApi(router).matchPath(
        "/article/%D0%9F%D1%80%D0%B8%D0%B2%D0%B5%D1%82",
      );

      expect(state?.name).toBe("article");
      expect(state?.params.title).toBe("Привет");
    });

    it("should match URL-encoded emoji parameter", () => {
      routesApi.add({ name: "emoji", path: "/emoji/:icon" });

      // 🚀 URL-encoded
      const state = getPluginApi(router).matchPath("/emoji/%F0%9F%9A%80");

      expect(state?.name).toBe("emoji");
      expect(state?.params.icon).toBe("🚀");
    });

    it("should match URL-encoded mixed unicode and ascii", () => {
      routesApi.add({ name: "mixed", path: "/mixed/:text" });

      // hello世界 URL-encoded (only unicode part)
      const state = getPluginApi(router).matchPath(
        "/mixed/hello%E4%B8%96%E7%95%8C",
      );

      expect(state?.name).toBe("mixed");
      expect(state?.params.text).toBe("hello世界");
    });

    it("should not match raw unicode in path (browser encodes automatically)", () => {
      // Note: Browsers automatically URL-encode unicode in URLs
      // Raw unicode in path segments doesn't match because route-tree
      // uses regex patterns that expect ASCII or URL-encoded input
      routesApi.add({ name: "raw", path: "/raw/:text" });

      const state = getPluginApi(router).matchPath("/raw/日本語");

      // Raw unicode doesn't match - this documents actual behavior
      expect(state).toBeUndefined();
    });
  });

  describe("url-encoded", () => {
    it("should decode URL-encoded space (%20)", () => {
      routesApi.add({ name: "search", path: "/search/:query" });

      const state = getPluginApi(router).matchPath("/search/hello%20world");

      expect(state?.name).toBe("search");
      expect(state?.params.query).toBe("hello world");
    });

    it("should decode URL-encoded special characters", () => {
      routesApi.add({ name: "file", path: "/file/:name" });

      const state = getPluginApi(router).matchPath("/file/test%26data%3Dvalue");

      expect(state?.name).toBe("file");
      expect(state?.params.name).toBe("test&data=value");
    });

    it("should decode URL-encoded slash (%2F)", () => {
      routesApi.add({ name: "path", path: "/path/:segment" });

      const state = getPluginApi(router).matchPath("/path/a%2Fb%2Fc");

      expect(state?.name).toBe("path");
      expect(state?.params.segment).toBe("a/b/c");
    });

    it("should decode URL-encoded unicode", () => {
      routesApi.add({ name: "unicode", path: "/unicode/:text" });

      const state = getPluginApi(router).matchPath(
        "/unicode/%E6%97%A5%E6%9C%AC",
      );

      expect(state?.name).toBe("unicode");
      expect(state?.params.text).toBe("日本");
    });

    it("should handle plus sign as literal (not space)", () => {
      routesApi.add({ name: "plus", path: "/plus/:value" });

      const state = getPluginApi(router).matchPath("/plus/a+b");

      expect(state?.name).toBe("plus");
      // Plus is NOT decoded to space in path segments (only in query strings in some contexts)
      expect(state?.params.value).toBe("a+b");
    });
  });

  describe("trailing slash", () => {
    it("should match with trailing slash when trailingSlash is preserve", () => {
      const customRouter = createTestRouter({ trailingSlash: "preserve" });

      getRoutesApi(customRouter).add({ name: "page", path: "/page" });

      const withSlash = getPluginApi(customRouter).matchPath("/page/");
      const withoutSlash = getPluginApi(customRouter).matchPath("/page");

      // Both should match with default behavior
      expect(withSlash?.name).toBe("page");
      expect(withoutSlash?.name).toBe("page");
    });

    describe("trailingSlash: preserve + rewritePathOnMatch: true (#471 case 2)", () => {
      it("preserves trailing slash from source path when rewrite would strip it", () => {
        const customRouter = createTestRouter({
          trailingSlash: "preserve",
          rewritePathOnMatch: true,
        });

        getRoutesApi(customRouter).add({ name: "page", path: "/page" });

        const state = getPluginApi(customRouter).matchPath("/page/");

        expect(state?.name).toBe("page");
        expect(state?.path).toBe("/page/");
      });

      it("preserves absence of trailing slash when source has none", () => {
        const customRouter = createTestRouter({
          trailingSlash: "preserve",
          rewritePathOnMatch: true,
        });

        getRoutesApi(customRouter).add({ name: "page", path: "/page" });

        const state = getPluginApi(customRouter).matchPath("/page");

        expect(state?.path).toBe("/page");
      });

      it("preserves trailing slash even when rewrite changes route (forwardTo)", () => {
        const customRouter = createTestRouter({
          trailingSlash: "preserve",
          rewritePathOnMatch: true,
        });

        getRoutesApi(customRouter).add([
          { name: "target", path: "/target" },
          { name: "source", path: "/source", forwardTo: "target" },
        ]);

        const state = getPluginApi(customRouter).matchPath("/source/");

        expect(state?.name).toBe("target");
        expect(state?.path).toBe("/target/");
      });

      it("keeps rewritten query string intact when adjusting trailing slash", () => {
        const customRouter = createTestRouter({
          trailingSlash: "preserve",
          rewritePathOnMatch: true,
        });

        getRoutesApi(customRouter).add({
          name: "search",
          path: "/search?q",
          defaultParams: { sort: "date" },
        });

        const state = getPluginApi(customRouter).matchPath("/search/?q=test");

        expect(state?.path).toMatch(/^\/search\/\?/);
        expect(state?.path).toContain("q=test");
      });

      it("is a no-op for root path /", () => {
        const customRouter = createTestRouter({
          trailingSlash: "preserve",
          rewritePathOnMatch: true,
        });

        // `createTestRouter` already registers `index` at "/"; a second route at
        // the same path is a duplicate effective path, rejected at registration
        // (#1153). Use the existing root route.
        const state = getPluginApi(customRouter).matchPath("/");

        expect(state?.path).toBe("/");
      });
    });

    it("should match both with and without trailing slash when trailingSlash is never", () => {
      // Note: "never" affects path building (buildPath), not matching
      // During matching, trailing slashes are normalized
      const customRouter = createTestRouter({ trailingSlash: "never" });

      getRoutesApi(customRouter).add({ name: "page", path: "/page" });

      const withSlash = getPluginApi(customRouter).matchPath("/page/");
      const withoutSlash = getPluginApi(customRouter).matchPath("/page");

      // Both match - trailingSlash option affects buildPath output, not matchPath strictness
      expect(withSlash?.name).toBe("page");
      expect(withoutSlash?.name).toBe("page");

      // But buildPath produces path without trailing slash
      expect(withSlash?.path).toBe("/page");
    });

    it("should match both with and without trailing slash when trailingSlash is always", () => {
      // Note: "always" affects path building (buildPath), not matching
      const customRouter = createTestRouter({ trailingSlash: "always" });

      getRoutesApi(customRouter).add({ name: "page", path: "/page" });

      const withSlash = getPluginApi(customRouter).matchPath("/page/");
      const withoutSlash = getPluginApi(customRouter).matchPath("/page");

      // Both match
      expect(withSlash?.name).toBe("page");
      expect(withoutSlash?.name).toBe("page");

      // But buildPath produces path with trailing slash
      expect(withSlash?.path).toBe("/page/");
      expect(withoutSlash?.path).toBe("/page/");
    });

    it("should strictly enforce trailing slash when trailingSlash is strict", async () => {
      const customRouter = createTestRouter({ trailingSlash: "strict" });

      await customRouter.start("").catch(() => {});

      getRoutesApi(customRouter).add({ name: "withSlash", path: "/with/" });
      getRoutesApi(customRouter).add({
        name: "withoutSlash",
        path: "/without",
      });

      expect(getPluginApi(customRouter).matchPath("/with/")?.name).toBe(
        "withSlash",
      );
      expect(getPluginApi(customRouter).matchPath("/with")).toBeUndefined();

      expect(getPluginApi(customRouter).matchPath("/without")?.name).toBe(
        "withoutSlash",
      );
      expect(getPluginApi(customRouter).matchPath("/without/")).toBeUndefined();

      customRouter.stop();
    });

    it("should handle trailing slash with parameters", () => {
      const customRouter = createTestRouter({ trailingSlash: "always" });

      getRoutesApi(customRouter).add({ name: "user", path: "/user/:id" });

      const state = getPluginApi(customRouter).matchPath("/user/123/");

      expect(state?.name).toBe("user");
      expect(state?.params.id).toBe("123");
    });
  });

  describe("double slashes", () => {
    it("should not match path with leading double slash", () => {
      const customRouter = createTestRouter();

      getRoutesApi(customRouter).add({
        name: "doubleslash-test1",
        path: "/test1",
      });

      // Double leading slash: //test1
      // Path is NOT normalized - searched as-is
      const state = getPluginApi(customRouter).matchPath("//test1");

      // No match - route-tree doesn't normalize double slashes
      expect(state).toBeUndefined();
    });

    it("should not match path with double slashes in middle", () => {
      const customRouter = createTestRouter();

      getRoutesApi(customRouter).add({
        name: "parent",
        path: "/parent",
        children: [{ name: "child", path: "/child" }],
      });

      // Double slash in middle: /parent//child
      const state = getPluginApi(customRouter).matchPath("/parent//child");

      // No match - double slashes break path matching
      expect(state).toBeUndefined();
    });

    it("should not match deeply nested path with double slashes", () => {
      const customRouter = createTestRouter();

      getRoutesApi(customRouter).add({
        name: "api",
        path: "/api",
        children: [
          {
            name: "v1",
            path: "/v1",
            children: [{ name: "items", path: "/items/:id" }],
          },
        ],
      });

      // Multiple double slashes: //api//v1//items//123
      const state = getPluginApi(customRouter).matchPath(
        "//api//v1//items//123",
      );

      expect(state).toBeUndefined();
    });

    it("should not match path with triple slash", () => {
      const customRouter = createTestRouter();

      getRoutesApi(customRouter).add({ name: "triple", path: "/triple" });

      const state = getPluginApi(customRouter).matchPath("///triple");

      expect(state).toBeUndefined();
    });

    it("should match normalized path correctly", () => {
      const customRouter = createTestRouter();

      getRoutesApi(customRouter).add({ name: "normal", path: "/normal" });

      // For comparison - single slashes work
      const state = getPluginApi(customRouter).matchPath("/normal");

      expect(state?.name).toBe("normal");
    });
  });

  describe("path without leading slash", () => {
    it("should not match path without leading slash", () => {
      const customRouter = createTestRouter();

      getRoutesApi(customRouter).add({
        name: "noslash-test",
        path: "/noslash",
      });

      // Path without leading slash
      const state = getPluginApi(customRouter).matchPath("noslash");

      // No match - route-tree requires absolute paths starting with /
      expect(state).toBeUndefined();
    });

    it("should not match nested path without leading slash", () => {
      const customRouter = createTestRouter();

      getRoutesApi(customRouter).add({
        name: "apitest",
        path: "/apitest",
        children: [{ name: "data", path: "/data" }],
      });

      const state = getPluginApi(customRouter).matchPath("apitest/data");

      expect(state).toBeUndefined();
    });

    it("should not match path with parameter without leading slash", () => {
      const customRouter = createTestRouter();

      getRoutesApi(customRouter).add({ name: "person", path: "/person/:id" });

      const state = getPluginApi(customRouter).matchPath("person/123");

      expect(state).toBeUndefined();
    });
  });

  describe("very long path", () => {
    it("should return undefined for very long unmatched path", () => {
      const customRouter = createTestRouter();

      getRoutesApi(customRouter).add({ name: "short", path: "/short" });

      // Very long path that doesn't match any route
      const longPath = `/${"a".repeat(10_000)}`;
      const state = getPluginApi(customRouter).matchPath(longPath);

      expect(state).toBeUndefined();
    });

    it("should match very long path with splat parameter", () => {
      const customRouter = createTestRouter();

      getRoutesApi(customRouter).add({ name: "files", path: "/files/*path" });

      // Long path with splat
      const longSegment = "a".repeat(5000);
      const state = getPluginApi(customRouter).matchPath(
        `/files/${longSegment}/file.txt`,
      );

      expect(state?.name).toBe("files");
      expect(state?.params.path).toBe(`${longSegment}/file.txt`);
    });

    it("should handle deeply nested long path", () => {
      const customRouter = createTestRouter();

      // Create 10-level deep route
      let route: Route = {
        name: "l10",
        path: "/l10",
      };

      for (let i = 9; i >= 1; i--) {
        route = { name: `l${i}`, path: `/l${i}`, children: [route] };
      }

      getRoutesApi(customRouter).add(route);

      const state = getPluginApi(customRouter).matchPath(
        "/l1/l2/l3/l4/l5/l6/l7/l8/l9/l10",
      );

      expect(state?.name).toBe("l1.l2.l3.l4.l5.l6.l7.l8.l9.l10");
    });
  });

  describe("query params without declaration", () => {
    it("should drop undeclared query params from state in default mode, still matching the URL (#1575)", () => {
      const customRouter = createTestRouter({ queryParamsMode: "default" });

      getRoutesApi(customRouter).add({ name: "search", path: "/search" }); // No ?q declared

      const state = getPluginApi(customRouter).matchPath(
        "/search?q=test&limit=10",
      );

      // Still MATCHES — accepting an undeclared key in the URL is exactly what
      // separates `default` from `strict`. It just does not become state: the
      // rebuilt path prints declared names only, so a key kept in `search` here
      // would contradict the very `path` published beside it (#1575).
      expect(state?.name).toBe("search");
      expect(state?.search).toStrictEqual({});
      expect(state?.path).toBe("/search");
    });

    it("should keep undeclared query params in loose mode (#1575 discriminator)", () => {
      const customRouter = createTestRouter({ queryParamsMode: "loose" });

      getRoutesApi(customRouter).add({ name: "search", path: "/search" });

      const state = getPluginApi(customRouter).matchPath(
        "/search?q=test&limit=10",
      );

      // `loose` PRINTS these undeclared keys, so admitting them keeps
      // `search` and `path` in step. Without this arm the assertion above
      // would pass for a gate that dropped undeclared keys unconditionally.
      expect(state?.search?.q).toBe("test");
      expect(state?.search?.limit).toBe(10);
      expect(state?.path).toBe("/search?q=test&limit=10");
    });

    it("should NOT match path with undeclared query params in strict mode", async () => {
      const customRouter = createTestRouter({ queryParamsMode: "strict" });

      await customRouter.start("").catch(() => {});

      getRoutesApi(customRouter).add({ name: "search", path: "/search" });

      expect(
        getPluginApi(customRouter).matchPath("/search?q=test"),
      ).toBeUndefined();

      customRouter.stop();
    });

    it("should match path without query params in strict mode", () => {
      const customRouter = createTestRouter({ queryParamsMode: "strict" });

      getRoutesApi(customRouter).add({ name: "search", path: "/search" });

      // Path without query params matches
      const state = getPluginApi(customRouter).matchPath("/search");

      expect(state?.name).toBe("search");
    });

    it("should match and include declared query params in strict mode", () => {
      const customRouter = createTestRouter({ queryParamsMode: "strict" });

      getRoutesApi(customRouter).add({ name: "search", path: "/search?q" }); // ?q declared

      const state = getPluginApi(customRouter).matchPath("/search?q=test");

      expect(state?.name).toBe("search");
      expect(state?.search?.q).toBe("test");
    });

    it("should NOT match with extra undeclared params in strict mode", async () => {
      const customRouter = createTestRouter({ queryParamsMode: "strict" });

      await customRouter.start("").catch(() => {});

      getRoutesApi(customRouter).add({ name: "search", path: "/search?q" });

      expect(
        getPluginApi(customRouter).matchPath("/search?q=test&extra=ignored"),
      ).toBeUndefined();

      customRouter.stop();
    });

    it("should keep the declared half and drop the undeclared one in default mode (#1575)", () => {
      const customRouter = createTestRouter({ queryParamsMode: "default" });

      getRoutesApi(customRouter).add({
        name: "search",
        path: "/search?q&page",
      });

      const state = getPluginApi(customRouter).matchPath(
        "/search?q=test&page=2&sort=name",
      );

      expect(state?.name).toBe("search");
      expect(state?.search?.q).toBe("test");
      expect(state?.search?.page).toBe(2);
      // The mixed URL is the discriminating shape: `sort` goes, the declared
      // pair stays, and `path` shows exactly what survived.
      expect(state?.search?.sort).toBeUndefined();
      expect(state?.path).toBe("/search?q=test&page=2");
    });
  });

  describe("decoder", () => {
    it("should transform params using decodeParams", () => {
      const customRouter = createTestRouter();

      getRoutesApi(customRouter).add({
        name: "user",
        path: "/user/:id",
        decodeParams: ({ params, search }) => ({
          params: {
            id: Number.parseInt(params.id, 10),
            originalId: params.id,
          },
          search,
        }),
      });

      const state = getPluginApi(customRouter).matchPath("/user/123");

      expect(state?.name).toBe("user");
      expect(state?.params.id).toBe(123);
      expect(state?.params.originalId).toBe("123");
    });

    it("should propagate decoder exception (by design)", () => {
      const customRouter = createTestRouter();

      getRoutesApi(customRouter).add({
        name: "user",
        path: "/user/:id",
        decodeParams: () => {
          throw new Error("Decoder intentionally failed");
        },
      });

      // Decoder exceptions are NOT caught - they propagate up (by design)
      // This is documented behavior: decoder is user code, user is responsible for error handling
      expect(() => getPluginApi(customRouter).matchPath("/user/123")).toThrow(
        "Decoder intentionally failed",
      );
    });

    it("takes a decoder's two channels as written, and refuses a mis-channelled one", () => {
      // A decoder receives BOTH channels and must return both correctly — it
      // knows its own route's declaration better than anyone. Injecting a
      // DECLARED `?tag` into the params bag used to be silently repaired by the
      // seam (stage ②), so a decoder shipped a bag it never wrote; it is now
      // refused, and the message names the decoder rather than the chain the
      // value later flows through.
      const customRouter = createTestRouter();

      getRoutesApi(customRouter).add({
        name: "tagged",
        path: "/tagged/:id?tag",
        decodeParams: ({ params }) => ({ params, search: { tag: "dev" } }),
      });

      const state = getPluginApi(customRouter).matchPath("/tagged/1");

      expect(state?.params).toStrictEqual({ id: "1" });
      expect(state?.search).toStrictEqual({ tag: "dev" });
      expect(state?.path).toBe("/tagged/1?tag=dev");

      getRoutesApi(customRouter).add({
        name: "mis",
        path: "/mis/:id?tag",
        decodeParams: ({ params, search }) => ({
          params: { ...params, tag: "dev" },
          search,
        }),
      });

      expect(() => getPluginApi(customRouter).matchPath("/mis/1")).toThrow(
        /`decodeParams`/,
      );
    });

    it("rebuilds an all-query URL from a decoder that injects only search", () => {
      // The route has no path params, so the canonical path bag is empty —
      // covers the all-query rebuild branch (canonical params → EMPTY_PARAMS).
      const customRouter = createTestRouter();

      getRoutesApi(customRouter).add({
        name: "plain",
        path: "/plain?tag",
        decodeParams: ({ params }) => ({ params, search: { tag: "dev" } }),
      });

      const state = getPluginApi(customRouter).matchPath("/plain");

      expect(state?.params).toStrictEqual({});
      expect(state?.search).toStrictEqual({ tag: "dev" });
      expect(state?.path).toBe("/plain?tag=dev");
    });
  });

  // =========================================================================
  // Regression tests for matchPath optimization safety
  // These tests verify behavior of matchPath with config options
  // (encoder, defaultParams, forwardTo) that MUST be preserved when
  // optimizing the rewritePathOnMatch pipeline.
  // =========================================================================

  describe("defaultParams", () => {
    it("should include defaultParams in matched state params", () => {
      // Route "withDefaultParam" is defined in testRouters.ts:
      // { name: "withDefaultParam", path: "/with-default/:param", defaultParams: { param: "hello" } }
      const state = getPluginApi(router).matchPath("/with-default/world");

      expect(state?.name).toBe("withDefaultParam");
      expect(state?.params.param).toBe("world");
    });

    it("should include defaultParams in matched state when URL param is missing", () => {
      const customRouter = createTestRouter();

      getRoutesApi(customRouter).add({
        name: "page",
        path: "/page?sort",
        // Each slot is its channel: the query-declared default (`sort`) is
        // given in defaultSearch, the arbitrary `limit` in defaultParams.
        defaultParams: { limit: "10" },
        defaultSearch: { sort: "name" },
      });

      const state = getPluginApi(customRouter).matchPath("/page");

      expect(state?.name).toBe("page");
      // defaultSearch → state.search (query channel); defaultParams → state.params.
      expect(state?.search.sort).toBe("name");
      expect(state?.params.limit).toBe("10");
      expect(state?.params.sort).toBeUndefined();
      // Anti-masking (rule 6): the query default also lands in the rebuilt URL,
      // so state.search and state.path stay in step on the matchPath channel.
      expect(state?.path).toContain("sort=name");
    });

    it("should rebuild path with defaultSearch query params when rewritePathOnMatch is true", () => {
      const customRouter = createTestRouter();

      getRoutesApi(customRouter).add({
        name: "search",
        path: "/search?q&sort",
        // `sort` is query-declared → defaultSearch (RFC-4 M2 / #1548, rule 1).
        defaultSearch: { sort: "date" },
      });

      const state = getPluginApi(customRouter).matchPath("/search?q=test");

      expect(state?.name).toBe("search");
      expect(state?.search?.q).toBe("test");
      // `sort` is absent from the URL, so it comes from defaultSearch, the
      // query channel's own default (#1549).
      expect(state?.search?.sort).toBe("date");
      expect(state?.params.sort).toBeUndefined();
      // rewritePathOnMatch rebuilds path including defaultSearch
      expect(state?.path).toContain("sort=date");
    });
  });

  describe("encoder", () => {
    it.each(REWRITES)(
      "should call encoder once during matchPath, at rewritePathOnMatch: %s",
      (rewritePathOnMatch) => {
        const customRouter = createTestRouter({ rewritePathOnMatch });
        let encoderCalls = 0;

        getRoutesApi(customRouter).add({
          name: "enc",
          path: "/enc/:id",
          encodeParams: ({ params, search }) => {
            encoderCalls += 1;

            return { params, search };
          },
        });

        getPluginApi(customRouter).matchPath("/enc/123");

        // A match prints the state it hands out, whichever path that carries.
        expect(encoderCalls).toBe(1);
      },
    );

    it("should use decoder during matchPath (paired with encoder)", () => {
      // Route "withEncoder" is defined in testRouters.ts:
      // encodeParams: ({one, two}) => ({param1: one, param2: two})
      // decodeParams: ({param1, param2}) => ({one: param1, two: param2})
      const state = getPluginApi(router).matchPath("/encoded/hello/world");

      expect(state?.name).toBe("withEncoder");
      // Decoder transforms URL params to state params
      expect(state?.params.one).toBe("hello");
      expect(state?.params.two).toBe("world");
    });

    it("should rebuild path correctly when decoder transforms params", () => {
      // With encoder+decoder, matchPath should:
      // 1. match → params: {param1: "hello", param2: "world"}
      // 2. decode → params: {one: "hello", two: "world"}
      // 3. rewritePathOnMatch → buildPath("withEncoder", {one, two})
      //    → encoder({one, two}) → {param1: "hello", param2: "world"}
      //    → "/encoded/hello/world"
      const state = getPluginApi(router).matchPath("/encoded/hello/world");

      expect(state?.path).toBe("/encoded/hello/world");
    });
  });

  describe("a state that does not print refuses the match (#3017)", () => {
    // A codec pair that cannot print every value it decodes: `garbage` decodes
    // to an Invalid Date, and `toISOString` throws on one.
    const day: Route = {
      name: "day",
      path: "/day/:day",
      decodeParams: ({ params, search }) => ({
        params: { ...params, day: new Date(params.day) },
        search,
      }),
      encodeParams: ({ params, search }) => ({
        params: {
          ...params,
          day:
            params.day instanceof Date
              ? params.day.toISOString().slice(0, 10)
              : params.day,
        },
        search,
      }),
    };

    const failure = new Error("codec failure");
    const NO_PRINTED_FORM = [undefined] as unknown as string[];

    /** Codecs that throw `failure`, and the match hands the object on as it is. */
    const THROWING: readonly (readonly [string, Partial<Route>])[] = [
      [
        "decodeParams",
        {
          decodeParams: () => {
            throw failure;
          },
        },
      ],
      [
        "encodeParams",
        {
          encodeParams: () => {
            throw failure;
          },
        },
      ],
    ];

    interface Unprinted {
      readonly state: string;
      readonly url: string;
      readonly routes: Route[];
      /** What a `forwardState` interceptor answers in place of the route's name. */
      readonly named?: string;
      readonly refusal: RegExp;
    }

    /** States the matcher cannot print, whatever made them. */
    const UNPRINTED: readonly Unprinted[] = [
      {
        state: "its encoder answers a query value with no printed form",
        url: "/r?q=1",
        routes: [
          {
            name: "r",
            path: "/r?q",
            encodeParams: ({ params, search }) => ({
              params,
              search: { ...search, q: NO_PRINTED_FORM },
            }),
          },
        ],
        refusal: /^\[router\] Invalid query value/,
      },
      {
        state: "its decoder answers a query value with no printed form",
        url: "/r?q=1",
        routes: [
          {
            name: "r",
            path: "/r?q",
            decodeParams: ({ params, search }) => ({
              params,
              search: { ...search, q: NO_PRINTED_FORM },
            }),
          },
        ],
        refusal: /^\[router\] Invalid query value/,
      },
      {
        state: "its default has no printed form",
        url: "/r",
        routes: [
          { name: "r", path: "/r?q", defaultSearch: { q: NO_PRINTED_FORM } },
        ],
        refusal: /^\[router\] Invalid query value/,
      },
      {
        state: "its decoder leaves out a path param",
        url: "/r/1",
        routes: [
          {
            name: "r",
            path: "/r/:id",
            decodeParams: ({ search }) => ({ params: {}, search }),
          },
        ],
        refusal: /^\[router\.buildPath\] Missing required param 'id'$/,
      },
      {
        state: "a callback forwards it to a route with a param it lacks",
        url: "/legacy",
        routes: [
          { name: "legacy", path: "/legacy", forwardTo: () => "user" },
          { name: "user", path: "/user/:id" },
        ],
        refusal: /^\[router\.buildPath\] Missing required param 'id'$/,
      },
      {
        state: "an interceptor names a route the table does not hold",
        url: "/r/1",
        routes: [{ name: "r", path: "/r/:id" }],
        named: "missing",
        refusal: /^\[router\.buildPath\] 'missing' is not defined$/,
      },
    ];

    /** A router over `routes`, whose interceptor answers `named` when given. */
    const routerOver = (
      routes: Route[],
      rewritePathOnMatch: boolean,
      named?: string,
    ): Router => {
      const customRouter = createRouter(routes, { rewritePathOnMatch });

      if (named !== undefined) {
        getPluginApi(customRouter).addInterceptor(
          "forwardState",
          (next, name, params, search) => ({
            ...next(name, params, search),
            name: named,
          }),
        );
      }

      return customRouter;
    };

    it("CONTROL — the tables are populated", () => {
      // Outside `it.each`, which registers no cell for an empty table.
      expect(REWRITES).toHaveLength(2);
      expect(THROWING).toHaveLength(2);
      expect(UNPRINTED).toHaveLength(6);
    });

    describe.each(REWRITES)("rewritePathOnMatch: %s", (rewritePathOnMatch) => {
      it.each(THROWING)("%s throws", (_codec, codec) => {
        const customRouter = routerOver(
          [{ name: "r", path: "/r/:id", ...codec }],
          rewritePathOnMatch,
        );
        let thrown: unknown;

        try {
          getPluginApi(customRouter).matchPath("/r/1");
        } catch (error) {
          thrown = error;
        }

        expect(thrown).toBe(failure);
      });

      it.each(UNPRINTED)("$state", ({ url, routes, named, refusal }) => {
        const customRouter = routerOver(routes, rewritePathOnMatch, named);

        expect(() => getPluginApi(customRouter).matchPath(url)).toThrow(
          refusal,
        );
      });

      it("a state its codec can print is handed out, with the values decoded", () => {
        // The control for the encoder rows: the same pair on both sides of
        // what it can print, so a match that refuses everything, skips the
        // encoder or starves it of a channel shows here.
        const customRouter = routerOver([day], rewritePathOnMatch);
        const api = getPluginApi(customRouter);
        const url = "/day/2024-03-15T12:00:00.000Z";
        const state = api.matchPath(url);

        expect(state?.params).toStrictEqual({
          day: new Date("2024-03-15T12:00:00.000Z"),
        });
        expect(state?.path).toBe(rewritePathOnMatch ? "/day/2024-03-15" : url);
        expect(() => api.matchPath("/day/garbage")).toThrow(RangeError);
      });

      it("an interceptor that answers UNKNOWN_ROUTE keeps the URL matched", () => {
        // The 404 state is no route of the table, so nothing prints it: the
        // URL it stands for is its path, whatever the interceptor left in
        // `params`.
        const customRouter = routerOver(
          [{ name: "r", path: "/r/:id" }],
          rewritePathOnMatch,
          constants.UNKNOWN_ROUTE,
        );

        expect(getPluginApi(customRouter).matchPath("/r/1/")).toMatchObject({
          name: constants.UNKNOWN_ROUTE,
          path: "/r/1/",
        });
      });
    });

    it("still throws from buildPath, where the value is the caller's own (#3016)", () => {
      const customRouter = createTestRouter();

      getRoutesApi(customRouter).add(day);

      expect(() =>
        customRouter.buildPath("day", { day: new Date("garbage") }),
      ).toThrow(RangeError);
    });

    it("hands on what an option of the caller's bag throws when read", () => {
      // `getInternals().matchPath` reads the options bag its caller passes, not
      // the router's own.
      const customRouter = createTestRouter();

      getRoutesApi(customRouter).add({ name: "e", path: "/e/:id" });

      const options = getPluginApi(customRouter).getOptions();
      const throwingOn = (key: "trailingSlash" | "queryParamsMode") =>
        Object.defineProperty({ ...options }, key, {
          get() {
            throw new Error(`no ${key}`);
          },
        });
      const internals = getInternals(customRouter);

      expect(() =>
        internals.matchPath("/e/1", throwingOn("trailingSlash")),
      ).toThrow("no trailingSlash");
      expect(() =>
        internals.matchPath("/e/1", throwingOn("queryParamsMode")),
      ).toThrow("no queryParamsMode");
    });

    it("reads a non-string name as often at either value, and each read's throw leaves", () => {
      // A `forwardState` interceptor may hand back a non-string name, and each
      // read of it runs its `toString`. The name refuses one read, swept over
      // every read position.
      const sweep = (
        rewritePathOnMatch: boolean,
      ): { reads: number; refusals: string[] } => {
        const refusals: string[] = [];

        for (let refused = 1; ; refused += 1) {
          let reads = 0;
          const customRouter = createRouter(
            [
              {
                name: "e",
                path: "/e/:id",
                encodeParams: (channels) => channels,
              },
            ],
            { rewritePathOnMatch },
          );

          getPluginApi(customRouter).addInterceptor(
            "forwardState",
            (next, name, params, search) => ({
              ...next(name, params, search),
              name: {
                toString() {
                  reads += 1;

                  if (reads === refused) {
                    throw new Error("refused");
                  }

                  return "e";
                },
              } as unknown as string,
            }),
          );

          let thrown: unknown;

          try {
            getPluginApi(customRouter).matchPath("/e/1");
          } catch (error) {
            thrown = error;
          }

          customRouter.dispose();

          // The name was read fewer times than `refused`: no later run refuses,
          // and this one shows what a name that is not a string answers.
          if (reads < refused) {
            expect((thrown as Error).message).toMatch(/'e' is not defined$/);

            return { reads, refusals };
          }

          refusals.push((thrown as Error).message);
        }
      };

      const kept = sweep(false);

      expect(kept.reads).toBeGreaterThan(0);
      expect(kept.refusals).toStrictEqual(
        Array.from({ length: kept.reads }, () => "refused"),
      );
      expect(sweep(true)).toStrictEqual(kept);
    });
  });

  describe("an ambient Object.prototype slot is not a channel of the path rebuild (#3016)", () => {
    // The rebuild reads the channels of a route with no encoder off core's own
    // object, so a library extending `Object.prototype` must not answer for
    // them, as #2132 keeps such a slot out of the navigation options.
    const proto = Object.prototype as unknown as Record<string, unknown>;
    const AMBIENT_SLOTS: [slot: string, shape: string, value: unknown][] = [
      ["params", "an object", { id: "ambient" }],
      ["search", "an object", { a: "ambient" }],
      ["search", "a method", (): undefined => undefined],
    ];

    it("CONTROL — the table is populated", () => {
      // Outside `it.each`, which registers no cell for an empty table.
      expect(AMBIENT_SLOTS).toHaveLength(3);
    });

    it.each(AMBIENT_SLOTS)(
      "a route with no encoder ignores Object.prototype.%s holding %s",
      (slot, _shape, value) => {
        const customRouter = createRouter([{ name: "n", path: "/n/:id?a&b" }]);
        const api = getPluginApi(customRouter);
        const clean = api.matchPath("/n/1?b=2&a=1");

        // The control: the rebuild ran, since it put the query in declaration
        // order.
        expect(clean?.path).toBe("/n/1?a=1&b=2");

        let polluted: State | undefined;

        proto[slot] = value;

        try {
          polluted = api.matchPath("/n/1?b=2&a=1");
        } finally {
          delete proto[slot];
          customRouter.dispose();
        }

        expect(polluted).toStrictEqual(clean);
      },
    );
  });

  describe("forwardTo", () => {
    it("should resolve forwardTo and use target route name", () => {
      const customRouter = createTestRouter();

      getRoutesApi(customRouter).add([
        { name: "old", path: "/old", forwardTo: "new" },
        { name: "new", path: "/new" },
      ]);

      const state = getPluginApi(customRouter).matchPath("/old");

      expect(state?.name).toBe("new");
    });

    it("should rebuild path for target route when forwardTo changes name", () => {
      const customRouter = createTestRouter();

      getRoutesApi(customRouter).add([
        { name: "old-page", path: "/old-page", forwardTo: "new-page" },
        { name: "new-page", path: "/new-page" },
      ]);

      const state = getPluginApi(customRouter).matchPath("/old-page");

      expect(state?.name).toBe("new-page");
      // Path is rebuilt for the target route
      expect(state?.path).toBe("/new-page");
    });

    it("should handle forwardTo with nested routes", () => {
      const customRouter = createTestRouter();

      getRoutesApi(customRouter).add([
        { name: "inbox", path: "/inbox", forwardTo: "mail.inbox" },
        {
          name: "mail",
          path: "/mail",
          children: [{ name: "inbox", path: "/inbox" }],
        },
      ]);

      const state = getPluginApi(customRouter).matchPath("/inbox");

      expect(state?.name).toBe("mail.inbox");
      expect(state?.path).toBe("/mail/inbox");
    });

    it("should handle forwardTo with params", () => {
      const customRouter = createTestRouter();

      getRoutesApi(customRouter).add([
        { name: "old-user", path: "/old-user/:id", forwardTo: "user" },
        { name: "user", path: "/user/:id" },
      ]);

      const state = getPluginApi(customRouter).matchPath("/old-user/42");

      expect(state?.name).toBe("user");
      expect(state?.params.id).toBe("42");
      // Path is rebuilt for target route with matched params
      expect(state?.path).toBe("/user/42");
    });
  });

  describe("compound cases", () => {
    it("should handle decoder + forwardTo combination", () => {
      const customRouter = createTestRouter();

      getRoutesApi(customRouter).add([
        {
          name: "old-item",
          path: "/old-item/:id",
          decodeParams: ({ params, search }) => ({
            params: { id: Number(params.id) },
            search,
          }),
          forwardTo: "new-item",
        },
        { name: "new-item", path: "/new-item/:id" },
      ]);

      const state = getPluginApi(customRouter).matchPath("/old-item/99");

      expect(state?.name).toBe("new-item");
      expect(state?.params.id).toBe(99);
    });

    it("should handle defaultParams + forwardTo", () => {
      const customRouter = createTestRouter();

      getRoutesApi(customRouter).add([
        {
          name: "old-list",
          path: "/old-list",
          defaultParams: { page: "1" },
          forwardTo: "new-list",
        },
        { name: "new-list", path: "/new-list" },
      ]);

      const state = getPluginApi(customRouter).matchPath("/old-list");

      expect(state?.name).toBe("new-list");
      expect(state?.params.page).toBe("1");
    });

    it("should handle rewritePathOnMatch=false with forwardTo", () => {
      const customRouter = createTestRouter({ rewritePathOnMatch: false });

      getRoutesApi(customRouter).add([
        { name: "alias", path: "/alias", forwardTo: "target" },
        { name: "target", path: "/target" },
      ]);

      const state = getPluginApi(customRouter).matchPath("/alias");

      expect(state?.name).toBe("target");
      // With rewritePathOnMatch=false, path is the original input
      expect(state?.path).toBe("/alias");
    });

    it("should handle trailing slash normalization with params", () => {
      const customRouter = createTestRouter({ trailingSlash: "never" });

      getRoutesApi(customRouter).add({ name: "item", path: "/item/:id" });

      const state = getPluginApi(customRouter).matchPath("/item/42/");

      expect(state?.name).toBe("item");
      expect(state?.params.id).toBe("42");
      // trailingSlash: "never" removes trailing slash in rebuilt path
      expect(state?.path).toBe("/item/42");
    });
  });

  describe("forwardTo function", () => {
    it("should resolve dynamic forwardTo during matchPath", () => {
      routesApi.add({ name: "match-target", path: "/match-target" });
      routesApi.add({
        name: "match-forward",
        path: "/match-forward",
        forwardTo: () => "match-target",
      });

      const state = getPluginApi(router).matchPath("/match-forward");

      expect(state?.name).toBe("match-target");
      expect(state?.path).toBe("/match-target");
    });
  });

  describe("query-value round-trip under numberFormat auto (#1565)", () => {
    // `matchPath` rebuilds `state.path` from the parsed channels, so a value the
    // number strategy coerces lossily comes back as a DIFFERENT URL than the one
    // that was matched — under a URL plugin that string reaches the address bar.
    it.each([
      "2.0",
      "2.10",
      "0.50",
      "100.00",
      "0.0",
      "-2.0",
      "1.0000000000000000001",
      "9007199254740993.5",
    ])("should keep the query value %s byte-identical in state.path", (raw) => {
      routesApi.add({ name: "rt", path: "/rt?page" });

      const state = getPluginApi(router).matchPath(`/rt?page=${raw}`);

      expect(state?.path).toBe(`/rt?page=${raw}`);
      expect(state?.search.page).toBe(raw);
    });

    it("still coerces values whose text survives the round-trip", () => {
      routesApi.add({ name: "rt-ok", path: "/rt-ok?page" });

      const state = getPluginApi(router).matchPath("/rt-ok?page=2.5");

      expect(state?.path).toBe("/rt-ok?page=2.5");
      expect(state?.search.page).toBe(2.5);
    });
  });

  describe("typed params channel", () => {
    it("carries the caller's param type through to the returned State", () => {
      routesApi.add({ name: "typed", path: "/typed/:id" });

      // Type-level pin (nav-pipeline step 2-2). `matchPath<P>` is public and
      // consumers instantiate it, so the chain `matchPath<P>` → `materialize<P>`
      // → `State<P>` has to carry P. `materialize` was NOT generic when the
      // pipeline landed, which collapsed the chain to `State<Params>`; this
      // annotation is what fails type-check if the parameter is ever dropped
      // again (verified discriminating: widening `materialize`'s return to
      // `State` reddens `pnpm -F @real-router/core type-check` with TS2322 here).
      const state: State<TypedParams> | undefined =
        getPluginApi(router).matchPath<TypedParams>("/typed/7");

      expect(state?.params.id).toBe("7");
    });
  });

  describe("a decoder's output is judged as user input (#1582)", () => {
    // Core's half of the contract: does it ask the check position, with the
    // right bag, under the right condition? Whether the bag is acceptable is
    // the plugin's half, pinned in its own suite.
    it("hands the DECODER's bag to `matchPath:decoded`", () => {
      routesApi.add({
        name: "dec",
        path: "/dec/:id",
        decodeParams: ({ params }) => ({
          params: { ...params, injected: "yes" },
          search: {},
        }),
      });

      const seen: unknown[][] = [];

      getPluginApi(router).addCheck("matchPath:decoded", (...args) => {
        seen.push(args);
      });

      getPluginApi(router).matchPath("/dec/7");

      // The decoder's output, not the matcher's — the matcher never produced
      // `injected`.
      expect(seen).toStrictEqual([["dec", { id: "7", injected: "yes" }]]);
    });

    it("asks nothing about a route with no decoder, or about the forward core resolves", () => {
      routesApi.add([
        { name: "plain", path: "/plain/:id" },
        { name: "fwd", path: "/fwd/:id", forwardTo: "plain" },
      ]);

      const api = getPluginApi(router);
      const seen: string[] = [];

      api.addCheck("matchPath:decoded", () => {
        seen.push("matchPath:decoded");
      });
      api.addCheck("forwardState:entry", () => {
        seen.push("forwardState:entry");
      });

      expect(api.matchPath("/plain/7")?.name).toBe("plain");
      expect(api.matchPath("/fwd/7")?.name).toBe("plain");

      // The matcher's own output, and the forward core resolves through its
      // internal seam, are router-produced and plain by construction. Judging
      // them would be the internal-intermediate check the pipeline migration
      // was right to drop.
      expect(seen).toStrictEqual([]);

      // CONTROL — the `forwardState:entry` check is live: the facade asks it.
      api.forwardState("fwd", { id: "7" });

      expect(seen).toStrictEqual(["forwardState:entry"]);
    });
  });
});
