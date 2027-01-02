// packages/react/tests/property/dom-utils/navigateWithHash-same-page.properties.ts

/**
 * `navigateWithHash` on a real router, against core's own `SAME_STATES`
 * decision (#3040).
 *
 * Query formats, path spellings, arrivals, links and the link's options are
 * drawn at random; the link always asks for a fragment the router does not
 * show. Whether core refuses the link's own navigation is answered by a second
 * router in the same state, with the same options; whether the link's values
 * match the page, by `isActiveRoute` asked before the click.
 *
 * - **No dead link:** the click commits a new state, from a 404 page too.
 * - **Values match:** the link's own values are navigated, with the page's
 *   query where it names none (#1925), and the bypass flags.
 * - **Core refuses, values differ:** the page is re-committed as it is.
 * - **Otherwise:** the link is navigated as written.
 * - **Another page of the URL shown** — an index route's parent, the route of a
 *   404 page's URL: the link opens it (#3320).
 * - **#1925 on the state's own link:** a link naming the state's route and
 *   params, and no query, keeps the state's query.
 */

import { fc, test } from "@fast-check/vitest";
import { createRouter, errorCodes, UNKNOWN_ROUTE } from "@real-router/core";
import { describe, expect, vi } from "vitest";

import { navigateWithHash } from "../../../src/dom-utils";

import type {
  NavigationOptions,
  Options,
  Params,
  Route,
  Router,
  SearchParams,
  State,
} from "@real-router/core";

const NUM_RUNS = { standard: 100 } as const;

const HASH = "reviews";

const BYPASS: NavigationOptions = { hash: HASH, force: true, hashChange: true };

const ROUTES: Route[] = [
  { name: "home", path: "/" },
  { name: "products", path: "/products?tags&q" },
  { name: "old", path: "/old", forwardTo: "products" },
  {
    name: "docs",
    path: "/docs?q&sort",
    children: [{ name: "index", path: "", defaultSearch: { sort: "asc" } }],
  },
  { name: "u", path: "/u/:id" },
  // No default tells the two apart: both print `/users`.
  { name: "users", path: "/users", children: [{ name: "index", path: "/" }] },
];

type Arrival =
  | string
  | readonly [string, Params, SearchParams]
  | { readonly notFound: string };

interface Link {
  name: string;
  params: Params;
  search: SearchParams | undefined;
}

interface Click {
  outcome: string;
  call: readonly unknown[] | undefined;
  before: State;
  after: State;
}

const arbOptions: fc.Arbitrary<Partial<Options>> = fc.record({
  queryParams: fc.record({
    arrayFormat: fc.constantFrom("none", "brackets", "index", "comma"),
    nullFormat: fc.constantFrom("default", "hidden"),
  }),
  trailingSlash: fc.constantFrom("preserve", "never", "always"),
  rewritePathOnMatch: fc.boolean(),
  queryParamsMode: fc.constantFrom("default", "strict", "loose"),
});

const arbArrival = fc.constantFrom<Arrival>(
  "/",
  "/products",
  "/products/",
  "/products?tags=a",
  "/products?q=x",
  "/products/?q=x",
  "/products?q=x&tags=a",
  "/products?tags[]=a",
  "/products?tags=a,b",
  "/old",
  "/docs",
  "/docs?q=x",
  "/u/7",
  "/users",
  ["users", {}, {}],
  ["products", {}, { tags: [] }],
  ["products", {}, { tags: null }],
  ["products", {}, { tags: ["a"], q: "x" }],
  ["docs.index", {}, { q: "x" }],
  ["u", { id: "7", tab: "settings" }, {}],
  { notFound: "/products" },
  { notFound: "/nowhere" },
);

const arbNotFound = fc.constantFrom<Arrival>(
  { notFound: "/products" },
  { notFound: "/old" },
  { notFound: "/docs" },
  { notFound: "/u/7" },
  { notFound: "/users" },
  { notFound: "/nowhere" },
);

// A page, and a link to another page that stands at its URL.
const arbOtherPage = fc.constantFrom<
  readonly [arrival: Arrival, name: string, params: Params]
>(
  ["/users", "users", {}],
  [["users", {}, {}], "users.index", {}],
  [{ notFound: "/users" }, "users", {}],
  [{ notFound: "/products" }, "products", {}],
  [{ notFound: "/u/7" }, "u", { id: "7" }],
);

const arbSearch = fc.constantFrom<SearchParams | undefined>(
  undefined,
  {},
  { tags: [] },
  { tags: null },
  { tags: [null] },
  { tags: "a" },
  { tags: ["a"] },
  { q: "x" },
  { tags: [], q: "x" },
);

// `reload` and `force` are what core reads before it compares paths.
const arbRouteOptions = fc.constantFrom<NavigationOptions | undefined>(
  undefined,
  { replace: true },
  { force: false },
  { force: true },
  { reload: false },
  { reload: true },
);

const arbLink: fc.Arbitrary<Link> = fc.oneof(
  fc.record({
    name: fc.constantFrom(
      "home",
      "products",
      "old",
      "docs",
      "docs.index",
      "users",
      "users.index",
    ),
    params: fc.constantFrom<Params>({}, { tab: "other" }),
    search: arbSearch,
  }),
  fc.record({
    name: fc.constant("u"),
    params: fc.constantFrom<Params>(
      { id: "7" },
      { id: "7", tab: "other" },
      { id: "8" },
    ),
    search: arbSearch,
  }),
);

async function startOn(
  options: Partial<Options>,
  arrival: Arrival,
): Promise<Router> {
  const router = createRouter(ROUTES, options);

  if (typeof arrival === "string") {
    await router.start(arrival);
  } else if ("notFound" in arrival) {
    await router.start("/");
    router.navigateToNotFound(arrival.notFound);
  } else {
    await router.start("/");
    await router.navigate(arrival[0], arrival[1], arrival[2]);
  }

  return router;
}

const matchesPage = (router: Router, link: Link): boolean =>
  router.isActiveRoute(
    link.name,
    link.params,
    link.search ?? router.getState()!.search,
    true,
    false,
  );

// Core's own answer, from a second router in the same state: does it refuse
// the link's own navigation as SAME_STATES?
async function coreRefuses(
  options: Partial<Options>,
  arrival: Arrival,
  link: Link,
  routeOptions: NavigationOptions | undefined,
): Promise<boolean> {
  const router = await startOn(options, arrival);

  try {
    await router.navigate(link.name, link.params, link.search, routeOptions);

    return false;
  } catch (error) {
    return (error as { code?: string }).code === errorCodes.SAME_STATES;
  } finally {
    router.dispose();
  }
}

async function click(
  router: Router,
  link: Link,
  routeOptions: NavigationOptions | undefined,
): Promise<Click> {
  const before = router.getState()!;
  const navigate = vi.spyOn(router, "navigate");
  let outcome = "navigated";

  try {
    await navigateWithHash(
      router,
      link.name,
      link.params,
      link.search,
      HASH,
      routeOptions,
    );
  } catch (error) {
    outcome = (error as { code?: string }).code ?? String(error);
  }

  expect(navigate).toHaveBeenCalledTimes(1);

  return {
    outcome,
    call: navigate.mock.calls[0],
    before,
    after: router.getState()!,
  };
}

const pageOf = (state: State): Pick<State, "name" | "params" | "search"> => ({
  name: state.name,
  params: state.params,
  search: state.search,
});

describe("navigateWithHash against core's SAME_STATES (#3040)", () => {
  test.prop(
    [arbOptions, fc.oneof(arbArrival, arbNotFound), arbLink, arbRouteOptions],
    { numRuns: NUM_RUNS.standard },
  )(
    "a link asking for another fragment commits a new state",
    async (options, arrival, link, routeOptions) => {
      const router = await startOn(options, arrival);

      try {
        const result = await click(router, link, routeOptions);

        expect({
          outcome: result.outcome,
          committed: result.after !== result.before,
        }).toStrictEqual({ outcome: "navigated", committed: true });
      } finally {
        router.dispose();
      }
    },
  );

  test.prop([arbOptions, arbArrival, arbLink, arbRouteOptions], {
    numRuns: NUM_RUNS.standard,
  })(
    "a link whose values match the page navigates with them and the page's query where it names none",
    async (options, arrival, link, routeOptions) => {
      const router = await startOn(options, arrival);

      try {
        fc.pre(matchesPage(router, link));

        const result = await click(router, link, routeOptions);

        expect({ outcome: result.outcome, call: result.call }).toStrictEqual({
          outcome: "navigated",
          call: [
            link.name,
            link.params,
            link.search ?? result.before.search,
            { ...routeOptions, ...BYPASS },
          ],
        });
      } finally {
        router.dispose();
      }
    },
  );

  test.prop([arbOptions, arbArrival, arbLink, arbRouteOptions], {
    numRuns: NUM_RUNS.standard,
    // Few inputs pass both preconditions. With the default limit on the skipped
    // ones, fast-check now and then gives up before the last run.
    maxSkipsPerRun: 1000,
  })(
    "where core refuses a link whose values differ, the page is re-committed as it is",
    async (options, arrival, link, routeOptions) => {
      const router = await startOn(options, arrival);

      try {
        const before = router.getState()!;

        fc.pre(!matchesPage(router, link));
        fc.pre(await coreRefuses(options, arrival, link, routeOptions));

        const result = await click(router, link, routeOptions);

        expect({
          outcome: result.outcome,
          call: result.call,
          page: pageOf(result.after),
        }).toStrictEqual({
          outcome: "navigated",
          call: [
            before.name,
            before.params,
            before.search,
            { ...routeOptions, ...BYPASS },
          ],
          page: pageOf(before),
        });
      } finally {
        router.dispose();
      }
    },
  );

  test.prop([arbOptions, arbArrival, arbLink, arbRouteOptions], {
    numRuns: NUM_RUNS.standard,
  })(
    "otherwise the link is navigated as written",
    async (options, arrival, link, routeOptions) => {
      const router = await startOn(options, arrival);

      try {
        fc.pre(!matchesPage(router, link));
        fc.pre(!(await coreRefuses(options, arrival, link, routeOptions)));

        const result = await click(router, link, routeOptions);

        expect({ outcome: result.outcome, call: result.call }).toStrictEqual({
          outcome: "navigated",
          call: [
            link.name,
            link.params,
            link.search,
            { ...routeOptions, hash: HASH },
          ],
        });
      } finally {
        router.dispose();
      }
    },
  );

  test.prop([arbOptions, arbNotFound, arbLink, arbRouteOptions], {
    numRuns: NUM_RUNS.standard,
  })(
    "on a 404 page the link is navigated as written",
    async (options, arrival, link, routeOptions) => {
      const router = await startOn(options, arrival);

      try {
        expect(router.getState()!.name).toBe(UNKNOWN_ROUTE);

        const result = await click(router, link, routeOptions);

        expect({ outcome: result.outcome, call: result.call }).toStrictEqual({
          outcome: "navigated",
          call: [
            link.name,
            link.params,
            link.search,
            { ...routeOptions, hash: HASH },
          ],
        });
      } finally {
        router.dispose();
      }
    },
  );

  test.prop([arbOptions, arbOtherPage, arbRouteOptions], {
    numRuns: NUM_RUNS.standard,
  })(
    "a link to another page of the URL shown opens that page",
    async (options, [arrival, name, params], routeOptions) => {
      const router = await startOn(options, arrival);

      try {
        expect(router.getState()!.name).not.toBe(name);

        const result = await click(
          router,
          { name, params, search: undefined },
          routeOptions,
        );

        expect({
          outcome: result.outcome,
          call: result.call,
          opened: result.after.name,
        }).toStrictEqual({
          outcome: "navigated",
          call: [name, params, undefined, { ...routeOptions, hash: HASH }],
          opened: name,
        });
      } finally {
        router.dispose();
      }
    },
  );

  test.prop([arbOptions, arbArrival, arbRouteOptions], {
    numRuns: NUM_RUNS.standard,
  })(
    "a link naming the state's own route and params, and no query, keeps the state's query",
    async (options, arrival, routeOptions) => {
      const router = await startOn(options, arrival);

      try {
        const before = router.getState()!;

        fc.pre(before.name !== UNKNOWN_ROUTE);

        const result = await click(
          router,
          { name: before.name, params: before.params, search: undefined },
          routeOptions,
        );

        expect({
          outcome: result.outcome,
          search: result.after.search,
        }).toStrictEqual({ outcome: "navigated", search: before.search });
      } finally {
        router.dispose();
      }
    },
  );
});
