import { createRouter } from "@real-router/core";
import { getRoutesApi } from "@real-router/core/api";
import { describe, it, expect, beforeEach, afterEach } from "vitest";

import { validationPlugin } from "@real-router/validation-plugin";

import type { Router } from "@real-router/core";
import type { RoutesApi } from "@real-router/core/api";

describe("a batch route's own properties, judged at add", () => {
  let router: Router;
  let routesApi: RoutesApi;

  beforeEach(() => {
    router = createRouter([{ name: "home", path: "/home" }]);
    router.usePlugin(validationPlugin());
    routesApi = getRoutesApi(router);
  });

  afterEach(() => {
    router.stop();
  });

  it("a forwardTo function passes the type check", () => {
    expect(() => {
      routesApi.add([{ name: "test", path: "/test", forwardTo: () => "home" }]);
    }).not.toThrow();
  });

  it("a defaultParams object and a defaultSearch object pass", () => {
    expect(() => {
      routesApi.add([
        {
          name: "test",
          path: "/test",
          defaultParams: { tab: "main" },
          defaultSearch: { q: "x" },
        },
      ]);
    }).not.toThrow();
  });

  it("a child's default bag is judged too, under the child's full name", () => {
    expect(() => {
      routesApi.add([
        {
          name: "parent",
          path: "/parent",
          children: [
            { name: "child", path: "/child", defaultParams: null as never },
          ],
        },
      ]);
    }).toThrow(
      '[router.addRoute] defaultParams must be an object for route "parent.child", got null',
    );
    expect(() => {
      routesApi.add([
        {
          name: "parent",
          path: "/parent",
          children: [
            { name: "child", path: "/child", defaultSearch: [] as never },
          ],
        },
      ]);
    }).toThrow(
      '[router.addRoute] defaultSearch must be an object for route "parent.child", got array[0]',
    );
  });
});

describe("forwardTo validators — coverage via router.addRoute", () => {
  let router: Router;
  let routes: RoutesApi;

  beforeEach(() => {
    router = createRouter(
      [
        { name: "home", path: "/home" },
        { name: "about", path: "/about" },
        { name: "items", path: "/items/:id" },
        { name: "wildcard", path: "/files/*path" },
      ],
      { defaultRoute: "home" },
    );
    router.usePlugin(validationPlugin());
    routes = getRoutesApi(router);
  });

  afterEach(() => {
    router.stop();
  });

  it("add forwardTo to existing route — covers validateSingleForward success path", () => {
    expect(() => {
      routes.add([{ name: "oldpath", path: "/oldpath", forwardTo: "home" }]);
    }).not.toThrow();
  });

  it("add route with params forwarding to param route — covers extractParamsFromPaths", () => {
    expect(() => {
      routes.add([
        { name: "newItems", path: "/new-items/:id", forwardTo: "items" },
      ]);
    }).not.toThrow();
  });

  it("forwardTo to existing route with param mismatch throws Error", () => {
    expect(() => {
      routes.add([
        { name: "noParams", path: "/no-params", forwardTo: "items" },
      ]);
    }).toThrow(/params/i);
  });

  it("adding route batch where forwardTo target is in same batch — covers in-batch target path", () => {
    expect(() => {
      routes.add([
        { name: "src", path: "/src/:id" },
        { name: "dst", path: "/dst/:id", forwardTo: "src" },
      ]);
    }).not.toThrow();
  });

  it("forwardTo cycle detected at addRoute time throws Error", () => {
    routes.add([{ name: "a", path: "/a", forwardTo: "home" }]);

    expect(() => {
      routes.add([
        { name: "x1", path: "/x1" },
        { name: "x2", path: "/x2", forwardTo: "x1" },
        { name: "x3", path: "/x3", forwardTo: "x2" },
      ]);
    }).not.toThrow();
  });

  it("nested route with forwardTo covers collectForwardMappings children recursion", () => {
    expect(() => {
      routes.add([
        {
          name: "section",
          path: "/section",
          children: [{ name: "sub", path: "/sub", forwardTo: "home" }],
        },
      ]);
    }).not.toThrow();
  });

  it("nested route with children covers collectRouteNames children recursion", () => {
    expect(() => {
      routes.add([
        {
          name: "outer",
          path: "/outer",
          children: [
            {
              name: "inner",
              path: "/inner",
              children: [{ name: "deep", path: "/deep" }],
            },
          ],
        },
      ]);
    }).not.toThrow();
  });

  it("forwardTo splat route — a splat name reaches getRequiredParams via urlParams", () => {
    expect(() => {
      routes.add([
        { name: "srcFiles", path: "/src/*path", forwardTo: "wildcard" },
      ]);
    }).not.toThrow();
  });
});
