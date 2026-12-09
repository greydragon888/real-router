import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import { describe, expect, it } from "vitest";

import { persistentParamsPluginFactory } from "../../src";

import type { PersistentParamsConfig } from "../../src";
import type { Params, Route, Router } from "@real-router/core";

/**
 * The plugin checks and stores the keys it tracks, and no others (#2939). A
 * route's own `params` — a path slot its codec decodes into a `Date` or an
 * object, a key the route declares nowhere (#1579) — hold state values bare
 * core carries, so every door accepts them with the plugin as it does without
 * it. A path slot named like a tracked key is the route's, not the plugin's:
 * its value is never persisted.
 */

const DAY: Route = {
  name: "day",
  path: "/day/:day",
  decodeParams: ({ params, search }) => ({
    params: { ...params, day: new Date(`${params.day}T00:00:00.000Z`) },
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

const FILTER: Route = {
  name: "filter",
  path: "/filter/:f",
  decodeParams: ({ params, search }) => ({
    params: { ...params, f: JSON.parse(params.f) as Params },
    search,
  }),
  encodeParams: ({ params, search }) => ({
    params: {
      ...params,
      f: typeof params.f === "string" ? params.f : JSON.stringify(params.f),
    },
    search,
  }),
};

/** A slot named like the tracked key, decoded into an array. */
const LOCALE: Route = {
  name: "locale",
  path: "/locale/:lang",
  decodeParams: ({ params, search }) => ({
    params: { ...params, lang: params.lang.split("-") },
    search,
  }),
  encodeParams: ({ params, search }) => ({
    params: {
      ...params,
      lang: Array.isArray(params.lang)
        ? params.lang
            .filter((part): part is string => typeof part === "string")
            .join("-")
        : params.lang,
    },
    search,
  }),
};

/** A slot its codec reads with `Number()`: a malformed URL decodes into `NaN`. */
const COUNT: Route = {
  name: "count",
  path: "/count/:n",
  decodeParams: ({ params, search }) => ({
    params: { ...params, n: Number(params.n) },
    search,
  }),
  encodeParams: ({ params, search }) => ({
    params: {
      ...params,
      n: typeof params.n === "number" ? String(params.n) : params.n,
    },
    search,
  }),
};

const ROUTES: Route[] = [
  { name: "home", path: "/" },
  { name: "list", path: "/list" },
  { name: "item", path: "/item/:id" },
  { name: "orgs", path: "/orgs/:org" },
  { name: "docs", path: "/docs/:lang" },
  { name: "guide", path: "/guide/:lang", defaultParams: { lang: "en" } },
  DAY,
  FILTER,
  LOCALE,
  COUNT,
];

function makeRouter(config?: PersistentParamsConfig): Router {
  const router = createRouter(ROUTES, { defaultRoute: "home" });

  if (config !== undefined) {
    router.usePlugin(persistentParamsPluginFactory(config));
  }

  return router;
}

type Door = readonly [
  door: string,
  run: (router: Router, name: string, params: Params, url?: string) => unknown,
];

const DOORS: readonly Door[] = [
  [
    "navigate",
    async (router, name, params) => {
      await router.start("/");

      const state = await router.navigate(name, params);

      return state.path;
    },
  ],
  ["buildPath", (router, name, params) => router.buildPath(name, params)],
  [
    "canNavigateTo",
    (router, name, params) => router.canNavigateTo(name, params),
  ],
  [
    "buildNavigationState",
    (router, name, params) =>
      getPluginApi(router).buildNavigationState(name, params)?.path,
  ],
];

const URL_DOORS: readonly Door[] = [
  [
    "start",
    async (router, _name, _params, url) => {
      const state = await router.start(url);

      return state.path;
    },
  ],
  [
    "matchPath",
    (router, _name, _params, url) => getPluginApi(router).matchPath(url!)?.path,
  ],
];

type Row = readonly [
  label: string,
  name: string,
  params: Params,
  url: string | undefined,
];

const ROWS: readonly Row[] = [
  [
    "a path slot decoded into a Date",
    "day",
    { day: new Date("2024-03-15T00:00:00.000Z") },
    "/day/2024-03-15",
  ],
  [
    "a path slot decoded into an object",
    "filter",
    { f: { a: 1 } },
    `/filter/${encodeURIComponent('{"a":1}')}`,
  ],
  [
    "a slot named like the tracked key, decoded into an array",
    "locale",
    { lang: ["de", "AT"] },
    "/locale/de-AT",
  ],
  ["a path slot decoded into NaN", "count", { n: Number.NaN }, "/count/abc"],
  [
    "a key the route declares nowhere, holding an object",
    "item",
    { id: "7", meta: { from: "list" } },
    undefined,
  ],
  [
    "a key the route declares nowhere, holding an array",
    "item",
    { id: "7", meta: ["a", "b"] },
    undefined,
  ],
  [
    "a key the route declares nowhere, holding null",
    "item",
    { id: "7", meta: null },
    undefined,
  ],
];

const CELLS = ROWS.flatMap(([label, name, params, url]) =>
  [...DOORS, ...(url === undefined ? [] : URL_DOORS)].map(
    ([door, run]) => [`${door} — ${label}`, run, name, params, url] as const,
  ),
);

describe("#2939 — a route's own params are not the plugin's", () => {
  it("covers every row through every door it has", () => {
    // A literal: a row or a door list that goes missing fails here instead of
    // leaving `it.each` with fewer cells. 7 rows × 4 doors + 4 URL rows × 2.
    expect(CELLS).toHaveLength(36);
  });

  it.each(CELLS)(
    "%s: the plugin tracking `lang` answers what bare core answers",
    async (_cell, run, name, params, url) => {
      const bare = await run(makeRouter(), name, params, url);
      const withPlugin = await run(makeRouter(["lang"]), name, params, url);

      expect([undefined, false]).not.toContain(bare);
      expect(withPlugin).toStrictEqual(bare);
    },
  );
});

describe("#2939 — buildPath ignores a defined value under a tracked name in the path bag of a route with no slot under it", () => {
  // Core ignores a declared query name there at `buildPath` and `navigate`
  // refuses it, so the href prints the stored value. The string row is the
  // CONTROL: the other two threw while the plugin checked the whole bag.
  it.each([
    ["a string", "fr"],
    ["null", null],
    ["an object", { a: 1 }],
  ] as const)("%s: the href prints the stored value", (_label, value) => {
    const router = makeRouter({ lang: "en" });

    expect(router.buildPath("list", { lang: value })).toBe("/list?lang=en");
  });
});

describe("#2939 — a tracked value is read from the query channel's own keys", () => {
  // `Object.prototype` answers for these names, and tracking them is
  // supported: a read not gated by `hasOwn` finds the prototype's member on a
  // navigation that does not carry the key. A function is not a value the
  // plugin stores (#3159); the last cell puts a string there, which it would.
  it.each(["toString", "valueOf", "constructor", "hasOwnProperty"])(
    "tracking `%s` survives a navigation that does not carry it",
    async (name) => {
      const router = makeRouter([name]);

      await router.start("/");

      const state = await router.navigate("list");

      expect(state.context.persistentParams).toStrictEqual({
        [name]: undefined,
      });
    },
  );

  it("a string an application put on `Object.prototype` under a tracked name is not stored", async () => {
    const router = makeRouter(["lang"]);
    let committed: Awaited<ReturnType<Router["navigate"]>> | undefined;

    await router.start("/");
    Object.defineProperty(Object.prototype, "lang", {
      value: "de",
      configurable: true,
    });

    try {
      committed = await router.navigate("list");
    } finally {
      Reflect.deleteProperty(Object.prototype, "lang");
    }

    expect(committed.context.persistentParams).toStrictEqual({
      lang: undefined,
    });
  });
});

describe("#2939 — a path slot named like a tracked key is not persisted", () => {
  it("navigating to the slot's route persists nothing", async () => {
    const router = makeRouter(["org"]);

    await router.start("/");
    await router.navigate("orgs", { org: "acme" });

    const next = await router.navigate("list");

    expect(next.path).toBe("/list");
  });

  it("starting on the slot's URL persists nothing", async () => {
    const router = makeRouter(["org"]);

    await router.start("/orgs/acme");

    const next = await router.navigate("list");

    expect(next.path).toBe("/list");
  });

  it("a removal on the slot's route removes the key", async () => {
    const router = makeRouter({ lang: "en" });

    await router.start("/");
    await router.navigate("docs", { lang: "de" }, { lang: undefined });

    const next = await router.navigate("home");

    expect(next.path).toBe("/");
    expect(next.context.persistentParams).toStrictEqual({});
  });

  it("a path-bag `undefined` on the slot's route resets the slot, not the stored value", async () => {
    // On a route without the slot the same spelling is a removal request —
    // `search-channel-injection.test.ts` holds that cell.
    const router = makeRouter({ lang: "fr" });

    await router.start("/");

    const href = router.buildPath("guide", { lang: undefined });
    const reset = await router.navigate("guide", { lang: undefined });
    const next = await router.navigate("list");

    expect(reset.params).toStrictEqual({ lang: "en" });
    expect(href).toBe("/guide/en?lang=fr");
    expect(reset.path).toBe("/guide/en?lang=fr");
    expect(next.path).toBe("/list?lang=fr");
  });

  it("a state committed by navigateToState is judged by its query channel alone", async () => {
    const commit = async (name: string, params: Params, path: string) => {
      const router = makeRouter({ org: "x" });
      const api = getPluginApi(router);

      await router.start("/");
      await api.navigateToState(api.makeState(name, params, {}, path));

      return router.getState()?.context.persistentParams;
    };

    const control = await commit("list", {}, "/list");
    const onSlot = await commit("orgs", { org: "acme" }, "/orgs/acme");

    expect(control).toStrictEqual({});
    expect(onSlot).toStrictEqual(control);
  });

  it("CONTROL — a stored value rides the slot's route in the query channel and stays stored", async () => {
    const router = makeRouter({ org: "x" });

    await router.start("/");

    const onOrgs = await router.navigate("orgs", { org: "acme" });

    const next = await router.navigate("list");

    expect(onOrgs.search).toStrictEqual({ org: "x" });
    expect(next.path).toBe("/list?org=x");
  });
});
