import { describe, expect, it } from "vitest";

import { createRouter, errorCodes, UNKNOWN_ROUTE } from "@real-router/core";
import {
  getLifecycleApi,
  getPluginApi,
  getRoutesApi,
} from "@real-router/core/api";

import type { Route, Router, State } from "@real-router/core";

// One address can belong to several pages: the 404 and a route added after it,
// a catch-all and the route it stood in for, an index route and its parent. The
// router shows one of them, and a navigation to another one opens it (#3320).

const HOME: Route = { name: "home", path: "/" };
const REPORT: Route = { name: "report", path: "/:id" };
const SUMMARY: Route = { name: "summary", path: "/summary" };
const CATCH_ALL: Route = { name: "notFound", path: "/*rest" };
const USERS: Route = {
  name: "users",
  path: "/users",
  children: [
    { name: "index", path: "/" },
    { name: "view", path: "/:id" },
    { name: "new", path: "/new" },
  ],
};

const reports = (...children: Route[]): Route => ({
  name: "reports",
  path: "/reports",
  children,
});

const addToReports = (router: Router, route: Route): void => {
  getRoutesApi(router).add([route], { parent: "reports" });
};

const notFoundAt = (router: Router, path: string): State =>
  getPluginApi(router).makeState(UNKNOWN_ROUTE, {}, {}, path);

interface Pair {
  readonly title: string;
  readonly routes: readonly Route[];
  /** Leaves the router on the page `shown` names. */
  readonly show: (router: Router) => Promise<unknown>;
  readonly shown: string;
  readonly ask: (router: Router) => Promise<State>;
}

const showReportAdded = async (router: Router): Promise<void> => {
  await router.start("/reports/q3");
  addToReports(router, REPORT);
};

const askReport = (router: Router): Promise<State> =>
  router.navigate("reports.report", { id: "q3" });

const OTHER_PAGES: readonly (Pair & { readonly opens: string })[] = [
  {
    title: "the 404, and the route add() brought",
    routes: [HOME, reports()],
    show: showReportAdded,
    shown: UNKNOWN_ROUTE,
    ask: askReport,
    opens: "reports.report",
  },
  {
    title: "the 404, and the route add() brought, by the state of the address",
    routes: [HOME, reports()],
    show: showReportAdded,
    shown: UNKNOWN_ROUTE,
    ask: (router) =>
      getPluginApi(router).navigateToState(
        getPluginApi(router).matchPath("/reports/q3")!,
      ),
    opens: "reports.report",
  },
  {
    title:
      "the 404, and the route add() brought, by the reading of the address",
    routes: [HOME, reports()],
    show: showReportAdded,
    shown: UNKNOWN_ROUTE,
    ask: (router) => getPluginApi(router).readPath("/reports/q3").navigate(),
    opens: "reports.report",
  },
  {
    title: "the 404 a page showed for itself, and that page",
    routes: [HOME, reports(REPORT)],
    show: async (router) => {
      await router.start("/reports/q3");
      router.navigateToNotFound();
    },
    shown: UNKNOWN_ROUTE,
    ask: askReport,
    opens: "reports.report",
  },
  {
    title: "the 404 of the default page, and navigateToDefault()",
    routes: [HOME],
    show: async (router) => {
      await router.start("/");
      router.navigateToNotFound();
    },
    shown: UNKNOWN_ROUTE,
    ask: (router) => router.navigateToDefault(),
    opens: "home",
  },
  {
    title: "a catch-all, and the route add() brought",
    routes: [HOME, reports(), CATCH_ALL],
    show: showReportAdded,
    shown: "notFound",
    ask: askReport,
    opens: "reports.report",
  },
  {
    title: "a param route, and the static one add() brought",
    routes: [HOME, reports(REPORT)],
    show: async (router) => {
      await router.start("/reports/summary");
      addToReports(router, SUMMARY);
    },
    shown: "reports.report",
    ask: (router) => router.navigate("reports.summary"),
    opens: "reports.summary",
  },
  {
    title: "a static route, and the param one that prints its address",
    routes: [HOME, USERS],
    show: (router) => router.start("/users/new"),
    shown: "users.new",
    ask: (router) => router.navigate("users.view", { id: "new" }),
    opens: "users.view",
  },
  {
    title: "an index route, and its parent",
    routes: [HOME, USERS],
    show: (router) => router.start("/users"),
    shown: "users.index",
    ask: (router) => router.navigate("users"),
    opens: "users",
  },
  {
    title: "a parent, and its index route",
    routes: [HOME, USERS],
    show: async (router) => {
      await router.start("/");
      await router.navigate("users");
    },
    shown: "users",
    ask: (router) => router.navigate("users.index"),
    opens: "users.index",
  },
  {
    title: "a route, and the 404 of its address",
    routes: [HOME, reports(REPORT)],
    show: (router) => router.start("/reports/q3"),
    shown: "reports.report",
    ask: (router) =>
      getPluginApi(router).navigateToState(notFoundAt(router, "/reports/q3")),
    opens: UNKNOWN_ROUTE,
  },
];

const THE_PAGE_SHOWN: readonly Pair[] = [
  {
    title: "a route",
    routes: [HOME, reports(REPORT)],
    show: (router) => router.start("/reports/q3"),
    shown: "reports.report",
    ask: askReport,
  },
  {
    title: "a route, with a key its path does not print",
    routes: [HOME, reports(REPORT)],
    show: (router) => router.start("/reports/q3"),
    shown: "reports.report",
    ask: (router) =>
      router.navigate("reports.report", { id: "q3", extra: "1" }),
  },
  {
    title: "a catch-all",
    routes: [HOME, CATCH_ALL],
    show: (router) => router.start("/nowhere"),
    shown: "notFound",
    ask: (router) => router.navigate("notFound", { rest: "nowhere" }),
  },
  {
    title: "the 404",
    routes: [HOME],
    show: (router) => router.start("/nowhere"),
    shown: UNKNOWN_ROUTE,
    ask: (router) =>
      getPluginApi(router).navigateToState(notFoundAt(router, "/nowhere")),
  },
];

/** A router that shows the page the pair starts from. */
async function showing({ routes, show, shown }: Pair): Promise<Router> {
  const router = createRouter([...routes], {
    defaultRoute: "home",
    allowNotFound: true,
  });

  await show(router);

  expect(router.getState()?.name).toBe(shown);

  return router;
}

describe("a navigation to the address shown (#3320)", () => {
  it("the tables hold every pair", () => {
    expect(OTHER_PAGES).toHaveLength(11);
    expect(THE_PAGE_SHOWN).toHaveLength(4);
  });

  it.each(OTHER_PAGES)("opens the other page: $title", async (pair) => {
    const router = await showing(pair);
    const { path } = router.getState()!;
    const heard: (string | undefined)[][] = [];

    router.subscribe(({ route, previousRoute }) => {
      heard.push([previousRoute?.name, route.name]);
    });

    const state = await pair.ask(router);

    expect(state).toMatchObject({ name: pair.opens, path });
    expect(router.getState()).toBe(state);
    expect(heard).toStrictEqual([[pair.shown, pair.opens]]);
  });

  it.each(THE_PAGE_SHOWN)("refuses the page shown: $title", async (pair) => {
    const router = await showing(pair);
    const shown = router.getState();

    await expect(pair.ask(router)).rejects.toMatchObject({
      code: errorCodes.SAME_STATES,
    });
    expect(router.getState()).toBe(shown);
  });

  it("asks the guard of the route on the way from the 404 of its address", async () => {
    const router = await showing(OTHER_PAGES[0]);
    const shown = router.getState();
    let open = false;

    getLifecycleApi(router).addActivateGuard(
      "reports.report",
      () => () => open,
    );

    await expect(askReport(router)).rejects.toMatchObject({
      code: errorCodes.CANNOT_ACTIVATE,
    });
    expect(router.getState()).toBe(shown);

    open = true;

    await expect(askReport(router)).resolves.toMatchObject({
      name: "reports.report",
      transition: { from: UNKNOWN_ROUTE, replace: true },
    });
  });
});
