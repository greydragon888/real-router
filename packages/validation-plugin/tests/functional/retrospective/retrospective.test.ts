import { createRouter } from "@real-router/core";
import { cloneRouter } from "@real-router/core/api";
import { describe, it, expect } from "vitest";

import { validationPlugin } from "@real-router/validation-plugin";

import type { Options, Route, Router } from "@real-router/core";

/**
 * The retrospective pass: what `usePlugin` refuses about a router core already
 * built. Each cell builds the router with bare core, which accepts the shape,
 * and installs the plugin, which refuses it under the package's name.
 *
 * ⚠ What core refuses at construction never reaches the pass, so it has no
 * cell here: a route without a name or with a non-string path, a forwardTo
 * cycle or a chain past core's depth, a parameter name a route declares twice,
 * and a falsy default bag, which core drops.
 */
function install(
  routes: Route[],
  options?: Partial<Options>,
  dependencies?: Record<string, unknown>,
): Router {
  const router = createRouter(routes, options, dependencies as never);

  router.usePlugin(validationPlugin());

  return router;
}

describe("forwardTo targets", () => {
  it("passes a router that forwards nowhere, and one whose target exists", () => {
    expect(() => install([{ name: "home", path: "/home" }])).not.toThrow();
    expect(() =>
      install([
        { name: "home", path: "/home", forwardTo: "about" },
        { name: "about", path: "/about" },
      ]),
    ).not.toThrow();
  });

  it("refuses a target the tree does not hold", () => {
    expect(() =>
      install([{ name: "home", path: "/home", forwardTo: "nonexistent" }]),
    ).toThrow(
      new Error(
        '[validation-plugin] validateForwardToConsistency: forwardTo target "nonexistent" does not exist in tree (source route: "home")',
      ),
    );
  });

  it("refuses a target that requires params the source lacks", () => {
    expect(() =>
      install([
        { name: "home", path: "/home", forwardTo: "product" },
        { name: "product", path: "/product/:id" },
      ]),
    ).toThrow(
      '[validation-plugin] validateForwardToConsistency: forwardTo target "product" requires params [id] not available in source route "home"',
    );
  });

  it("a splat is a param like any other: a target requiring one the source lacks is refused", () => {
    expect(() =>
      install([
        { name: "home", path: "/home", forwardTo: "files" },
        { name: "files", path: "/files/*path" },
      ]),
    ).toThrow(/requires params \[path] not available in source route "home"/);
  });

  it("passes a target whose params the source has", () => {
    expect(() =>
      install([
        { name: "user", path: "/user/:id", forwardTo: "product" },
        { name: "product", path: "/product/:id" },
      ]),
    ).not.toThrow();
  });
});

describe("route properties", () => {
  function transpiledDecoder() {
    return "__awaiter";
  }

  it.each([
    [
      "an async decoder",
      { decodeParams: async (channels: unknown) => channels },
      '[validation-plugin] Route "item" decoder cannot be async',
    ],
    [
      "an async encoder",
      { encodeParams: async (channels: unknown) => channels },
      '[validation-plugin] Route "item" encoder cannot be async',
    ],
    [
      "a transpiled async decoder",
      { decodeParams: transpiledDecoder },
      '[validation-plugin] Route "item" decoder cannot be async',
    ],
  ])("refuses %s", (_label, codec, message) => {
    expect(() =>
      install([{ name: "item", path: "/item/:id", ...codec } as never]),
    ).toThrow(new TypeError(message));
  });

  it("passes sync codecs", () => {
    expect(() =>
      install([
        {
          name: "item",
          path: "/item/:id",
          decodeParams: (channels) => channels,
          encodeParams: (channels) => channels,
        },
      ]),
    ).not.toThrow();
  });

  it("refuses a default bag that is not a plain object, naming what it is", () => {
    expect(() =>
      install([{ name: "home", path: "/home", defaultParams: [] as never }]),
    ).toThrow(
      '[validation-plugin] validateRoutePropertiesStore: route "home" defaultParams must be a plain object, got array',
    );
  });

  it("names a nested route by its full name", () => {
    expect(() =>
      install([
        {
          name: "parent",
          path: "/parent",
          children: [
            { name: "child", path: "/child", defaultSearch: 5 as never },
          ],
        },
      ]),
    ).toThrow(
      '[validation-plugin] validateRoutePropertiesStore: route "parent.child" defaultSearch must be a plain object, got number',
    );
  });

  it("passes default bags that are plain objects", () => {
    expect(() =>
      install([
        {
          name: "home",
          path: "/home",
          defaultParams: { tab: "overview" },
          defaultSearch: { q: "x" },
        },
      ]),
    ).not.toThrow();
  });
});

describe("the resolved limits", () => {
  const routes: Route[] = [{ name: "home", path: "/home" }];

  it("passes integer limits", () => {
    expect(() =>
      install(routes, { limits: { maxDependencies: 100, maxPlugins: 50 } }),
    ).not.toThrow();
  });

  // ⚑ Core coerces a limit once, at construction (#1875): `undefined`, `"abc"`
  // and `{}` become `NaN`, which is `typeof "number"`, and `1.5` and `Infinity`
  // stay what they are. The pass judges what core resolved, so it is the first
  // refusal of each.
  it.each([
    ["a string that is no number", "abc", "NaN"],
    ["an object", {}, "NaN"],
    ["an explicit undefined", undefined, "NaN"],
    ["a fraction", 1.5, "1.5"],
    ["Infinity", Number.POSITIVE_INFINITY, "Infinity"],
  ])("refuses %s", (_label, value, resolved) => {
    expect(() =>
      install(routes, { limits: { maxDependencies: value as never } }),
    ).toThrow(
      new TypeError(
        `[validation-plugin] validateDependenciesStructure: deps.limits.maxDependencies must be an integer, got ${resolved}`,
      ),
    );
  });
});

describe("the dependency count", () => {
  const routes: Route[] = [{ name: "home", path: "/home" }];
  const deps = (count: number): Record<string, unknown> =>
    Object.fromEntries(Array.from({ length: count }, (_, i) => [`dep${i}`, i]));

  it("refuses a store strictly over maxDependencies", () => {
    expect(() =>
      install(routes, { limits: { maxDependencies: 3 } }, deps(4)),
    ).toThrow(
      new RangeError(
        "[validation-plugin] validateLimitsConsistency: dependency count (4) exceeds maxDependencies limit (3)",
      ),
    );
  });

  // #1225 — the live limiter counts BEFORE the insert, so a store may reach
  // exactly maxDependencies; the pass judges committed state, and every
  // `cloneRouter` of an at-limit base runs it again.
  it("passes a store at maxDependencies, and its clone", () => {
    const base = install(routes, { limits: { maxDependencies: 3 } }, deps(3));

    expect(() => cloneRouter(base)).not.toThrow();
  });

  it("a limit of 0 means no cap", () => {
    expect(() =>
      install(routes, { limits: { maxDependencies: 0 } }, deps(5)),
    ).not.toThrow();
  });
});

describe("a configured default route", () => {
  const routes: Route[] = [
    { name: "home", path: "/home" },
    { name: "about", path: "/about" },
  ];

  it("passes a name the tree holds, and none", () => {
    expect(() => install(routes, { defaultRoute: "home" })).not.toThrow();
    expect(() => install(routes, { defaultRoute: "" })).not.toThrow();
  });

  it("refuses a name the tree does not hold, under the package name", () => {
    expect(() => install(routes, { defaultRoute: "missing" })).toThrow(
      new Error(
        '[validation-plugin] defaultRoute resolved to non-existent route: "missing"',
      ),
    );
  });

  it("a callback's answer is judged at navigateToDefault, naming that door", async () => {
    const router = install(routes, { defaultRoute: () => "missing" });

    await router.start("/home");

    await expect(router.navigateToDefault()).rejects.toThrow(
      new Error(
        '[router.navigateToDefault] defaultRoute callback resolved to non-existent route: "missing"',
      ),
    );

    router.stop();
  });

  it("a callback answering a name the tree holds navigates", async () => {
    const router = install(routes, { defaultRoute: () => "about" });

    await router.start("/home");

    await expect(router.navigateToDefault()).resolves.toMatchObject({
      name: "about",
    });

    router.stop();
  });
});
