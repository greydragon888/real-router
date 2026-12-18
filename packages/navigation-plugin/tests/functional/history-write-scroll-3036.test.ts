import { createRouter } from "@real-router/core";
import { afterEach, describe, expect, it, vi } from "vitest";

import { navigationPluginFactory } from "../../src";
import { createNavigateHandler } from "../../src/navigate-handler";
import { MockNavigation } from "../helpers/mockNavigation";
import { createMockNavigationBrowser } from "../helpers/testUtils";

import type { NavigationBrowser } from "../../src/types";
import type { Route, Router } from "@real-router/core";

const ORIGIN = "http://localhost";

/**
 * The URL Tauri and Electron load an app from. A non-special scheme keeps the
 * empty pathname, so the entry and a write of its URL both parse to `""`.
 */
const AUTHORITY_ONLY = "tauri://localhost";

const ROUTES: Route[] = [
  { name: "home", path: "/home" },
  { name: "about", path: "/about" },
  { name: "list", path: "/list?tab" },
];

const MODES = ["auto", "manual"] as const;

const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  }
};

const routers: Router[] = [];

function cleanUp(): void {
  for (const router of routers) {
    router.stop();
  }

  routers.length = 0;
  history.scrollRestoration = "auto";
}

interface Navigation {
  readonly name: string;
  /** The scheme and the authority of the URLs below; `ORIGIN` when absent. */
  readonly origin?: string;
  /** The mock's first URL, after the origin. */
  readonly at: string;
  /** The path the router starts from; the mock's location when absent. */
  readonly start?: string;
  /** The URL the navigation leaves the document at, after the origin. */
  readonly lands: string;
  /** The navigation, made once the router has started. */
  readonly make: (mock: MockNavigation) => unknown;
}

const urlOf = (navigation: Navigation, path: string): string =>
  `${navigation.origin ?? ORIGIN}${path}`;

/** The scrolls of a navigation in a document whose mode is `mode`. */
async function scrollsUnder(
  mode: (typeof MODES)[number],
  navigation: Navigation,
): Promise<{ scrolls: readonly string[]; url: string }> {
  history.scrollRestoration = mode;

  const mock = new MockNavigation(urlOf(navigation, navigation.at));
  const router = createRouter(ROUTES, {
    defaultRoute: "home",
    allowNotFound: true,
  });

  routers.push(router);
  router.usePlugin(
    navigationPluginFactory({}, createMockNavigationBrowser(mock)),
  );
  // The mock's `getLocation` skips `extractPath`, which derives `/` from an
  // empty pathname, so such a document names its start path.
  await (navigation.start === undefined
    ? router.start()
    : router.start(navigation.start));

  const before = mock.scrolls.length;

  navigation.make(mock);
  await settle();

  return { scrolls: mock.scrolls.slice(before), url: mock.currentUrl };
}

const WRITES: readonly Navigation[] = [
  {
    name: "history.pushState() of the URL the router shows (a history-backed modal)",
    at: "/home",
    lands: "/home",
    make: (mock) => mock.historyPushState(`${ORIGIN}/home`),
  },
  {
    name: "history.replaceState() of the URL the router shows",
    at: "/home",
    lands: "/home",
    make: (mock) => mock.historyReplaceState(`${ORIGIN}/home`),
  },
  {
    name: "history.replaceState() of a fragment on the router's path (a scroll-spy)",
    at: "/home",
    lands: "/home#part",
    make: (mock) => mock.historyReplaceState(`${ORIGIN}/home#part`),
  },
  {
    name: "history.pushState() of a fragment on the router's path",
    at: "/home",
    lands: "/home#part",
    make: (mock) => mock.historyPushState(`${ORIGIN}/home#part`),
  },
  {
    name: "history.replaceState() of the URL with the fragment it has",
    at: "/home#part",
    lands: "/home#part",
    make: (mock) => mock.historyReplaceState(`${ORIGIN}/home#part`),
  },
  {
    name: "history.pushState() of the URL with the query it has",
    at: "/list?tab=a",
    lands: "/list?tab=a",
    make: (mock) => mock.historyPushState(`${ORIGIN}/list?tab=a`),
  },
  {
    name: "history.pushState() of an entry no route matches, at its URL",
    at: "/nowhere",
    lands: "/nowhere",
    make: (mock) => mock.historyPushState(`${ORIGIN}/nowhere`),
  },
  {
    name: "history.pushState() of an authority-only URL the router shows",
    origin: AUTHORITY_ONLY,
    at: "",
    start: "/",
    lands: "",
    make: (mock) => mock.historyPushState(AUTHORITY_ONLY),
  },
];

const KEPT: readonly Navigation[] = [
  {
    name: "history.pushState() to another route",
    at: "/home",
    lands: "/about",
    make: (mock) => mock.historyPushState(`${ORIGIN}/about`),
  },
  {
    name: "history.replaceState() of another query on the route the router shows",
    at: "/list?tab=a",
    lands: "/list?tab=b",
    make: (mock) => mock.historyReplaceState(`${ORIGIN}/list?tab=b`),
  },
  {
    name: "location.hash to another fragment on the router's path",
    at: "/home",
    lands: "/home#part",
    make: (mock) => mock.navigate(`${ORIGIN}/home#part`),
  },
  {
    name: "a link to the fragment the URL has",
    at: "/home#part",
    lands: "/home#part",
    make: (mock) =>
      mock.clickLink(`${ORIGIN}/home#part`, document.createElement("a")),
  },
  {
    name: "navigation.navigate() to the URL the router shows",
    at: "/home",
    lands: "/home",
    make: (mock) => mock.navigate(`${ORIGIN}/home`),
  },
  {
    name: "history.pushState() to a route from an authority-only URL",
    origin: AUTHORITY_ONLY,
    at: "",
    start: "/",
    lands: "/about",
    make: (mock) => mock.historyPushState(`${AUTHORITY_ONLY}/about`),
  },
];

/**
 * The History API scrolls no write, and the browser scrolls a navigation the
 * plugin intercepts when it finishes: to the top or to the fragment. A write
 * that keeps the path and the query — the state of a history-backed modal,
 * the fragment a scroll-spy writes — gets no scroll under either mode (A8). A
 * navigation that changes the path or the query, a fragment navigation and a
 * link keep the browser's scroll (A6): those cells show the harness records a
 * scroll the browser applies.
 */
describe("a History API write that keeps the path and the query gets no scroll (#3036)", () => {
  afterEach(cleanUp);

  describe.each(MODES)('history.scrollRestoration "%s"', (mode) => {
    it.each(WRITES)("$name", async (write) => {
      const { scrolls, url } = await scrollsUnder(mode, write);

      expect(scrolls).toStrictEqual([]);
      expect(url).toBe(urlOf(write, write.lands));
    });

    it.each(KEPT)("control: $name", async (navigation) => {
      const { scrolls, url } = await scrollsUnder(mode, navigation);

      expect(scrolls).toStrictEqual([urlOf(navigation, navigation.lands)]);
      expect(url).toBe(urlOf(navigation, navigation.lands));
    });
  });

  it("a custom NavigationBrowser with no current entry leaves a write the browser's scroll", () => {
    // Nothing tells the path and the query the write leaves.
    const intercept = vi.fn();
    const handler = createNavigateHandler({
      router: {
        isActive: () => true,
        getState: () => undefined,
      } as unknown as Router,
      api: {
        getOptions: () => ({ allowNotFound: true }),
        matchPath: () => undefined,
      } as unknown as Parameters<typeof createNavigateHandler>[0]["api"],
      browser: { currentEntry: null } as unknown as NavigationBrowser,
      stage: (_meta, start) => start(),
      stageCommit: (_meta, commit) => commit(),
      base: "",
      transitionOptions: { source: "navigate", replace: true as const },
    });

    handler({
      canIntercept: true,
      destination: { url: `${ORIGIN}/nowhere`, sameDocument: true },
      hashChange: false,
      sourceElement: null,
      intercept,
      signal: new AbortController().signal,
      navigationType: "push",
      userInitiated: false,
    } as unknown as NavigateEvent);

    expect(intercept).toHaveBeenCalledTimes(1);
    expect(intercept.mock.calls[0][0]).not.toHaveProperty("scroll");
  });
});
