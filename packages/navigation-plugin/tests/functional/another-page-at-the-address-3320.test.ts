import {
  createRouter,
  errorCodes,
  RouterError,
  UNKNOWN_ROUTE,
} from "@real-router/core";
import { getLifecycleApi, getRoutesApi } from "@real-router/core/api";
import { afterEach, describe, expect, it, vi } from "vitest";

import { navigationPluginFactory } from "@real-router/navigation-plugin";

import { MockNavigateEvent, MockNavigation } from "../helpers/mockNavigation";
import { createMockNavigationBrowser } from "../helpers/testUtils";

import type { NavigationOptions, Route, Router } from "@real-router/core";

// The router can show a page that its address does not open: a page that found
// its record missing shows the 404 in its place, `navigate()` opens the parent
// of an index route. What an application or another script writes to the history
// at that address keeps the page; a link to the address opens the address, as a
// document load does. A navigation to another page of it takes the entry
// (#3320).

const ORIGIN = "http://localhost";

const REPORT: Route = { name: "report", path: "/reports/:id" };
const USERS: Route = {
  name: "users",
  path: "/users",
  children: [{ name: "index", path: "/" }],
};

interface Page {
  readonly title: string;
  readonly routes: readonly Route[];
  readonly url: string;
  /** Leaves the router on the page `shown` names, at `url`. */
  readonly show: (router: Router) => Promise<unknown>;
  readonly shown: string;
  /** The page the address opens. */
  readonly opens: string;
}

const PAGES: readonly Page[] = [
  {
    title: "the 404 a page showed in its place",
    routes: [REPORT],
    url: "/reports/q3",
    show: async (router) => {
      await router.start("/reports/q3");
      router.navigateToNotFound();
    },
    shown: UNKNOWN_ROUTE,
    opens: "report",
  },
  {
    title: "the 404 of an address whose route came after it",
    routes: [],
    url: "/reports/q3",
    show: async (router) => {
      await router.start("/reports/q3");
      getRoutesApi(router).add([REPORT]);
    },
    shown: UNKNOWN_ROUTE,
    opens: "report",
  },
  {
    title: "the parent of an index route",
    routes: [USERS],
    url: "/users",
    show: async (router) => {
      await router.start("/users");
      await router.navigate("users");
    },
    shown: "users",
    opens: "users.index",
  },
];

interface Write {
  readonly write: string;
  readonly make: (mock: MockNavigation, url: string) => Promise<unknown>;
  /** How many navigations it makes, each of which the plugin intercepts. */
  readonly navigations: number;
  /** What the address bar holds after it, next to the page's URL. */
  readonly fragment?: string;
}

const WRITES: readonly Write[] = [
  {
    write: "history.pushState() of the URL",
    make: (mock, url) => mock.historyPushState(url).finished,
    navigations: 1,
  },
  {
    write: "history.replaceState() of the URL",
    make: (mock, url) => mock.historyReplaceState(url).finished,
    navigations: 1,
  },
  {
    write: "history.replaceState() of a fragment",
    make: (mock, url) => mock.historyReplaceState(`${url}#part`).finished,
    navigations: 1,
    fragment: "#part",
  },
  {
    write: "the Back that closes a dialog",
    make: async (mock, url) => {
      await mock.historyPushState(url).finished;

      return mock.back().finished;
    },
    navigations: 2,
  },
  {
    write: "the Forward that opens the dialog again",
    make: async (mock, url) => {
      await mock.historyPushState(url).finished;
      await mock.back().finished;

      return mock.forward().finished;
    },
    navigations: 3,
  },
];

const routers: Router[] = [];

async function showing(page: Page): Promise<{
  router: Router;
  mock: MockNavigation;
  url: string;
  /** What `onTransitionError` has heard since the page is shown. */
  refusals: unknown[];
}> {
  const url = `${ORIGIN}${page.url}`;
  const mock = new MockNavigation(url);
  const router = createRouter([{ name: "home", path: "/" }, ...page.routes], {
    allowNotFound: true,
  });

  routers.push(router);
  router.usePlugin(
    navigationPluginFactory({}, createMockNavigationBrowser(mock)),
  );
  await page.show(router);

  expect(router.getState()).toMatchObject({ name: page.shown, path: page.url });
  expect(mock.currentUrl).toBe(url);

  const refusals: unknown[] = [];

  router.usePlugin(() => ({
    onTransitionError: (_to, _from, error) => {
      refusals.push((error as RouterError).code);
    },
  }));

  return { router, mock, url, refusals };
}

describe("the tables of #3320", () => {
  it("hold every page and every event", () => {
    expect(PAGES).toHaveLength(3);
    expect(WRITES).toHaveLength(5);
  });
});

describe("a page its address does not open (#3320)", () => {
  afterEach(() => {
    for (const router of routers.splice(0)) {
      router.stop();
    }

    vi.restoreAllMocks();
  });

  describe.each(PAGES)("$title", (page) => {
    it.each(WRITES)(
      "stays through $write",
      async ({ make, navigations, fragment = "" }) => {
        const { router, mock, url, refusals } = await showing(page);
        const shown = router.getState();
        const intercept = vi.spyOn(MockNavigateEvent.prototype, "intercept");

        await expect(make(mock, url)).resolves.toBeDefined();

        // A navigation the plugin leaves alone keeps the page as well.
        expect(intercept).toHaveBeenCalledTimes(navigations);
        expect(router.getState()).toBe(shown);
        expect(mock.currentUrl).toBe(`${url}${fragment}`);
        expect(refusals).toStrictEqual([]);
      },
    );

    it("gives way to a link to its address", async () => {
      const { router, mock, url } = await showing(page);

      await mock.clickLink(url, document.createElement("a")).finished;

      expect(router.getState()).toMatchObject({
        name: page.opens,
        path: page.url,
      });
      expect(mock.currentUrl).toBe(url);
    });

    it("gives way to a link to another fragment of it", async () => {
      const { router, mock, url } = await showing(page);

      await mock.clickLink(`${url}#part`, document.createElement("a")).finished;

      expect(router.getState()).toMatchObject({
        name: page.opens,
        context: { url: { hash: "part", hashChanged: true } },
      });
      expect(mock.currentUrl).toBe(`${url}#part`);
    });

    it("stays unscrolled when a guard quietly cancels a link to its address", async () => {
      const { router, mock, url } = await showing(page);
      const shown = router.getState();
      const { length } = mock.scrolls;

      getLifecycleApi(router).addActivateGuard(
        page.opens,
        () => () =>
          Promise.reject(new RouterError(errorCodes.TRANSITION_CANCELLED)),
      );

      await expect(
        mock.clickLink(url, document.createElement("a")).finished,
      ).rejects.toMatchObject({ code: errorCodes.TRANSITION_CANCELLED });

      expect(router.getState()).toBe(shown);
      expect(mock.scrolls).toHaveLength(length);
    });
  });

  // The control: core is asked for the page the address opens, and refuses it.
  it.each(WRITES)(
    "core refuses the page of the address through $write",
    async ({ make, navigations }) => {
      const { router, mock, url, refusals } = await showing({
        title: "the page of the address",
        routes: [REPORT],
        url: "/reports/q3",
        show: (started) => started.start("/reports/q3"),
        shown: "report",
        opens: "report",
      });
      const shown = router.getState();

      await make(mock, url);

      expect(router.getState()).toBe(shown);
      expect(refusals).toStrictEqual(
        Array.from({ length: navigations }, () => errorCodes.SAME_STATES),
      );
    },
  );
});

describe("a navigation to another page of the address (#3320)", () => {
  const between = async (
    from: string,
    to: string,
    options: NavigationOptions = {},
  ): Promise<{ metadata: unknown; added: number; visits: number }> => {
    const mock = new MockNavigation(`${ORIGIN}/`);
    const router = createRouter([{ name: "home", path: "/" }, USERS]);

    routers.push(router);
    router.usePlugin(
      navigationPluginFactory({}, createMockNavigationBrowser(mock)),
    );
    await router.start("/");
    await router.navigate(from);

    const entries = mock.entries().length;
    const state = await router.navigate(to, {}, undefined, options);

    return {
      metadata: state.context.navigation,
      added: mock.entries().length - entries,
      visits: router.getRouteVisitCount("users.index"),
    };
  };

  afterEach(() => {
    for (const router of routers.splice(0)) {
      router.stop();
    }
  });

  it.each([
    { from: "users.index", to: "users" },
    { from: "users", to: "users.index" },
  ])("from $from takes the entry and says so", async ({ from, to }) => {
    await expect(between(from, to)).resolves.toMatchObject({
      metadata: { navigationType: "replace", direction: "unknown" },
      added: 0,
      // The entry's URL opens the index route, whichever page it shows.
      visits: 1,
    });
  });

  // Without the rule of the plugin, such a navigation says it is a push.
  it.each([{ force: true }, { force: true, replace: false }])(
    "takes the entry with %j and says so",
    async (options) => {
      await expect(
        between("users.index", "users", options),
      ).resolves.toMatchObject({
        metadata: { navigationType: "replace", direction: "unknown" },
        added: 0,
      });
    },
  );

  it("pushes an entry with another fragment", async () => {
    await expect(
      between("users.index", "users", { hash: "part" }),
    ).resolves.toMatchObject({
      metadata: { navigationType: "push", direction: "forward" },
      added: 1,
      visits: 2,
    });
  });
});
