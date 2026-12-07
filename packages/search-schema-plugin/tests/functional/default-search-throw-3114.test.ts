import { createRouter } from "@real-router/core";
import { cloneRouter, getRoutesApi } from "@real-router/core/api";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { searchSchemaPlugin } from "@real-router/search-schema-plugin";

import type { Route, Router } from "@real-router/core";
import type {
  SearchSchemaPluginOptions,
  StandardSchemaV1,
  StandardSchemaV1Result,
} from "@real-router/search-schema-plugin";

/**
 * The dev-time `defaultSearch` check reports a schema that throws on a route's
 * default as it reports one that rejects: a `warn` naming the route, with the
 * schema's error, and the door goes on (#3114). zod answers a throw in a
 * transform or a refinement with a rejected Promise; a hand-written schema,
 * for one, throws it.
 */

const ERROR = new Error("schema failure");

/** The line logged with the error a schema threw on `route`'s default. */
const threw = (route: string): string =>
  `[search-schema-plugin] Route "${route}": the schema threw on defaultSearch.`;

/** The line logged with the error a rejected answer carries (#2851). */
const rejected = (route: string): string =>
  `[search-schema-plugin] Route "${route}": the schema threw on defaultSearch — ~standard.validate() answered with a rejected Promise, as zod does when a transform or a refinement throws.`;

/** A schema whose every run answers what `answer` returns. */
function answering(answer: () => unknown): StandardSchemaV1 {
  return {
    "~standard": {
      version: 1,
      vendor: "test",
      validate: () => answer() as StandardSchemaV1Result,
    },
  };
}

const throwing = (): StandardSchemaV1 =>
  answering(() => {
    throw ERROR;
  });

const CHANNELS = [
  { channel: "throws", schema: throwing, message: threw },
  {
    channel: "rejects",
    schema: () => answering(() => Promise.reject(ERROR)),
    message: rejected,
  },
] as const;

const DEVELOPMENT: SearchSchemaPluginOptions = { mode: "development" };

const routers: Router[] = [];

/** A router over `routes` with the plugin registered; disposed after the cell. */
function registered(
  routes: readonly Route[],
  options: SearchSchemaPluginOptions = DEVELOPMENT,
): Router {
  const router = createRouter([{ name: "home", path: "/" }, ...routes]);

  routers.push(router);
  router.usePlugin(searchSchemaPlugin(options));

  return router;
}

/** Route `name`, whose `defaultSearch` the check runs `searchSchema` on. */
const withDefault = (name: string, searchSchema: StandardSchemaV1): Route => ({
  name,
  path: `/${name}?q`,
  defaultSearch: { q: "x" },
  searchSchema,
});

/** Each door that runs the check on route "a", and how many times it does. */
const DOORS: readonly {
  readonly door: string;
  readonly act: (schema: () => StandardSchemaV1) => void;
  readonly checks: number;
}[] = [
  {
    door: "usePlugin",
    act: (schema) => {
      registered([withDefault("a", schema())]);
    },
    checks: 1,
  },
  {
    door: "usePlugin with onError",
    act: (schema) => {
      registered([withDefault("a", schema())], {
        mode: "development",
        onError: (_route, params) => params,
      });
    },
    checks: 1,
  },
  {
    door: "getRoutesApi().add",
    act: (schema) => {
      getRoutesApi(registered([])).add(withDefault("a", schema()));
    },
    checks: 1,
  },
  {
    door: "getRoutesApi().replace",
    act: (schema) => {
      getRoutesApi(registered([])).replace([
        { name: "home", path: "/" },
        withDefault("a", schema()),
      ]);
    },
    checks: 1,
  },
  {
    door: "getRoutesApi().update",
    act: (schema) => {
      getRoutesApi(
        registered([{ name: "a", path: "/a?q", searchSchema: schema() }]),
      ).update("a", { defaultSearch: { q: "x" } });
    },
    checks: 1,
  },
  {
    // One plugin instance checks the same route twice.
    door: "getRoutesApi().update, twice",
    act: (schema) => {
      const routes = getRoutesApi(
        registered([{ name: "a", path: "/a?q", searchSchema: schema() }]),
      );

      routes.update("a", { defaultSearch: { q: "x" } });
      routes.update("a", { defaultSearch: { q: "y" } });
    },
    checks: 2,
  },
  {
    // The base takes the route by `add`, which runs the check; the clone runs
    // the plugin's factory, and with it the check over the whole tree.
    door: "cloneRouter",
    act: (schema) => {
      const base = registered([]);

      getRoutesApi(base).add(withDefault("a", schema()));
      routers.push(cloneRouter(base));
    },
    checks: 2,
  },
];

/** The plugin's own calls of a spied `console` method — core logs some failures as well. */
function pluginCalls(spy: { mock: { calls: unknown[][] } }): unknown[][] {
  return spy.mock.calls.filter(([message]) =>
    String(message).startsWith("[search-schema-plugin]"),
  );
}

/** Waits a macrotask, so the plugin's handler of a rejected answer has run. */
async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

let consoleError: ReturnType<typeof vi.spyOn>;
let consoleWarn: ReturnType<typeof vi.spyOn>;

describe("search-schema-plugin — the defaultSearch check reports a schema that throws as one that rejects (#3114)", () => {
  beforeEach(() => {
    consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    for (const router of routers.splice(0)) {
      router.dispose();
    }
  });

  describe.each(CHANNELS)(
    "a schema that $channel on defaultSearch",
    ({ schema, message }) => {
      it.each(DOORS)(
        "$door: the door goes on, and each check is one warning with the schema's error",
        async ({ act, checks }) => {
          act(schema);
          await flush();

          expect(pluginCalls(consoleWarn)).toStrictEqual(
            Array.from({ length: checks }, () => [message("a"), ERROR]),
          );
          expect(consoleError).not.toHaveBeenCalled();
        },
      );
    },
  );

  describe("the check goes on past a schema that throws", () => {
    const ISSUES = [{ message: "invalid", path: ["q"] }];
    const WARNINGS = [
      [threw("a"), ERROR],
      [
        expect.stringMatching(
          /^\[search-schema-plugin\] Route "b": defaultSearch does not pass searchSchema /,
        ),
        ISSUES,
      ],
    ];
    const rejectedWithIssues = (): Route =>
      withDefault(
        "b",
        answering(() => ({ issues: ISSUES })),
      );

    it("usePlugin: the routes after it are checked", () => {
      registered([withDefault("a", throwing()), rejectedWithIssues()]);

      expect(pluginCalls(consoleWarn)).toStrictEqual(WARNINGS);
    });

    it("getRoutesApi().add: the routes added with it are checked", () => {
      getRoutesApi(registered([])).add([
        withDefault("a", throwing()),
        rejectedWithIssues(),
      ]);

      expect(pluginCalls(consoleWarn)).toStrictEqual(WARNINGS);
      expect(consoleError).not.toHaveBeenCalled();
    });
  });

  describe("the warning carries the route's full name and what the schema threw", () => {
    it("a TypeError of a hand-written schema that reads a numeric default as text, on a nested route", () => {
      // The field assumes a string, and the default is a number.
      const trimming: StandardSchemaV1 = {
        "~standard": {
          version: 1,
          vendor: "test",
          validate: (input) => ({
            value: { q: (input as { readonly q: string }).q.trim() },
          }),
        },
      };

      registered([
        {
          name: "users",
          path: "/users",
          children: [
            {
              name: "search",
              path: "/search?q",
              defaultSearch: { q: 1 },
              searchSchema: trimming,
            },
          ],
        },
      ]);

      expect(pluginCalls(consoleWarn)).toStrictEqual([
        [threw("users.search"), expect.any(TypeError)],
      ]);
    });

    it("a value that is not an Error is handed over as it was thrown", () => {
      const thrown = { reason: "not an Error" };

      registered([
        withDefault(
          "a",
          answering(() => {
            // eslint-disable-next-line @typescript-eslint/only-throw-error -- a schema may throw any value
            throw thrown;
          }),
        ),
      ]);

      const calls = pluginCalls(consoleWarn);

      expect(calls).toStrictEqual([[threw("a"), thrown]]);
      expect(calls[0][1]).toBe(thrown);
    });
  });

  it("an answer that is not a Standard Schema result is outside the catch: on add, core logs the refusal as a listener error (#2851)", () => {
    getRoutesApi(registered([])).add(
      withDefault(
        "a",
        answering(() => ({})),
      ),
    );

    expect(consoleError).toHaveBeenCalledWith(
      "[router] Error in listener for TREE_CHANGED:",
      expect.any(TypeError),
    );
    expect(pluginCalls(consoleWarn)).toStrictEqual([]);
  });

  it('mode "production" runs no check: nothing is logged (control)', () => {
    registered([withDefault("a", throwing())], { mode: "production" });

    expect(consoleWarn).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
  });
});
