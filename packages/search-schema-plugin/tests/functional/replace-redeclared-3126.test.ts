import { createRouter } from "@real-router/core";
import { getPluginApi, getRoutesApi } from "@real-router/core/api";
import { afterEach, describe, expect, it, vi } from "vitest";

import { searchSchemaPlugin } from "@real-router/search-schema-plugin";

import type { LogCallback, Route, Router } from "@real-router/core";
import type { StandardSchemaV1 } from "@real-router/search-schema-plugin";
import type { Mock } from "vitest";

/**
 * `replace()` hands the router a whole new table, and HMR declares its routes
 * again under the names they had — names that land in neither `added` nor
 * `removed` of the event. The dev-time `defaultSearch` check judges the new
 * table as `usePlugin()` judges one from scratch (#3126).
 */
const CONTEXT = "search-schema-plugin";

/** The head of the check's warning; its group is the route's name. */
const WARNING = /^Route "([^"]+)": defaultSearch does not pass searchSchema /;

/** A schema that accepts `sort` only when it is one of `allowed`. */
function accepting(...allowed: readonly string[]): StandardSchemaV1 {
  return {
    "~standard": {
      version: 1,
      vendor: "test",
      validate: (value) => {
        const { sort } = value as { sort?: unknown };

        return typeof sort === "string" && allowed.includes(sort)
          ? { value }
          : { issues: [{ message: "sort is not allowed", path: ["sort"] }] };
      },
    },
  };
}

/** A route whose `defaultSearch` is `{ sort }`, judged by `accepting(...allowed)`. */
function route(
  name: string,
  sort: string,
  allowed: readonly string[],
  children?: Route[],
): Route {
  return {
    name,
    path: `/${name}?sort`,
    defaultSearch: { sort },
    searchSchema: accepting(...allowed),
    ...(children === undefined ? {} : { children }),
  };
}

const routers: Router[] = [];

/** A router on `routes`, its messages recorded, with the plugin in mode "development" — the default. */
function registered(routes: Route[]): {
  router: Router;
  callback: Mock<LogCallback>;
} {
  const callback = vi.fn<LogCallback>();
  const router = createRouter(routes, {
    logger: { level: "none", callbackIgnoresLevel: true, callback },
  });

  routers.push(router);
  router.usePlugin(searchSchemaPlugin());

  return { router, callback };
}

/**
 * Every message the router logged: the route a warning of the check names, or
 * the message itself — so a listener error core logs fails the comparison too.
 */
function reported(callback: Mock<LogCallback>): string[] {
  return callback.mock.calls.map(([level, context, message]) => {
    const match = WARNING.exec(message);

    return level === "warn" && context === CONTEXT && match
      ? match[1]
      : `${level} [${context}] ${message}`;
  });
}

describe("the dev-time defaultSearch check on a tree mutation (#3126)", () => {
  afterEach(() => {
    for (const router of routers.splice(0)) {
      router.dispose();
    }
  });

  it.each<{
    cell: string;
    before: () => Route[];
    after: () => Route[];
    warned: readonly string[];
  }>([
    {
      cell: "a route declared again with a default its schema rejects",
      before: () => [route("a", "date", ["date"])],
      after: () => [route("a", "price", ["date"])],
      warned: ["a"],
    },
    {
      cell: "a route declared again with a schema that rejects its default",
      before: () => [route("a", "date", ["date"])],
      after: () => [route("a", "date", ["price"])],
      warned: ["a"],
    },
    {
      cell: "a child declared again with a default its schema rejects",
      before: () => [
        route("p", "date", ["date"], [route("c", "date", ["date"])]),
      ],
      after: () => [
        route("p", "date", ["date"], [route("c", "price", ["date"])]),
      ],
      warned: ["p.c"],
    },
    {
      cell: "a parent and its child declared again, both rejected",
      before: () => [
        route("p", "date", ["date"], [route("c", "date", ["date"])]),
      ],
      after: () => [
        route("p", "price", ["date"], [route("c", "price", ["date"])]),
      ],
      warned: ["p", "p.c"],
    },
    {
      cell: "a parent declared again beside a child of a new name",
      before: () => [route("p", "date", ["date"])],
      after: () => [
        route("p", "price", ["date"], [route("c", "date", ["date"])]),
      ],
      warned: ["p"],
    },
    {
      cell: "a route declared again beside a route of a new name",
      before: () => [route("a", "date", ["date"])],
      after: () => [
        route("a", "price", ["date"]),
        route("b", "price", ["date"]),
      ],
      warned: ["a", "b"],
    },
    {
      cell: "a route declared again as rejected as it was",
      before: () => [route("a", "price", ["date"])],
      after: () => [route("a", "price", ["date"])],
      warned: ["a"],
    },
    {
      cell: "control: a route of a new name — the event reaches the check",
      before: () => [route("a", "date", ["date"])],
      after: () => [route("b", "price", ["date"])],
      warned: ["b"],
    },
    {
      cell: "control: a route declared again with a default its schema now accepts — nothing to report",
      before: () => [route("a", "price", ["date"])],
      after: () => [route("a", "price", ["price"])],
      warned: [],
    },
  ])(
    "replace() judges the whole new table: $cell",
    ({ before, after, warned }) => {
      const { router, callback } = registered(before());

      callback.mockClear();
      getRoutesApi(router).replace(after());

      expect(reported(callback)).toStrictEqual(warned);
      // The control arm: `usePlugin()` on the same table, from scratch.
      expect(reported(registered(after()).callback)).toStrictEqual(warned);
    },
  );

  it("add() judges the routes it adds, not the table they join", () => {
    const { router, callback } = registered([route("a", "price", ["date"])]);

    callback.mockClear();
    getRoutesApi(router).add([route("b", "price", ["date"])]);

    expect(reported(callback)).toStrictEqual(["b"]);
  });

  it("remove() and a root move judge nothing", () => {
    const { router, callback } = registered([
      route("a", "price", ["date"]),
      route("b", "date", ["date"]),
    ]);

    // The control: the router records, and a walk of the table would report `a`.
    expect(reported(callback)).toStrictEqual(["a"]);

    callback.mockClear();
    getRoutesApi(router).remove("b");
    getPluginApi(router).setRootPath("/app");

    expect(reported(callback)).toStrictEqual([]);
  });
});
