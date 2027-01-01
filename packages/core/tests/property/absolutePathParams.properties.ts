import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import { createRouter } from "@real-router/core";
import { getPluginApi, getRoutesApi } from "@real-router/core/api";

import { NUM_RUNS } from "./helpers";

import type { Params, Route, Router } from "@real-router/core";

/**
 * The URL of a route carries every `:param` bound above it, by the root path or
 * by a route it is under, or registration refuses the table (#2570).
 *
 * ⚑ The oracle nests nothing. It spells the whole path of each route from the
 * definitions, from the nearest `~` path down, and registers that path alone, as
 * the one route of a router of its own. What the URL of that route reads back is
 * what the nested route's URL can carry, whatever registration decided.
 */

type Kind = "static" | "param" | "splat";

interface Level {
  readonly absolute: boolean;
  readonly kind: Kind;
  /** Which of the params bound above it a `~` path repeats, in order. */
  readonly repeats: readonly boolean[];
  /** Whether it repeats them last to first. */
  readonly reversed: boolean;
  /** Whether a repeat that ends the path is a splat. */
  readonly asSplat: boolean;
  /** Whether the path declares a query name of its own. */
  readonly query: boolean;
}

interface Table {
  readonly rootPath: string;
  readonly levels: readonly Level[];
}

const MAX_DEPTH = 4;

const tableArbitrary: fc.Arbitrary<Table> = fc.record({
  rootPath: fc.constantFrom("", "", "/app", "/:r", "/app/:r", "?q"),
  levels: fc.array(
    fc.record({
      absolute: fc.boolean(),
      kind: fc.constantFrom<Kind>("static", "static", "param", "splat"),
      // `true` more often: a chain is accepted only when no `~` path in it
      // leaves a param out.
      repeats: fc.array(fc.constantFrom(true, true, true, false), {
        minLength: MAX_DEPTH,
        maxLength: MAX_DEPTH,
      }),
      reversed: fc.boolean(),
      asSplat: fc.constantFrom(true, true, false),
      query: fc.boolean(),
    }),
    { minLength: 1, maxLength: MAX_DEPTH },
  ),
});

/** One route of the chain, with everything the oracle asks about it. */
interface Spelled {
  readonly name: string;
  readonly path: string;
  /** The whole path, spelled as a route of its own would declare it. */
  readonly whole: string;
  /** Every `:param` bound above it, with the nearest whole path that binds it. */
  readonly above: ReadonlyMap<string, string>;
  /** The names its `~` path repeats. */
  readonly repeated: readonly string[];
}

/** The segments of a level: a static one, the repeated params, and its own. */
function segmentsOf(
  { kind, asSplat }: Level,
  i: number,
  repeated: readonly string[],
): string[] {
  const own = { static: [], param: [`:p${i}`], splat: [`*w${i}`] }[kind];
  const segments = [`d${i}`, ...repeated.map((name) => `:${name}`), ...own];

  if (asSplat && kind === "static" && repeated.length > 0) {
    segments[segments.length - 1] = `*${repeated.at(-1)}`;
  }

  return segments;
}

/**
 * Each level starts with a static segment of its own, so no two routes of a
 * chain compete for one URL, and binds a name of its own, so a path repeats a
 * param only where a `~` path is told to.
 */
function spell({ rootPath, levels }: Table): Spelled[] {
  const routes: Spelled[] = [];
  let whole = rootPath.startsWith("?") ? "" : rootPath;
  let above = new Map(whole.endsWith(":r") ? [["r", whole]] : []);

  for (const [i, level] of levels.entries()) {
    const kept = level.absolute
      ? [...above.keys()].filter((_name, at) => level.repeats[at])
      : [];
    const repeated = level.reversed ? kept.toReversed() : kept;
    const segments = segmentsOf(level, i, repeated);
    const path = `/${segments.join("/")}`;
    const marker = level.absolute ? "~" : "";
    const query = level.query ? `?q${i}` : "";

    whole = level.absolute ? path : whole + path;
    routes.push({
      name: levels
        .slice(0, i + 1)
        .map((_level, at) => `n${at}`)
        .join("."),
      path: `${marker}${path}${query}`,
      whole,
      above,
      repeated,
    });

    // A name goes to the end when a nearer path binds it again.
    above = new Map(above);

    for (const segment of segments.filter((text) => text.startsWith(":"))) {
      above.delete(segment.slice(1));
      above.set(segment.slice(1), whole);
    }
  }

  return routes;
}

const nested = (routes: readonly Spelled[], i = 0): Route[] =>
  i === routes.length
    ? []
    : [
        {
          name: `n${i}`,
          path: routes[i].path,
          children: nested(routes, i + 1),
        },
      ];

/** The root path goes in first, so one call judges the whole table. */
function register({ rootPath }: Table, routes: readonly Spelled[]): Router {
  const router = createRouter();

  getPluginApi(router).setRootPath(rootPath);
  getRoutesApi(router).add(nested(routes));

  return router;
}

const valuesOf = (routes: readonly Spelled[]): Params =>
  Object.fromEntries([
    ["r", "v-r"],
    ...routes.flatMap((_route, i) => [
      [`p${i}`, `v-${i}`],
      [`w${i}`, `a/${i}`],
    ]),
  ]);

/** The params of `above` that the URL `router` builds for `name` reads back without. */
function lostBy(
  router: Router,
  name: string,
  above: Spelled["above"],
  values: Params,
): string[] {
  const state = getPluginApi(router).matchPath(router.buildPath(name, values));

  expect(state?.name).toBe(name);

  return [...above.keys()].filter(
    (param) => state?.params[param] !== values[param],
  );
}

const sorted = (names: readonly string[]): string[] =>
  names.toSorted((a, b) => a.localeCompare(b));

/** The names of the params the URL of `whole` carries, as the one route of a router. */
function carriedBy(whole: string, values: Params): string[] {
  const router = createRouter([{ name: "only", path: whole }]);
  const state = getPluginApi(router).matchPath(
    router.buildPath("only", values),
  );

  expect(state?.name).toBe("only");

  return sorted(Object.keys(state?.params ?? {}));
}

interface Dropping {
  readonly route: Spelled;
  readonly lost: readonly string[];
}

/** What the oracle says of each route: the params its whole path leaves out. */
function droppedBy(routes: readonly Spelled[]): Dropping[] {
  const values = valuesOf(routes);

  return routes
    .map((route) => ({
      route,
      lost: lostBy(
        createRouter([{ name: "only", path: route.whole }]),
        "only",
        route.above,
        values,
      ),
    }))
    .filter(({ lost }) => lost.length > 0);
}

function refusalOf(run: () => unknown): string | undefined {
  try {
    run();
  } catch (error) {
    return (error as Error).message;
  }

  return undefined;
}

describe("a route's URL carries every param bound above it (#2570)", () => {
  test.prop([tableArbitrary], { numRuns: NUM_RUNS.thorough })(
    "a table is refused exactly when a route drops one, and the refusal names the first that does",
    (table) => {
      const routes = spell(table);
      const [first] = droppedBy(routes);
      const refusal = refusalOf(() => register(table, routes));

      if (first === undefined) {
        expect(refusal).toBeUndefined();

        return;
      }

      const { name, path, above } = first.route;
      const lost = first.lost
        .map((param) => `':${param}' (bound by "${above.get(param)}")`)
        .join(", ");

      expect(refusal).toContain(
        `Path "${path}" of route "${name}" drops ${lost}: `,
      );
    },
  );

  test.prop([tableArbitrary], { numRuns: NUM_RUNS.thorough })(
    "every route of an accepted table reads its own URL back with all of them",
    (table) => {
      const routes = spell(table);

      fc.pre(droppedBy(routes).length === 0);

      const router = register(table, routes);
      const values = valuesOf(routes);

      for (const { name, above } of routes) {
        expect(lostBy(router, name, above, values)).toStrictEqual([]);
      }
    },
  );

  test.prop([tableArbitrary], { numRuns: NUM_RUNS.thorough })(
    "the codec report lists the params each route's URL carries, each once (#2578)",
    (table) => {
      const routes = spell(table);

      fc.pre(droppedBy(routes).length === 0);

      const router = register(table, routes);
      const api = getPluginApi(router);
      const values = valuesOf(routes);
      const listed: string[][] = [];

      api.subscribeDiagnostic("CODEC_ROUND_TRIP", (_state, _codec, slots) => {
        listed.push(sorted(slots));
      });

      for (const { name } of routes) {
        getRoutesApi(router).update(name, {
          decodeParams: (channels) => channels,
        });
        api.buildNavigationState(name, values);
      }

      expect(listed).toStrictEqual(
        routes.map(({ whole }) => carriedBy(whole, values)),
      );
    },
  );

  test.prop([tableArbitrary], { numRuns: NUM_RUNS.thorough })(
    "two states of a route differ, by default, in a param its URL carries and in no other, but for the root path's (#2578)",
    (table) => {
      const routes = spell(table);

      fc.pre(droppedBy(routes).length === 0);

      const router = register(table, routes);
      const { makeState } = getPluginApi(router);
      const values = valuesOf(routes);

      for (const [i, { name, whole }] of routes.entries()) {
        const startsOver = table.levels
          .slice(0, i + 1)
          .some(({ absolute }) => absolute);
        const decisive = Object.keys(values).filter(
          (param) =>
            !router.areStatesEqual(
              makeState(name, values),
              makeState(name, { ...values, [param]: "other" }),
            ),
        );

        expect(sorted(decisive)).toStrictEqual(
          carriedBy(whole, values).filter(
            (param) => startsOver || param !== "r",
          ),
        );
      }
    },
  );

  it("the generator reaches a loss and a repeat of every kind", async () => {
    const SAMPLES = 1000;
    const reached = {
      "a route's param dropped by a `~` path": 0,
      "the root path's param dropped by a `~` path": 0,
      "a param dropped below a `~` path that repeats it as a splat": 0,
      "a route's param repeated in an accepted table": 0,
      "the root path's param repeated in an accepted table": 0,
      "a param repeated as a splat in an accepted table": 0,
      "a param repeated beside a query name in an accepted table": 0,
    };
    const count = (kind: keyof typeof reached, hit: boolean): void => {
      reached[kind] += Number(hit);
    };

    for (const table of await fc.sample(tableArbitrary, {
      numRuns: SAMPLES,
      seed: 2570,
    })) {
      const routes = spell(table);
      const [first] = droppedBy(routes);

      if (first === undefined) {
        const repeating = routes.filter(({ repeated }) => repeated.length > 0);
        const names = repeating.flatMap(({ repeated }) => repeated);

        count(
          "a route's param repeated in an accepted table",
          names.some((name) => name !== "r"),
        );
        count(
          "the root path's param repeated in an accepted table",
          names.includes("r"),
        );
        count(
          "a param repeated as a splat in an accepted table",
          repeating.some(({ path }) => /\*[pr]/u.test(path)),
        );
        count(
          "a param repeated beside a query name in an accepted table",
          repeating.some(({ path }) => path.includes("?")),
        );

        continue;
      }

      const byAbsolutePath = first.route.path.startsWith("~");

      count(
        "a route's param dropped by a `~` path",
        byAbsolutePath && first.lost.some((name) => name !== "r"),
      );
      count(
        "the root path's param dropped by a `~` path",
        byAbsolutePath && first.lost.includes("r"),
      );
      count(
        "a param dropped below a `~` path that repeats it as a splat",
        !byAbsolutePath,
      );
    }

    expect(
      Object.entries(reached).filter(([, hits]) => hits < SAMPLES / 50),
    ).toStrictEqual([]);
  });
});
