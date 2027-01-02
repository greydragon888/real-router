import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import { createRouter } from "@real-router/core";
import {
  cloneRouter,
  getDependenciesApi,
  getRoutesApi,
} from "@real-router/core/api";

import {
  arbSegmentName,
  ROUTES,
  FIXTURE_ROUTE_NAMES,
  NUM_RUNS,
} from "./helpers";

import type { Route, Router, RouterError, State } from "@real-router/core";

/** Few names, so that a drawn default often meets a route, or nearly does. */
const arbShortName = fc.constantFrom("a", "b", "ab");

/** Up to three levels of routes without params, each at its name as a path. */
const arbTable = (depth: number): fc.Arbitrary<Route[]> =>
  fc.uniqueArray(
    fc
      .record({
        name: arbShortName,
        children: depth > 1 ? arbTable(depth - 1) : fc.constant<Route[]>([]),
      })
      .map(({ name, children }): Route => ({
        name,
        path: `/${name}`,
        children,
      })),
    { selector: ({ name }) => name, maxLength: 3 },
  );

const arbFullName = fc
  .array(arbShortName, { minLength: 1, maxLength: 3 })
  .map((segments) => segments.join("."));

/** A table and the string `defaultRoute` declared beside it. */
const DECLARED = [arbTable(3), arbFullName] as const;

const QUIET = { logger: { level: "none" } } as const;

/** The page a started router opens on `go`, or the code it refuses with. */
async function openedBy(
  router: Router,
  go: (router: Router) => Promise<State>,
): Promise<string> {
  await router.start("/");

  return go(router).then(
    ({ name }) => name,
    (error: unknown) => (error as RouterError).code,
  );
}

const withStart = (drawn: readonly Route[]): Route[] => [
  { name: "start", path: "/" },
  ...structuredClone([...drawn]),
];

/** What the table answers to `name` when the application asks for it itself. */
const openedByName = (drawn: readonly Route[], name: string): Promise<string> =>
  openedBy(createRouter(withStart(drawn), QUIET), (router) =>
    router.navigate(name),
  );

const REFUSED = "refused where it is declared";

/** What a router declared with the default and its clone open by it. */
async function openedByDefault(
  drawn: readonly Route[],
  defaultRoute: string,
): Promise<readonly string[]> {
  let router: Router;

  try {
    router = createRouter(withStart(drawn), { ...QUIET, defaultRoute });
  } catch (error) {
    const { message } = error as Error;
    const words = `[router] defaultRoute "${defaultRoute}" does not exist`;

    return [message.startsWith(words) ? REFUSED : message];
  }

  const clone = cloneRouter(router);

  return Promise.all(
    [router, clone].map((each) =>
      openedBy(each, (started) => started.navigateToDefault()),
    ),
  );
}

describe("createRouter Properties", () => {
  it("no-args: returns valid unstarted router", () => {
    const router = createRouter();

    expect(router.isActive()).toBe(false);
    expect(router.getState()).toBeUndefined();
  });

  test.prop([fc.uniqueArray(arbSegmentName, { minLength: 1, maxLength: 5 })], {
    numRuns: NUM_RUNS.standard,
  })("all provided routes are registered", (names) => {
    fc.pre(names.every((n) => !FIXTURE_ROUTE_NAMES.includes(n as never)));

    const routes = names.map((n) => ({ name: n, path: `/${n}` }));
    const router = createRouter(routes);
    const routesApi = getRoutesApi(router);

    for (const name of names) {
      expect(routesApi.has(name)).toBe(true);
    }
  });

  it("dependencies are accessible via getDependenciesApi", () => {
    const deps = { apiUrl: "https://example.com", debug: true };
    const router = createRouter(ROUTES, {}, deps as never);
    const depsApi = getDependenciesApi(router);

    expect(depsApi.get("apiUrl" as never)).toBe("https://example.com");
    expect(depsApi.get("debug" as never)).toBe(true);
  });

  test.prop([...DECLARED], { numRuns: NUM_RUNS.standard })(
    "a string defaultRoute is refused exactly when the table cannot open it (#3516)",
    async (drawn, defaultRoute) => {
      const opened = await openedByName(drawn, defaultRoute);

      await expect(openedByDefault(drawn, defaultRoute)).resolves.toStrictEqual(
        opened === "ROUTE_NOT_FOUND" ? [REFUSED] : [defaultRoute, defaultRoute],
      );
    },
  );

  it("CONTROL — a drawn default is both held and missing (#3516)", async () => {
    const SAMPLES = 400;
    const seen = new Map<string, number>();

    for (const [drawn, defaultRoute] of await fc.sample(fc.tuple(...DECLARED), {
      numRuns: SAMPLES,
      seed: 3516,
    })) {
      const opened = await openedByName(drawn, defaultRoute);
      const held = defaultRoute.includes(".") ? "a held child" : "held";
      const arm = opened === defaultRoute ? held : opened;

      seen.set(arm, (seen.get(arm) ?? 0) + 1);
    }

    expect(new Set(seen.keys())).toStrictEqual(
      new Set(["held", "a held child", "ROUTE_NOT_FOUND"]),
    );
    expect(Math.min(...seen.values())).toBeGreaterThan(SAMPLES / 20);
  });
});
