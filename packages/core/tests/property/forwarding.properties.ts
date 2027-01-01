import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import { createRouter } from "@real-router/core";
import { getPluginApi, getRoutesApi } from "@real-router/core/api";

import { createFixtureRouter, createStartedRouter, NUM_RUNS } from "./helpers";

import type { Route, Router } from "@real-router/core";

describe("forwardState + Navigate Forwarding Properties", () => {
  it("terminality: forwardState result has no further forwardTo", () => {
    const router = createFixtureRouter();
    const pluginApi = getPluginApi(router);
    const routesApi = getRoutesApi(router);

    const result = pluginApi.forwardState("oldUsers", {});
    const targetRoute = routesApi.get(result.name);

    expect(targetRoute).toBeDefined();
    expect(targetRoute!.forwardTo).toBeUndefined();
  });

  it("idempotency: forwardState(forwardState(name).name) === forwardState(name)", () => {
    const router = createFixtureRouter();
    const pluginApi = getPluginApi(router);

    const first = pluginApi.forwardState("oldUsers", {});
    const second = pluginApi.forwardState(first.name, first.params);

    expect(second.name).toBe(first.name);
  });

  it("navigate follows forward: navigate('oldUsers') resolves to 'users'", async () => {
    const router = await createStartedRouter();

    const state = await router.navigate("oldUsers");

    expect(state.name).not.toBe("oldUsers");
    expect(state.name).toBe("users");

    router.stop();
  });

  it("params preserved through forwarding", () => {
    const router = createFixtureRouter();
    const pluginApi = getPluginApi(router);

    const result = pluginApi.forwardState("oldUsers", { extra: "value" });

    expect(result.params.extra).toBe("value");
  });
});

// =============================================================================
// Generative dynamic + mixed forwardTo chains (#916, LP1)
//
// The example tests above exercise only the static `forwardTo` chain in the
// fixture (`oldUsers → users`). Dynamic (`forwardFnMap`) and mixed
// `static → dynamic → static` chains had no generative coverage, so a subtle
// regression in `#resolveDynamicForward` — e.g. dropping its trailing-static
// follow (`forwardMap[current]`) — would survive this suite and only fail a
// hand-written functional fixture. These properties close that gap.
// =============================================================================

/** One hop in a generated forward chain: a static string or a dynamic callback. */
type Hop = "static" | "dynamic";

/**
 * Chain shape: 1–6 hops, each independently static or dynamic. Across runs this
 * yields pure-static, pure-dynamic, and every mixed ordering — notably
 * `static → dynamic → static` — so `#resolveDynamicForward` is driven through
 * both its dynamic walk (`forwardFnMap`) and its trailing-static follow
 * (`forwardMap[current]`) hop by hop.
 */
const arbForwardChainShape = fc.array(
  fc.constantFrom<Hop>("static", "dynamic"),
  { minLength: 1, maxLength: 6 },
);

/**
 * Build a router whose routes form one acyclic forward chain
 * `c0 → c1 → … → c{hops.length}`, terminating at a forwardTo-free route.
 * Hop `i` forwards to `c{i+1}` statically (`forwardTo: "c{i+1}"`) or dynamically
 * (`forwardTo: () => "c{i+1}"`) per `hops[i]`. The dynamic callbacks are
 * deterministic (ignore deps/params), as required by terminality/idempotency.
 */
function createChainRouter(hops: Hop[]): Router {
  const routes: Route[] = hops.map((hop, i) => {
    const next = `c${i + 1}`;

    return {
      name: `c${i}`,
      path: `/c${i}`,
      forwardTo: hop === "static" ? next : () => next,
    };
  });

  routes.push({ name: `c${hops.length}`, path: `/c${hops.length}` });

  return createRouter(routes);
}

describe("forwardState over generative dynamic + mixed chains (#916)", () => {
  test.prop([arbForwardChainShape], { numRuns: NUM_RUNS.standard })(
    "terminality (#1): any dynamic/mixed chain resolves to the forwardTo-free terminal",
    (hops) => {
      const router = createChainRouter(hops);
      const result = getPluginApi(router).forwardState("c0", {});
      const target = getRoutesApi(router).get(result.name);

      // Resolved to the terminal route, and that route has no further forwardTo.
      expect(result.name).toBe(`c${hops.length}`);
      expect(target).toBeDefined();
      expect(target!.forwardTo).toBeUndefined();
    },
  );

  test.prop([arbForwardChainShape], { numRuns: NUM_RUNS.standard })(
    "idempotency (#2): forwardState(forwardState(c0).name) === forwardState(c0)",
    (hops) => {
      const pluginApi = getPluginApi(createChainRouter(hops));

      const first = pluginApi.forwardState("c0", {});
      const second = pluginApi.forwardState(first.name, first.params);

      expect(second.name).toBe(first.name);
    },
  );
});

// =============================================================================
// Generative cycle detection (#4)
//
// The acyclic chains above prove termination; cycles are the other half of
// FORWARD_TERMINATION. A static forward cycle is opaque to nothing — it is
// resolved eagerly at build time (`refreshForwardMap` → `resolveForwardChain`)
// and rejected when the router is created. A dynamic cycle is opaque to the
// build (callbacks are not walked there) and is caught only when the chain is
// resolved at runtime (`#resolveDynamicForward`'s visited-set / MAX_DEPTH).
// These properties drive both detectors over generated cycle lengths (incl. the
// L=1 self-forward).
// =============================================================================

/** Cycle length: 1 (self-forward) … 6. */
const arbCycleLength = fc.integer({ min: 1, max: 6 });

/** Routes c0…c{L-1} forming a closed forward loop `c{i} → c{(i+1) mod L}`. */
function createCyclicRoutes(length: number, dynamic: boolean): Route[] {
  return Array.from({ length }, (_, i) => {
    const next = `c${(i + 1) % length}`;

    return {
      name: `c${i}`,
      path: `/c${i}`,
      forwardTo: dynamic ? () => next : next,
    };
  });
}

describe("forwardState cycle detection over generative cycles (#4)", () => {
  test.prop([arbCycleLength], { numRuns: NUM_RUNS.standard })(
    "static forward cycle is rejected at router creation",
    (length) => {
      expect(() => createRouter(createCyclicRoutes(length, false))).toThrow(
        /Circular forwardTo|maximum depth/,
      );
    },
  );

  test.prop([arbCycleLength], { numRuns: NUM_RUNS.standard })(
    "dynamic forward cycle throws when resolved by forwardState",
    (length) => {
      // Dynamic forwardTo is opaque to the build, so creation succeeds; the
      // cycle surfaces only when the chain is walked.
      const router = createRouter(createCyclicRoutes(length, true));

      expect(() => getPluginApi(router).forwardState("c0", {})).toThrow(
        /Circular forwardTo|maximum depth/,
      );
    },
  );
});

// =============================================================================
// A table is refused exactly when a route's URL cannot open the target of its
// static forwardTo (#2572)
//
// The oracle is the navigation itself, over the same table with each `forwardTo`
// spelled as a callback: registration does not judge a callback, and a
// navigation folds the same `defaultParams` along a chain of either kind. So the
// twin says which URLs of the table fail, and the property holds the refusal to
// that — one too many, one too few and one that names a healthy forward alike.
//
// The root path arrives after the table, as it has to in an application, and the
// router is started last: a param only the root path can bind is judged there.
// =============================================================================

/** What a route's path holds after its first segment, and the slots of its URL. */
const TAILS = {
  "": [],
  "/:x": ["x"],
  "/:x/:y": ["x", "y"],
  "/*y": ["y"],
  // A splat with a segment after it is in no URL.
  "/*x/tail": [],
} as const;

const arbForwardingRoute = fc.record({
  tail: fc.constantFrom(...(Object.keys(TAILS) as (keyof typeof TAILS)[])),
  query: fc.constantFrom("", "?x", "?y", "?x&y"),
  /** A `~` path starts the URL over, so it repeats the root path's param. */
  startsOver: fc.boolean(),
  defaults: fc.record(
    {
      x: fc.constantFrom("7", 0, false, "", null, undefined),
      y: fc.constantFrom("7", 0, false, "", null, undefined),
    },
    { requiredKeys: [] },
  ),
  /** How far down the table the forward leads, if it leads anywhere. */
  forwards: fc.constantFrom(0, 1, 1, 2),
});

const arbForwardingTable = fc.record({
  rows: fc.array(arbForwardingRoute, { minLength: 3, maxLength: 5 }),
  rootPath: fc.constantFrom("", "/:lang", "?x&y", "/:lang?y"),
});

type ForwardingTable =
  typeof arbForwardingTable extends fc.Arbitrary<infer T> ? T : never;

/** The table, each forward a name or a callback answering it. */
function forwardingRoutes(
  { rows, rootPath }: ForwardingTable,
  kind: Hop,
): (Route & { slots: readonly string[] })[] {
  return rows.map(({ tail, query, startsOver, defaults, forwards }, i) => {
    const target = forwards > 0 && i + forwards < rows.length;
    const next = `r${i + forwards}`;
    // A default may not name a query param of its own route that its URL holds in
    // no slot, and the root path declares its own for every route.
    const queryNames = `${query}${rootPath.split("?", 2)[1] ?? ""}`;
    const inPath: readonly string[] = TAILS[tail];
    const own = Object.entries(defaults).filter(
      ([key]) => !queryNames.includes(key) || inPath.includes(key),
    );

    return {
      name: `r${i}`,
      path: startsOver
        ? `~/r${i}/:lang${tail}${query}`
        : `/r${i}${tail}${query}`,
      slots: startsOver ? ["lang", ...TAILS[tail]] : TAILS[tail],
      defaultParams: Object.fromEntries(own),
      ...(target && { forwardTo: kind === "static" ? next : () => next }),
    };
  });
}

/** The routes a navigation enters by their own URL and cannot follow. */
function unfollowed(table: ForwardingTable): string[] {
  const routes = forwardingRoutes(table, "dynamic");
  const router = createRouter(
    routes.map(({ slots: _slots, ...route }) => route),
  );
  const api = getPluginApi(router);

  api.setRootPath(table.rootPath);

  return routes
    .filter(({ name, slots, forwardTo }) => {
      if (forwardTo === undefined) {
        return false;
      }

      const params = Object.fromEntries(
        ["lang", ...slots].map((slot) => [slot, "5"]),
      );

      try {
        return api.matchPath(router.buildPath(name, params)) === undefined;
      } catch {
        return true;
      }
    })
    .map(({ name }) => name);
}

interface TableRefusal {
  readonly door: "createRouter" | "setRootPath" | "start";
  readonly message: string;
}

/** What refuses the table on its way to a running router, if anything does. */
async function tableRefusal(
  table: ForwardingTable,
): Promise<TableRefusal | undefined> {
  let door: TableRefusal["door"] = "createRouter";

  try {
    const router = createRouter(
      forwardingRoutes(table, "static").map(
        ({ slots: _slots, ...route }) => route,
      ),
      { allowNotFound: true, logger: { level: "none" } },
    );

    door = "setRootPath";
    getPluginApi(router).setRootPath(table.rootPath);
    door = "start";
    await router.start("/none-of-the-table");
    router.dispose();

    return undefined;
  } catch (error) {
    return { door, message: (error as Error).message };
  }
}

/** The route a refusal calls the source of what stops the navigation. */
const blamedBy = (message: string): string | undefined =>
  /source route "(r\d)"|of route "(r\d)", whose `forwardTo`/u
    .exec(message)
    ?.slice(1)
    .find((name) => name !== undefined);

/**
 * Whether the root path could still fill the forward of `name`: it leads from a
 * route without `~` to one with it. The doors leave no other forward to `start()`.
 */
function isOpenToRootPath(table: ForwardingTable, name: string): boolean {
  const routes = new Map(
    forwardingRoutes(table, "static").map((route) => [route.name, route]),
  );
  const source = routes.get(name)!;
  let end = source;

  while (end.forwardTo !== undefined) {
    end = routes.get(end.forwardTo as string)!;
  }

  return !source.path.startsWith("~") && end.path.startsWith("~");
}

const SAMPLES = 1000;

/** How many of the samples meet each refusal, and each way a forward is filled. */
const reached = {
  "createRouter: unfilled": 0,
  "createRouter: misplaced": 0,
  "setRootPath: misplaced": 0,
  "start: unfilled": 0,
  "misplaced: a param of the URL": 0,
  "misplaced: a default": 0,
  "followed: through a default": 0,
  "followed: through the root path": 0,
  "followed: past a route on the way": 0,
};

type Reached = keyof typeof reached;

function refusedAs({ door, message }: TableRefusal): Reached[] {
  if (message.includes("requires params")) {
    return [`${door}: unfilled` as Reached];
  }

  return [
    `${door}: misplaced` as Reached,
    message.includes("given in the URL")
      ? "misplaced: a param of the URL"
      : "misplaced: a default",
  ];
}

/** What a table that is followed would lose without, one part at a time. */
function followedThrough(table: ForwardingTable): Reached[] {
  const withoutDefaults = {
    ...table,
    rows: table.rows.map((row) => ({ ...row, defaults: {} })),
  };
  const routes = forwardingRoutes(table, "static");
  const forwarding = new Set(
    routes
      .filter(({ forwardTo }) => forwardTo !== undefined)
      .map(({ name }) => name),
  );
  const ways: [Reached, boolean][] = [
    ["followed: through a default", unfollowed(withoutDefaults).length > 0],
    [
      "followed: through the root path",
      unfollowed({ ...table, rootPath: "" }).length > 0,
    ],
    [
      "followed: past a route on the way",
      routes.some(({ forwardTo }) => forwarding.has(forwardTo as string)),
    ],
  ];

  return ways.filter(([, met]) => met).map(([way]) => way);
}

describe("registration judges a static forward as the navigation will (#2572)", () => {
  test.prop([arbForwardingTable], { numRuns: NUM_RUNS.thorough })(
    "a table is refused exactly when a route's URL cannot open the target of its static forwardTo",
    async (table) => {
      const broken = unfollowed(table);
      const refusal = await tableRefusal(table);
      const blamed = blamedBy(refusal?.message ?? "");

      if (broken.length === 0) {
        expect(refusal).toBeUndefined();
      } else {
        expect(broken).toContain(blamed);
        expect(
          refusal?.door !== "start" || isOpenToRootPath(table, blamed!),
        ).toBe(true);
      }
    },
  );

  it("the tables meet each refusal at each door, and each way a forward is filled", async () => {
    for (const table of await fc.sample(arbForwardingTable, {
      numRuns: SAMPLES,
      seed: 2572,
    })) {
      const refusal = await tableRefusal(table);

      for (const met of refusal === undefined
        ? followedThrough(table)
        : refusedAs(refusal)) {
        reached[met]++;
      }
    }

    for (const [kind, count] of Object.entries(reached)) {
      expect({ kind, met: count >= SAMPLES / 100 }).toStrictEqual({
        kind,
        met: true,
      });
    }
  });
});
