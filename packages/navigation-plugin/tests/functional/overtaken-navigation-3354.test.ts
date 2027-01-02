import { createRouter, UNKNOWN_ROUTE } from "@real-router/core";
import { afterEach, describe, expect, it, vi } from "vitest";

import { navigationPluginFactory } from "@real-router/navigation-plugin";

import { MockNavigation } from "../helpers/mockNavigation";
import {
  createMockNavigationBrowser,
  navigationPluginOver,
} from "../helpers/testUtils";

import type {
  Options,
  PluginFactory,
  Route,
  Router,
  RouterError,
} from "@real-router/core";

/**
 * A navigation the browser starts while the router still holds an earlier one
 * — a guard or a leave listener has not answered, and the browser has
 * committed the entry (#3354). A second press on a slow link, two quick Backs.
 * The newer one decides where the page ends, as under browser-plugin; when it
 * loads nothing, the page goes back to the entry the router stands on.
 */

const ORIGIN = "http://localhost";
const REPORT = `${ORIGIN}/files/report`;

const settle = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  }
};

interface Stand {
  readonly router: Router;
  readonly mock: MockNavigation;
  /** Cancels the next navigation, before the router's listener hears of it. */
  readonly cancelNext: () => void;
  /** Answers every guard and listener that waits, and all that come later. */
  readonly letGo: () => void;
  /** How many navigations the page has heard of. */
  readonly heard: () => number;
  /** What the router has told the application it refused. */
  readonly refusals: readonly string[];
}

const routers: Router[] = [];

/**
 * The router on the last of `entries`, which lie under `base`, over the browser
 * the factory builds or over one of the application.
 */
async function standOn(
  [first, ...rest]: readonly [string, ...string[]],
  plugin: (mock: MockNavigation) => PluginFactory = navigationPluginOver,
  base = "",
  options: Partial<Options> = {},
): Promise<Stand> {
  const mock = new MockNavigation(`${ORIGIN}${base}${first}`);

  mock.deferTraversals();

  for (const path of rest) {
    mock.historyPushState(`${ORIGIN}${base}${path}`);
  }

  const waiting: (() => void)[] = [];
  let open = false;
  const answer = (): boolean | Promise<boolean> =>
    open ||
    new Promise<boolean>((resolve) => {
      waiting.push(() => {
        resolve(true);
      });
    });

  const routes: Route[] = [
    { name: "home", path: "/home" },
    { name: "list", path: "/list?q" },
    { name: "about", path: "/about" },
    { name: "login", path: "/login" },
    { name: "old", path: "/old", forwardTo: "login" },
    // Unsaved changes: the page asks before it is left.
    { name: "draft", path: "/draft", canDeactivate: () => answer },
    // A page a leave listener animates out.
    { name: "slides", path: "/slides?page" },
    { name: "held", path: "/held", canActivate: () => answer },
    { name: "slow", path: "/slow", canActivate: () => answer },
    {
      name: "rejects",
      path: "/rejects",
      canActivate: () => (_to, _from, signal) =>
        open ||
        new Promise<boolean>((resolve, reject) => {
          signal?.addEventListener("abort", () => {
            reject(signal.reason as Error);
          });
          waiting.push(() => {
            resolve(true);
          });
        }),
    },
    {
      name: "answers",
      path: "/answers",
      canActivate: () => (_to, _from, signal) =>
        open ||
        new Promise<boolean>((resolve) => {
          signal?.addEventListener("abort", () => {
            resolve(false);
          });
          waiting.push(() => {
            resolve(true);
          });
        }),
    },
    { name: "closed", path: "/closed", canActivate: () => () => false },
    {
      name: "torn",
      path: "/torn",
      decodeParams: () => {
        throw new Error("the address cannot be read");
      },
    },
    {
      name: "gate",
      path: "/gate",
      canActivate: (router) => () => {
        void router.navigate("login");

        return false;
      },
    },
    // Their guards send the link on, in its own entry, to a page still loading.
    {
      name: "guarded",
      path: "/guarded",
      canActivate: (router) => () => {
        void router.navigate("slow", {}, undefined, { replace: true });

        return false;
      },
    },
    {
      name: "denied",
      path: "/denied",
      canActivate: (router) => () => {
        void router.navigate("denies", {}, undefined, { replace: true });

        return false;
      },
    },
    {
      name: "denies",
      path: "/denies",
      canActivate: () => async () => {
        await answer();

        return false;
      },
    },
  ];
  const router = createRouter(routes, {
    defaultRoute: "home",
    allowNotFound: false,
    ...options,
  });
  const refusals: string[] = [];
  let cancels = false;
  let heard = 0;

  mock.addEventListener("navigate", (event: NavigateEvent) => {
    if (event.info === undefined) {
      heard += 1;
    }

    if (cancels) {
      cancels = false;
      event.preventDefault();
    }
  });
  routers.push(router);
  router.usePlugin(plugin(mock), () => ({
    onTransitionError: (_toState, _fromState, error) => {
      refusals.push((error as RouterError).code);
    },
  }));
  // A listener that returned a promise for every page would have the guards
  // asked a microtask after the call that starts a navigation.
  router.subscribeLeave(({ route }) =>
    route.name === "slides"
      ? Promise.resolve(answer()).then(() => undefined)
      : undefined,
  );
  await router.start([first, ...rest].at(-1) ?? first);

  return {
    router,
    mock,
    cancelNext: () => {
      cancels = true;
    },
    letGo: () => {
      open = true;

      for (const go of waiting.splice(0)) {
        go();
      }
    },
    heard: () => heard,
    refusals,
  };
}

interface Place {
  readonly entries: readonly string[];
  readonly index: number;
  /** The route the router shows, with the fragment it publishes. */
  readonly route: string;
}

const placeOf = ({ router, mock }: Stand): Place => {
  const state = router.getState();
  const hash = state?.context.url?.hash ?? "";

  return {
    entries: mock.entries().map((entry) => entry.url.replace(ORIGIN, "")),
    index: mock.currentEntry?.index ?? -1,
    route: (state?.name ?? "none") + (hash && `#${hash}`),
  };
};

const link =
  (path: string) =>
  ({ mock }: Stand): unknown =>
    mock.clickLink(`${ORIGIN}${path}`, document.createElement("a"));
const back = ({ mock }: Stand): unknown => mock.back();

interface Held {
  readonly name: string;
  /** The entries the router starts with, on the last one. */
  readonly entries: readonly [string, ...string[]];
  /** The navigation the router holds. */
  readonly make: (stand: Stand) => unknown;
  /** The page it is for. */
  readonly route: string;
  /** The entries behind the one it has committed, and that one. */
  readonly up: readonly string[];
  /** The entry a link from there drops. */
  readonly ahead: readonly string[];
  /** Where a link to `/closed` from there ends: on the page the router shows. */
  readonly refused: Place;
}

const pushed = (name: string, path: string, from = "/home"): Held => ({
  name,
  entries: [from],
  make: link(path),
  route: path.slice(1),
  up: [from, path],
  ahead: [],
  refused: { entries: [from, path, "/closed"], index: 0, route: from.slice(1) },
});

const HELD: readonly Held[] = [
  pushed("a link whose guard has not answered", "/held"),
  pushed("a link whose guard rejects on the signal", "/rejects"),
  pushed("a link whose guard answers false on the signal", "/answers"),
  pushed("a link an unsaved page holds", "/about", "/draft"),
  pushed("a link a leave animation holds", "/about", "/slides"),
  pushed(
    "a link to a fragment a leave animation holds",
    "/slides#part",
    "/slides",
  ),
  {
    ...pushed("history.pushState() of another script", "/held"),
    make: ({ mock }) => mock.historyPushState(`${ORIGIN}/held`),
  },
  {
    name: "a Back an unsaved page holds",
    entries: ["/home", "/list", "/draft"],
    make: back,
    route: "list",
    up: ["/home", "/list"],
    ahead: ["/draft"],
    // The link has dropped the entry of the page, so its own one becomes it.
    refused: {
      entries: ["/home", "/list", "/draft"],
      index: 2,
      route: "draft",
    },
  },
];

interface Newer {
  readonly name: string;
  readonly make: (stand: Stand, held: Held) => unknown;
  readonly ends: (held: Held) => Place;
}

const followed = (...paths: string[]) => ({
  ends: ({ up }: Held): Place => ({
    entries: [...up, ...paths],
    index: up.length + paths.length - 1,
    route: "login",
  }),
});

/** The navigations the router takes. */
const NEWER: readonly Newer[] = [
  {
    name: "the same link again",
    make: (stand, { route }) => {
      link(`/${route}`)(stand);
    },
    ends: ({ up, ahead, route }) => ({
      entries: [...up, ...ahead],
      index: up.length - 1,
      route,
    }),
  },
  { name: "another link", make: link("/login"), ...followed("/login") },
  {
    name: "a link the router rewrites",
    make: link("/old"),
    ...followed("/login"),
  },
  {
    name: "a link whose guard opens another page",
    make: link("/gate"),
    ...followed("/gate", "/login"),
  },
  {
    name: "Back",
    make: back,
    ends: ({ up, ahead, entries }) => ({
      entries: [...up, ...ahead],
      index: up.length - 2,
      route: entries[up.length - 2].slice(1),
    }),
  },
  {
    name: "a link a guard refuses",
    make: link("/closed"),
    ends: ({ refused }) => refused,
  },
];

interface Load {
  readonly name: string;
  readonly load: (stand: Stand) => unknown;
  readonly url: (held: Held) => string;
  /** Whether the browser is sent back to the page the router shows. */
  readonly asksBack: boolean;
}

/** The navigations the browser loads a document for. */
const LOADS: readonly Load[] = [
  {
    name: "a link to a page of the server",
    load: link("/files/report"),
    url: () => REPORT,
    asksBack: true,
  },
  {
    name: "a link to another site",
    load: ({ mock }) =>
      mock.clickLink("https://example.com/", document.createElement("a")),
    url: () => "https://example.com/",
    asksBack: true,
  },
  {
    name: "a POST form",
    load: ({ mock }) => mock.submitForm(`${ORIGIN}/login`, new FormData()),
    url: () => `${ORIGIN}/login`,
    asksBack: true,
  },
  // It takes the entry of the held navigation itself.
  {
    name: "location.replace() onto a page of the server",
    load: ({ mock }) => mock.navigate(REPORT, { history: "replace" }),
    url: () => REPORT,
    asksBack: false,
  },
  {
    name: "a reload",
    load: ({ mock }) => mock.reload(),
    url: ({ up }) => `${ORIGIN}${up.at(-1)}`,
    asksBack: false,
  },
];

// No element has started it.
const ASSIGNED: Load = {
  name: "location.assign() onto a page of the server",
  load: ({ mock }) => mock.navigate(REPORT),
  url: () => REPORT,
  asksBack: true,
};

// Another traversal would take its place. The browser starts every traversal
// as it starts the user's navigations, `history.go()` of a script included.
const BACK_TO_ANOTHER_DOCUMENT: Load = {
  name: "a Back onto another document",
  load: ({ mock }) => mock.go(-(mock.currentEntry?.index ?? 0)),
  url: () => `${ORIGIN}/before`,
  asksBack: false,
};

/** How a navigation starts: by the user in the browser, or by a call. */
const STARTS = {
  "the user": ({ mock }: Stand, make: () => void): Promise<void> =>
    mock.byUser(make),
  "a script": async (_stand: Stand, make: () => void): Promise<void> => {
    make();
  },
};

const STARTED_LOADS = [
  ...LOADS.flatMap((load) => [
    { ...load, by: "the user" as const },
    { ...load, by: "a script" as const },
  ]),
  { ...ASSIGNED, by: "a script" as const },
  { ...BACK_TO_ANOTHER_DOCUMENT, by: "the user" as const },
];

/** Cancels every navigation but the plugin's own, once the plugin has heard it. */
const cancelLater = ({ mock }: Stand): void => {
  mock.addEventListener("navigate", (event: NavigateEvent) => {
    if (event.info === undefined) {
      event.preventDefault();
    }
  });
};

/** What starts or stops in the browser and loads no page. */
const KEEPS_THE_PAGE: readonly {
  readonly name: string;
  /** How many navigations it starts; one, unless it says otherwise. */
  readonly starts?: number;
  readonly make: (stand: Stand) => unknown;
}[] = [
  {
    name: "window.stop()",
    starts: 0,
    make: ({ mock }: Stand): void => {
      mock.stop();
    },
  },
  {
    name: "a download",
    make: ({ mock }: Stand): void => {
      mock.download(REPORT);
    },
  },
  {
    name: "a mailto: link",
    make: ({ mock }: Stand): unknown => mock.navigate("mailto:a@b.c"),
  },
  {
    name: "a link to a file of the server",
    make: link("/files/report"),
  },
  {
    name: "location.assign() onto a file of the server",
    make: ({ mock }: Stand): unknown => mock.navigate(REPORT),
  },
  {
    name: "a link an earlier listener cancels",
    make: (stand: Stand): unknown => {
      stand.cancelNext();

      return link("/login")(stand);
    },
  },
  {
    name: "a link a later listener cancels",
    make: (stand: Stand): unknown => {
      cancelLater(stand);

      return link("/login")(stand);
    },
  },
  {
    name: "a location.replace() a later listener cancels",
    make: (stand: Stand): unknown => {
      cancelLater(stand);

      return stand.mock.navigate(REPORT, { history: "replace" });
    },
  },
  {
    name: "a reload a later listener cancels",
    make: (stand: Stand): unknown => {
      cancelLater(stand);

      return stand.mock.reload();
    },
  },
];

/** `held` under way: the browser has committed it, the router has not moved. */
async function hold(held: Held): Promise<Stand> {
  const stand = await standOn(held.entries);

  await stand.mock.byUser(() => held.make(stand));
  await settle();

  return stand;
}

/** Where the page stood when `held` started. */
const originOf = ({ entries, up, ahead }: Held): Place => ({
  entries: [...up, ...ahead],
  index: entries.length - 1,
  route: (entries.at(-1) ?? "").slice(1),
});

describe("a navigation the browser starts while the router holds another (#3354)", () => {
  afterEach(() => {
    for (const router of routers.splice(0)) {
      router.stop();
    }
  });

  describe.each(HELD)("$name", (held) => {
    it.each(NEWER)("$name decides where the page ends", async (newer) => {
      const stand = await hold(held);
      const before = stand.heard();

      await stand.mock.byUser(() => newer.make(stand, held));
      stand.letGo();
      await settle();

      expect({
        ...placeOf(stand),
        started: stand.heard() - before,
      }).toStrictEqual({ ...newer.ends(held), started: 1 });
    });

    // The user takes the browser back as the plugin would, and the page the
    // router shows has not changed.
    it("a Back or a Forward to the page the router shows asks the router for nothing", async () => {
      const stand = await hold(held);

      await stand.mock.byUser(() =>
        stand.mock.go(held.entries.length - held.up.length),
      );
      stand.letGo();
      await settle();

      expect({
        ...placeOf(stand),
        refusals: stand.refusals,
        scrolls: stand.mock.scrolls,
      }).toStrictEqual({ ...originOf(held), refusals: [], scrolls: [] });
    });

    // The browser loads another document. A push leaves the entry of the held
    // navigation behind, and the return is asked for by the end of its event:
    // later, it ends the load in one engine or another.
    it.each(STARTED_LOADS)(
      "$name comes, started by $by",
      async ({ by, load, url, asksBack }) => {
        const stand = await hold(held);

        stand.mock.precededBy(`${ORIGIN}/before`);

        const traverseTo = vi.spyOn(stand.mock, "traverseTo");
        let byTheEndOfItsEvent = 0;

        await STARTS[by](stand, () => {
          load(stand);
          byTheEndOfItsEvent = traverseTo.mock.calls.length;
        });
        stand.letGo();
        await settle();

        expect({
          documents: stand.mock.crossDocumentNavigations,
          returns: byTheEndOfItsEvent,
          later: traverseTo.mock.calls.length - byTheEndOfItsEvent,
        }).toStrictEqual({
          documents: [url(held)],
          returns: asksBack ? 1 : 0,
          later: 0,
        });
      },
    );

    // Nothing takes the page elsewhere.
    it.each(KEEPS_THE_PAGE)(
      "$name leaves the page the router shows",
      async ({ make, starts = 1 }) => {
        const stand = await hold(held);
        const before = stand.heard();

        stand.mock.loadNothing();
        await stand.mock.byUser(() => {
          make(stand);
        });
        stand.letGo();
        await settle();

        expect({
          ...placeOf(stand),
          started: stand.heard() - before,
        }).toStrictEqual({ ...originOf(held), started: starts });
      },
    );

    // Nothing is asked within the event of a replace, and nothing tells the
    // page that no page has come: the next navigation finds out.
    it.each([
      {
        name: "a link a guard refuses",
        make: link("/closed"),
        ends: ({ refused }: Held): Place => refused,
      },
      {
        name: "a download",
        make: ({ mock }: Stand): void => {
          mock.download(REPORT);
        },
        ends: originOf,
      },
      {
        name: "a link a later listener cancels",
        make: (stand: Stand): void => {
          cancelLater(stand);
          link("/login")(stand);
        },
        ends: originOf,
      },
    ])(
      "$name returns to the page the router shows after a file location.replace() has brought",
      async ({ make, ends }) => {
        const stand = await hold(held);

        stand.mock.loadNothing();
        stand.mock.navigate(REPORT, { history: "replace" });
        await settle();
        await stand.mock.byUser(() => {
          make(stand);
        });
        stand.letGo();
        await settle();

        expect(placeOf(stand)).toStrictEqual(ends(held));
      },
    );

    // Chromium alone tells the page.
    it("window.stop() returns to the page the router shows when it ends location.replace() onto a page of the server", async () => {
      const stand = await hold(held);

      stand.mock.loadNothing();
      stand.mock.abortLeftNavigations();
      stand.mock.navigate(REPORT, { history: "replace" });
      await settle();
      stand.mock.stop();
      await settle();

      expect(placeOf(stand)).toStrictEqual(originOf(held));
    });
  });

  // WebKit gives a return within the event of a load up for the load. On the
  // next task it takes one and keeps the load, unless a script has started it.
  describe("in WebKit", () => {
    const held = pushed("", "/held");
    const holdInWebKit = async (): Promise<Stand> => {
      const stand = await hold(held);

      stand.mock.giveReturnsUp();

      return stand;
    };

    it.each([
      { name: "a link to a file of the server", make: link("/files/report") },
      {
        name: "a form the server answers with a file",
        make: ({ mock }: Stand): unknown =>
          mock.submitForm(REPORT, new FormData()),
      },
    ])("$name returns to the page the router shows", async ({ make }) => {
      const stand = await holdInWebKit();

      stand.mock.loadNothing();
      await stand.mock.byUser(() => make(stand));
      await settle();

      expect(placeOf(stand)).toStrictEqual(originOf(held));
    });

    it.each([
      {
        name: "a link",
        by: "the user" as const,
        load: link("/files/report"),
      },
      {
        name: "location.assign()",
        by: "a script" as const,
        load: ASSIGNED.load,
      },
    ])("a page of the server $name opens comes", async ({ by, load }) => {
      const stand = await holdInWebKit();

      await STARTS[by](stand, () => {
        load(stand);
      });
      await settle();

      expect(stand.mock.crossDocumentNavigations).toStrictEqual([REPORT]);
    });
  });

  // The router's own newer navigation has cancelled the held one, whose handler
  // waits for the end of it.
  describe("a link a held router.navigate() has cancelled", () => {
    const held = pushed("", "/held");
    const holdBoth = async (): Promise<Stand> => {
      const stand = await hold(held);

      stand.router.navigate("slow").catch(() => undefined);
      await settle();

      return stand;
    };

    // Back reaches the page the router shows, which cancels nothing of its own.
    it.each(NEWER.filter(({ make }) => make !== back))(
      "$name decides where the page ends",
      async (newer) => {
        const stand = await holdBoth();

        await stand.mock.byUser(() => newer.make(stand, held));
        stand.letGo();
        await settle();

        expect(placeOf(stand)).toStrictEqual(newer.ends(held));
      },
    );
  });

  // The page behind stays in the history: a return in the meantime would have
  // the router write its redirect over it.
  describe.each([
    {
      name: "a link whose guard sends it on to a slow page",
      start: (): Promise<Stand> => hold(pushed("", "/guarded")),
      ends: { entries: ["/home", "/slow"], index: 1, route: "slow" },
    },
    {
      name: "a link whose guard sends it on to a page that refuses it",
      start: (): Promise<Stand> => hold(pushed("", "/denied")),
      ends: { entries: ["/home", "/denied"], index: 0, route: "home" },
    },
    {
      name: "a link router.navigate() has overtaken",
      start: async (): Promise<Stand> => {
        const stand = await hold(pushed("", "/held"));

        stand.router.navigate("slow").catch(() => undefined);

        return stand;
      },
      ends: { entries: ["/home", "/held", "/slow"], index: 2, route: "slow" },
    },
  ])("$name", ({ start, ends }) => {
    it.each(KEEPS_THE_PAGE)(
      "$name leaves the end to the router",
      async ({ make, starts = 1 }) => {
        const stand = await start();
        const before = stand.heard();

        stand.mock.loadNothing();
        await stand.mock.byUser(() => {
          make(stand);
        });
        await settle();

        const { index, route } = placeOf(stand);
        const started = stand.heard() - before;

        stand.letGo();
        await settle();

        expect([{ index, route, started }, placeOf(stand)]).toStrictEqual([
          { index: 1, route: "home", started: starts },
          ends,
        ]);
      },
    );
  });

  // Two calls of a script in one task: the handler of the first hears of its
  // refusal once the second has started.
  it.each([
    { name: "a guard refuses", path: "/closed" },
    { name: "no route matches", path: "/nowhere" },
    { name: "a route cannot read", path: "/torn" },
  ])(
    "a navigation started right after one to an address $name ends on its own",
    async ({ path }) => {
      const stand = await standOn(["/home"]);

      stand.mock.runHandlersWithinCall();
      stand.mock.historyPushState(`${ORIGIN}${path}`);
      stand.mock.historyPushState(`${ORIGIN}/held`);
      await settle();
      stand.letGo();
      await settle();

      expect(placeOf(stand)).toStrictEqual({
        entries: ["/home", path, "/held"],
        index: 2,
        route: "held",
      });
    },
  );

  // The browser stands at the fragment already, so its event reports no change.
  it("a link to a fragment opens its part when it is pressed again after a file location.replace() has brought", async () => {
    const stand = await hold(pushed("", "/slides#part", "/slides"));

    stand.mock.loadNothing();
    stand.mock.navigate(REPORT, { history: "replace" });
    await settle();
    await stand.mock.byUser(() => link("/slides#part")(stand));
    stand.letGo();
    await settle();

    expect(placeOf(stand)).toStrictEqual({
      entries: ["/slides", "/slides#part"],
      index: 1,
      route: "slides#part",
    });
  });

  // `history.pushState()` of the URL in view, the entry of a dialog that a Back
  // closes. The router shows that page and holds nothing, but its handler hears
  // so a few microtasks later.
  describe.each([
    { where: "at the URL of the page", at: "/list", url: "/list" },
    { where: "at a fragment of its own", at: "/list", url: "/list#dialog" },
    { where: "under a base", base: "/app", at: "/app/list", url: "/app/list" },
    // The router prints that query as `it's`.
    {
      where: "at a URL the browser spells its own way",
      page: "/list?q=it's",
      at: "/list?q=it%27s",
      url: "/list?q=it%27s",
    },
    {
      where: "on a page no route matches",
      page: "/gone",
      at: "/gone",
      url: "/gone",
      shows: UNKNOWN_ROUTE,
      options: { allowNotFound: true },
    },
    // The address opens another page than the one the router shows (#3320).
    {
      where: "over a 404 in place of the page",
      at: "/list",
      url: "/list",
      shows: UNKNOWN_ROUTE,
      arrive: ({ router }: Stand): void => {
        router.navigateToNotFound();
      },
    },
  ])("the entry of a dialog $where, made in the same task", (dialog) => {
    const { base = "", page = "/list", at, url, shows = "list" } = dialog;

    it.each([
      {
        name: "a mailto: link",
        make: ({ mock }: Stand): unknown => mock.navigate("mailto:a@b.c"),
      },
      {
        name: "a file of the server",
        make: ({ mock }: Stand): unknown => mock.navigate(REPORT),
      },
      {
        name: "a download",
        make: ({ mock }: Stand): void => {
          mock.download(REPORT);
        },
      },
      {
        name: "window.stop()",
        starts: 0,
        make: ({ mock }: Stand): void => {
          mock.stop();
        },
      },
    ])(
      "stays at $name, and a link a guard refuses returns to it",
      async ({ make, starts = 1 }) => {
        const stand = await standOn(
          ["/home", page],
          (mock) => navigationPluginOver(mock, { base }),
          base,
          dialog.options,
        );

        dialog.arrive?.(stand);
        stand.mock.loadNothing();
        stand.mock.runHandlersWithinCall();
        stand.mock.historyPushState(`${ORIGIN}${url}`);

        const before = stand.heard();

        make(stand);
        await settle();

        const { index, route } = placeOf(stand);
        const started = stand.heard() - before;

        await stand.mock.byUser(() => link(`${base}/closed`)(stand));
        await settle();

        expect([{ index, route, started }, placeOf(stand)]).toStrictEqual([
          { index: 2, route: shows, started: starts },
          {
            entries: [`${base}/home`, at, url, `${base}/closed`],
            index: 2,
            route: shows,
          },
        ]);
      },
    );
  });

  // The list remembers the row in its fragment, and the item opens in the same
  // task: the page is where the first of the two has put it.
  it("a file returns the page to the entry a script has rewritten right before the held navigation", async () => {
    const stand = await standOn(["/home", "/list"]);

    stand.mock.loadNothing();
    stand.mock.runHandlersWithinCall();
    stand.mock.historyReplaceState(`${ORIGIN}/list#row-42`);
    stand.mock.navigate(`${ORIGIN}/held`);
    await settle();
    await stand.mock.byUser(() => stand.mock.navigate(REPORT));
    await settle();

    expect(stand.mock.currentUrl).toBe(`${ORIGIN}/list#row-42`);
  });

  // A write would take the place of the load.
  it("a page of the server comes when a link has dropped the entry of the page", async () => {
    const stand = await standOn(["/home", "/list", "/draft"]);

    await stand.mock.byUser(() => back(stand));
    await settle();
    await stand.mock.byUser(() => link("/about")(stand));
    await settle();
    await stand.mock.byUser(() => stand.mock.navigate(REPORT));
    await settle();

    expect(stand.mock.crossDocumentNavigations).toStrictEqual([REPORT]);
  });

  it("a page of the server sends nobody back from a page the router has opened itself", async () => {
    const stand = await hold(pushed("", "/held"));
    const opened = stand.router.navigate("held");

    stand.letGo();
    await opened;
    await settle();

    const traverseTo = vi.spyOn(stand.mock, "traverseTo");

    await stand.mock.byUser(() => stand.mock.navigate(REPORT));
    await settle();

    expect(stand.mock.crossDocumentNavigations).toStrictEqual([REPORT]);
    expect(traverseTo).not.toHaveBeenCalled();
  });

  // `navigateToNotFound()` writes no URL: the entry of the held link is that of
  // the not-found page from then on.
  it("a link a guard refuses returns to the entry the app has put its not-found page on", async () => {
    const stand = await hold(pushed("", "/held"));

    stand.router.navigateToNotFound("/gone");
    await settle();
    await stand.mock.byUser(() => link("/closed")(stand));
    await settle();

    expect(placeOf(stand)).toStrictEqual({
      entries: ["/home", "/held", "/closed"],
      index: 1,
      route: UNKNOWN_ROUTE,
    });
  });

  it("window.stop() returns from the next page of a list a leave animation holds", async () => {
    const stand = await hold(pushed("", "/slides?page=2", "/slides?page=1"));

    await stand.mock.byUser(() => {
      stand.mock.stop();
    });
    stand.letGo();
    await settle();

    expect({
      ...placeOf(stand),
      route: stand.router.getState()?.path,
    }).toStrictEqual({
      entries: ["/slides?page=1", "/slides?page=2"],
      index: 0,
      route: "/slides?page=1",
    });
  });

  it("window.stop() returns from a slow link over one a held router.navigate() has cancelled", async () => {
    const stand = await hold(pushed("", "/held"));

    stand.router.navigate("slow").catch(() => undefined);
    await settle();
    await stand.mock.byUser(() => link("/rejects")(stand));
    await settle();
    stand.mock.stop();
    await settle();

    expect(placeOf(stand)).toStrictEqual({
      entries: ["/home", "/held", "/rejects"],
      index: 0,
      route: "home",
    });
  });

  // The link has arrived: nothing is held, though the router has not moved.
  it("a mailto: link leaves the entry a link to an alias of the page has made", async () => {
    const stand = await standOn(["/login"]);

    stand.mock.loadNothing();
    await stand.mock.byUser(() => link("/old")(stand));
    await settle();
    await stand.mock.byUser(() => stand.mock.navigate("mailto:a@b.c"));
    await settle();

    expect(placeOf(stand)).toStrictEqual({
      entries: ["/login", "/login"],
      index: 1,
      route: "login",
    });
  });

  // `location.replace()` puts the held navigation on the entry of the page the
  // router shows, so no entry is left to go back to.
  describe("location.replace()", () => {
    const holdReplace = async (): Promise<Stand> => {
      const stand = await standOn(["/home"]);

      stand.mock.navigate(`${ORIGIN}/held`, { history: "replace" });
      await settle();

      return stand;
    };

    it("a link a guard refuses leaves its own entry to the page", async () => {
      const stand = await holdReplace();

      await stand.mock.byUser(() => link("/closed")(stand));
      await settle();

      expect(placeOf(stand)).toStrictEqual({
        entries: ["/held", "/home"],
        index: 1,
        route: "home",
      });
    });

    // The key of that entry is the page's, and its URL is not.
    it("a Back onto its entry from a slow link opens its page", async () => {
      const stand = await holdReplace();

      await stand.mock.byUser(() => link("/slow")(stand));
      await settle();
      await stand.mock.byUser(() => back(stand));
      stand.letGo();
      await settle();

      expect(placeOf(stand)).toStrictEqual({
        entries: ["/held", "/slow"],
        index: 0,
        route: "held",
      });
    });

    // The return is a write here, and one within its event cancels a download.
    it("a download puts the page back on its entry, and the file comes", async () => {
      const stand = await holdReplace();

      await stand.mock.byUser(() => {
        stand.mock.download(REPORT);
      });
      await settle();

      expect({ ...placeOf(stand), files: stand.mock.downloads }).toStrictEqual({
        entries: ["/home"],
        index: 0,
        route: "home",
        files: [REPORT],
      });
    });

    it("window.stop() puts the page back on its entry, which the browser has not left", async () => {
      const stand = await holdReplace();
      const traverseTo = vi.spyOn(stand.mock, "traverseTo");

      stand.mock.stop();
      await settle();

      expect({
        ...placeOf(stand),
        returns: traverseTo.mock.calls.length,
      }).toStrictEqual({
        entries: ["/home"],
        index: 0,
        route: "home",
        returns: 0,
      });
    });

    it.each([
      { name: "comes", first: async (): Promise<void> => {} },
      {
        name: "comes after a slow link",
        first: (stand: Stand): Promise<void> =>
          stand.mock.byUser(() => link("/slow")(stand)),
      },
    ])(
      "a page of the server $name: a write would take its place",
      async ({ first }) => {
        const stand = await holdReplace();

        await first(stand);
        await settle();

        const traverseTo = vi.spyOn(stand.mock, "traverseTo");

        await stand.mock.byUser(() => stand.mock.navigate(REPORT));
        await settle();

        expect({
          documents: stand.mock.crossDocumentNavigations,
          returns: traverseTo.mock.calls.length,
        }).toStrictEqual({ documents: [REPORT], returns: 0 });
      },
    );
  });

  // A refusal aborts the signal of its navigation as well, once the return is
  // asked for, and one can end two navigations at once. While the return
  // travels, a custom browser goes on answering the entry it leaves.
  describe("a custom browser", () => {
    const standOnCustom = async (): Promise<Stand> => {
      const stand = await standOn(["/home"], (mock) =>
        navigationPluginFactory({}, createMockNavigationBrowser(mock)),
      );

      stand.mock.hangTraversals();

      return stand;
    };

    it("goes back once from a link a guard refuses", async () => {
      const stand = await standOnCustom();
      const traverseTo = vi.spyOn(stand.mock, "traverseTo");

      link("/closed")(stand);
      await settle();

      expect(traverseTo).toHaveBeenCalledTimes(1);
    });

    it("goes back once from a refused link and the held one behind it", async () => {
      const stand = await standOnCustom();
      const traverseTo = vi.spyOn(stand.mock, "traverseTo");

      link("/held")(stand);
      await settle();
      stand.router.navigate("slow").catch(() => undefined);
      await settle();
      await stand.mock.byUser(() => link("/closed")(stand));
      await settle();

      expect(traverseTo).toHaveBeenCalledTimes(1);
    });
  });
});
