import { createRouter } from "@real-router/core";
import { afterEach, describe, expect, it, vi } from "vitest";

import { navigationPluginFactory } from "@real-router/navigation-plugin";

import { MockNavigation } from "../helpers/mockNavigation";
import { REWRITTEN_URLS } from "../helpers/rewrittenUrls";
import { createMockNavigationBrowser } from "../helpers/testUtils";

import type { Options, Route, Router } from "@real-router/core";

const ORIGIN = "http://localhost";

const ROUTES: Route[] = [
  { name: "home", path: "/home" },
  { name: "about", path: "/about" },
];

const [REWRITTEN] = REWRITTEN_URLS;

const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  }
};

const routers: Router[] = [];

async function start(
  mock: MockNavigation,
  routes: Route[] = ROUTES,
  options: Partial<Options> = {},
): Promise<Router> {
  const router = createRouter(routes, {
    defaultRoute: "home",
    allowNotFound: true,
    ...options,
  });

  routers.push(router);
  router.usePlugin(
    navigationPluginFactory({}, createMockNavigationBrowser(mock)),
  );
  await router.start();

  return router;
}

type Mode = "auto" | "manual";

interface Arc {
  readonly name: string;
  /** Where the browser scrolls under `"auto"` (A6, #2751). */
  readonly auto: readonly string[];
  /** Builds the history, then makes the navigation and returns its scrolls. */
  readonly run: (mock: MockNavigation) => Promise<readonly string[]>;
  /** The mock's first URL; `/home` when absent. */
  readonly at?: string;
}

interface Run {
  readonly scrolls: readonly string[];
  /** The document's URL, then the router's path and navigation type. */
  readonly end: readonly unknown[];
}

/**
 * One navigation in a document whose mode is `mode`: its scrolls, and where it
 * leaves the document and the router.
 */
async function runUnder(mode: Mode, arc: Arc): Promise<Run> {
  // `createScrollRestoration` sets the mode when it is created, before the
  // history the user makes.
  history.scrollRestoration = mode;

  const mock = new MockNavigation(`${ORIGIN}${arc.at ?? "/home"}`);
  const scrolls = await arc.run(mock);
  const state = routers.at(-1)?.getState();

  return {
    scrolls,
    end: [
      mock.currentUrl,
      state?.path,
      state?.context.navigation?.navigationType,
    ],
  };
}

/** The scrolls `navigate` makes once the history is built. */
async function scrollsOf(
  mock: MockNavigation,
  navigate: () => unknown,
): Promise<readonly string[]> {
  const before = mock.scrolls.length;

  navigate();
  await settle();

  return mock.scrolls.slice(before);
}

const TRAVERSALS: readonly Arc[] = [
  {
    name: "Back onto a route",
    auto: [`${ORIGIN}/home`],
    run: async (mock) => {
      await start(mock);
      mock.historyPushState(`${ORIGIN}/about`);
      await settle();

      return scrollsOf(mock, () => mock.back());
    },
  },
  {
    name: "Forward onto a route",
    auto: [`${ORIGIN}/about`],
    run: async (mock) => {
      await start(mock);
      mock.historyPushState(`${ORIGIN}/about`);
      await settle();
      mock.back();
      await settle();

      return scrollsOf(mock, () => mock.forward());
    },
  },
  {
    name: "a traversal the app starts (navigation.traverseTo())",
    auto: [`${ORIGIN}/home`],
    run: async (mock) => {
      await start(mock);
      mock.historyPushState(`${ORIGIN}/about`);
      await settle();

      const [home] = mock.entries();

      return scrollsOf(mock, () => mock.traverseTo(home.key));
    },
  },
  {
    name: "Back onto another fragment of the route the router shows",
    auto: [`${ORIGIN}/home`],
    run: async (mock) => {
      await start(mock);
      mock.historyPushState(`${ORIGIN}/home#part`);
      await settle();

      return scrollsOf(mock, () => mock.back());
    },
  },
  {
    name: "Back onto the URL the router shows (a history-backed modal)",
    auto: [`${ORIGIN}/home`],
    run: async (mock) => {
      await start(mock);
      mock.historyPushState(`${ORIGIN}/home`);
      await settle();

      return scrollsOf(mock, () => mock.back());
    },
  },
  {
    name: "Back onto an entry no route matches",
    at: "/nowhere",
    auto: [`${ORIGIN}/nowhere`],
    run: async (mock) => {
      await start(mock);
      mock.historyPushState(`${ORIGIN}/home`);
      await settle();

      return scrollsOf(mock, () => mock.back());
    },
  },
  {
    name: "Back onto an entry whose URL the router rewrites",
    at: REWRITTEN.href,
    auto: [`${ORIGIN}${REWRITTEN.landsOn}`],
    run: async (mock) => {
      mock.historyPushState(`${ORIGIN}/home`);
      await start(mock, REWRITTEN.routes, REWRITTEN.options);

      return scrollsOf(mock, () => mock.back());
    },
  },
  {
    name: "Back onto an alias of the route the router shows",
    at: REWRITTEN.href,
    auto: [`${ORIGIN}${REWRITTEN.landsOn}`],
    run: async (mock) => {
      mock.historyPushState(`${ORIGIN}${REWRITTEN.landsOn}`);
      await start(mock, REWRITTEN.routes, REWRITTEN.options);

      return scrollsOf(mock, () => mock.back());
    },
  },
  ...appWriteArcs(),
];

/**
 * The app writes the URL as the router lands, which aborts the traversal, and
 * the plugin asks for the scroll the browser skipped (#2751): the scroll lands
 * at the URL the app wrote. When `then` is given, the page declares it at
 * `when` — as the router lands, or once the navigate event has fired, before
 * its handler runs.
 */
function appWriteArcs(
  then?: Mode,
  when: "dispatch" | "landing" = "landing",
): Arc[] {
  const declare = (moment: typeof when): void => {
    if (then && moment === when) {
      history.scrollRestoration = then;
    }
  };

  return [
    {
      name: "Back while the app writes the URL as the router lands",
      auto: [`${ORIGIN}/home#landed`],
      run: async (mock) => {
        const router = await start(mock);

        mock.historyPushState(`${ORIGIN}/about`);
        await settle();
        router.subscribe(({ route }) => {
          declare("landing");
          router.replaceHistoryState(route.name, route.params, undefined, {
            hash: "landed",
          });
        });

        return scrollsOf(mock, () => {
          mock.back();
          declare("dispatch");
        });
      },
    },
    {
      name: "Back onto an entry no route matches while the app writes the URL as the router lands",
      at: "/nowhere",
      auto: [`${ORIGIN}/home`],
      run: async (mock) => {
        const router = await start(mock);

        mock.historyPushState(`${ORIGIN}/home`);
        await settle();
        router.subscribe(() => {
          declare("landing");
          router.replaceHistoryState("home");
        });

        return scrollsOf(mock, () => {
          mock.back();
          declare("dispatch");
        });
      },
    },
  ];
}

const PUSHES: readonly Arc[] = [
  {
    name: "a link",
    auto: [`${ORIGIN}/about`],
    run: async (mock) => {
      await start(mock);

      return scrollsOf(mock, () => mock.navigate(`${ORIGIN}/about`));
    },
  },
  {
    name: "history.pushState()",
    auto: [`${ORIGIN}/about`],
    run: async (mock) => {
      await start(mock);

      return scrollsOf(mock, () => mock.historyPushState(`${ORIGIN}/about`));
    },
  },
  {
    name: "history.replaceState()",
    auto: [`${ORIGIN}/about`],
    run: async (mock) => {
      await start(mock);

      return scrollsOf(mock, () => mock.historyReplaceState(`${ORIGIN}/about`));
    },
  },
  {
    name: "a link to a URL the router rewrites, in a browser without precommit handlers",
    auto: [`${ORIGIN}${REWRITTEN.landsOn}`],
    run: async (mock) => {
      mock.disablePrecommit();
      await start(mock, REWRITTEN.routes, REWRITTEN.options);

      return scrollsOf(mock, () => mock.navigate(`${ORIGIN}${REWRITTEN.href}`));
    },
  },
];

function cleanUp(): void {
  for (const router of routers) {
    router.stop();
  }

  routers.length = 0;
  history.scrollRestoration = "auto";
}

/**
 * `history.scrollRestoration === "manual"` declares that the page restores a
 * traversal's scroll itself — `createScrollRestoration` sets it in modes
 * `"restore"` and `"top"`. The Navigation API ignores the declaration for an
 * intercepted traversal and restores the entry's position once the handler
 * settles, so the plugin carries it into `intercept()` (#3036). Under
 * `"auto"` every arc gets the browser's scroll (A6, #2751), which shows the
 * arc reaches it; under either mode the traversal leaves the document and the
 * router in one place, so the empty list is the contract and not a
 * navigation that never happened.
 */
describe('a traversal in a document whose history.scrollRestoration is "manual" gets no scroll from the browser (#3036)', () => {
  afterEach(cleanUp);

  it.each(TRAVERSALS)("$name", async (arc) => {
    const auto = await runUnder("auto", arc);
    const manual = await runUnder("manual", arc);

    expect(auto.scrolls).toStrictEqual(arc.auto);
    expect(manual.scrolls).toStrictEqual([]);
    expect(manual.end).toStrictEqual(auto.end);
  });
});

/**
 * A traversal no listener intercepts is the browser's own, and there the mode
 * decides in every engine (measured on Chromium 159, Firefox 159 and WebKit
 * 27.2).
 */
describe("MockNavigation scrolls a traversal no listener intercepts by the mode of the page (#3354)", () => {
  afterEach(cleanUp);

  it.each([
    { mode: "auto", scrolls: [`${ORIGIN}/home`] },
    { mode: "manual", scrolls: [] },
  ] as const)("$mode", async ({ mode, scrolls }) => {
    const mock = new MockNavigation(`${ORIGIN}/home`);

    mock.historyPushState(`${ORIGIN}/about`);
    history.scrollRestoration = mode;

    await expect(scrollsOf(mock, () => mock.back())).resolves.toStrictEqual(
      scrolls,
    );
    expect(mock.currentUrl).toBe(`${ORIGIN}/home`);
  });
});

/**
 * `"manual"` covers traversals only, as under the History API: a push or a
 * replace keeps the browser's scroll to the top or to the fragment.
 */
describe('a push in a document whose history.scrollRestoration is "manual" keeps the browser\'s scroll (#3036)', () => {
  afterEach(cleanUp);

  it.each(PUSHES)("$name", async (arc) => {
    const auto = await runUnder("auto", arc);
    const manual = await runUnder("manual", arc);

    expect(auto.scrolls).toStrictEqual(arc.auto);
    expect(manual.scrolls).toStrictEqual(arc.auto);
  });
});

const MOMENTS = [
  { when: "landing", moment: "as the router lands" },
  { when: "dispatch", moment: "before the handler runs" },
] as const;

/**
 * The mode the page declares when a traversal's navigate event fires decides
 * its scroll: the browser takes `scroll` from `intercept()` then, and the
 * plugin's own `event.scroll()` follows the same decision when the page
 * changes the mode later. Each door carries both directions, and the mode the
 * arc ends under shows the page declared it.
 */
describe("the mode a traversal starts under decides its scroll (#3036)", () => {
  afterEach(cleanUp);

  describe.each(MOMENTS)("the page changes the mode $moment", ({ when }) => {
    it.each(appWriteArcs("auto", when))(
      '"manual", then "auto": $name',
      async (arc) => {
        const { scrolls } = await runUnder("manual", arc);

        expect(scrolls).toStrictEqual([]);
        expect(history.scrollRestoration).toBe("auto");
      },
    );

    it.each(appWriteArcs("manual", when))(
      '"auto", then "manual": $name',
      async (arc) => {
        const { scrolls } = await runUnder("auto", arc);

        expect(scrolls).toStrictEqual(arc.auto);
        expect(history.scrollRestoration).toBe("manual");
      },
    );
  });

  it("a mode the page declares after the router started decides a later traversal", async () => {
    const mock = new MockNavigation(`${ORIGIN}/home`);
    const router = await start(mock);

    // `createScrollRestoration` runs when a `RouterProvider` mounts, which
    // can be after `start()`.
    history.scrollRestoration = "manual";
    mock.historyPushState(`${ORIGIN}/about`);
    await settle();

    await expect(scrollsOf(mock, () => mock.back())).resolves.toStrictEqual([]);
    expect(router.getState()?.name).toBe("home");
  });
});

/**
 * A custom `NavigationBrowser` can run where there is no `history`: nothing
 * declares the mode there, and a traversal keeps the browser's scroll.
 */
describe("a traversal where there is no history keeps the browser's scroll (#3036)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    cleanUp();
  });

  it.each(TRAVERSALS)("$name", async (arc) => {
    // A `history` the plugin reads past the stub would say "manual".
    history.scrollRestoration = "manual";
    vi.stubGlobal("history", undefined);

    const scrolls = await arc.run(
      new MockNavigation(`${ORIGIN}${arc.at ?? "/home"}`),
    );

    expect(scrolls).toStrictEqual(arc.auto);
  });
});
