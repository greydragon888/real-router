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
