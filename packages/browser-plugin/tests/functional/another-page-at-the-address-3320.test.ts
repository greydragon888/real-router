import { createRouter, errorCodes, UNKNOWN_ROUTE } from "@real-router/core";
import { getRoutesApi } from "@real-router/core/api";
import { afterEach, describe, expect, it } from "vitest";

import { browserPluginFactory } from "@real-router/browser-plugin";

import type { Route, Router, RouterError } from "@real-router/core";

// The router can show a page that its address does not open: a page that found
// its record missing shows the 404 in its place, `navigate()` opens the parent
// of an index route. A step between the entries of that address keeps the page,
// and a navigation to another page of it takes the entry (#3320).

const HOME: Route = { name: "home", path: "/" };
const REPORT: Route = { name: "report", path: "/reports/:id" };
const USERS: Route = {
  name: "users",
  path: "/users",
  children: [{ name: "index", path: "/" }],
};

// A traversal and what the plugin does about it take a task each.
const settle = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  }
};

let router: Router;
/** What `onTransitionError` has heard since the router started. */
let refusals: unknown[];

async function startAt(
  url: string,
  routes: readonly Route[],
  allowNotFound = true,
): Promise<void> {
  globalThis.history.pushState(null, "", url);
  router = createRouter([HOME, ...routes], { allowNotFound });
  router.usePlugin(browserPluginFactory());
  await router.start();
  refusals = [];
  router.usePlugin(() => ({
    onTransitionError: (_to, _from, error) => {
      refusals.push((error as RouterError).code);
    },
  }));
}

/** The page the entry in view records. */
const recorded = (): string | undefined =>
  (globalThis.history.state as { name?: string } | null)?.name;

/** The page the router shows, and the one the entry it stands on records. */
const pages = (): (string | undefined)[] => [
  router.getState()?.name,
  recorded(),
];

interface Page {
  readonly title: string;
  readonly url: string;
  /**
   * Leaves the router on the page `shown` names, at `url`. `before` runs while
   * the router still shows the page that was there first.
   */
  readonly show: (before?: () => void) => Promise<unknown>;
  readonly shown: string;
}

const PAGES: readonly Page[] = [
  {
    title: "the 404 a page showed in its place",
    url: "/reports/q3",
    show: async (before) => {
      await startAt("/reports/q3", [REPORT]);
      before?.();
      router.navigateToNotFound();
    },
    shown: UNKNOWN_ROUTE,
  },
  {
    title: "that 404 under allowNotFound: false",
    url: "/reports/q3",
    show: async (before) => {
      await startAt("/reports/q3", [REPORT], false);
      before?.();
      router.navigateToNotFound();
    },
    shown: UNKNOWN_ROUTE,
  },
  {
    title: "the 404 of an address whose route came after it",
    url: "/reports/q3",
    show: async (before) => {
      await startAt("/reports/q3", []);
      before?.();
      getRoutesApi(router).add([REPORT]);
    },
    shown: UNKNOWN_ROUTE,
  },
  {
    title: "the parent of an index route",
    url: "/users",
    show: async (before) => {
      await startAt("/users", [USERS]);
      before?.();
      await router.navigate("users");
    },
    shown: "users",
  },
];

/** A dialog that Back closes: an entry of its own at the page's URL. */
const openDialog = (): void => {
  globalThis.history.pushState({ dialog: true }, "");
};

const travel = async (delta: number): Promise<void> => {
  globalThis.history.go(delta);
  await settle();
};

const EVENTS: readonly {
  readonly event: string;
  readonly before?: () => void;
  readonly make: () => Promise<void>;
  /** How many events of the page's own URL it makes. */
  readonly steps: number;
}[] = [
  {
    event: "the Back that closes a dialog, onto an entry a script rewrote",
    make: async () => {
      globalThis.history.replaceState({ own: true }, "");
      openDialog();
      await travel(-1);
    },
    steps: 1,
  },
  {
    // The entry under the dialog records the page that was there first.
    event: "the Back that closes a dialog opened before the page",
    before: openDialog,
    make: () => travel(-1),
    steps: 1,
  },
  {
    event: "the Forward that opens the dialog again",
    make: async () => {
      openDialog();
      await travel(-1);
      await travel(1);
    },
    steps: 2,
  },
  {
    // The browsers give the entry of the link a null state; jsdom's own click
    // reports `undefined` (measured on Chromium 160 and WebKit 27.2).
    event: "a click on a link to #",
    make: async () => {
      globalThis.history.pushState(null, "", "#");
      globalThis.dispatchEvent(new PopStateEvent("popstate", { state: null }));
      await settle();
    },
    steps: 1,
  },
];

/** Two pages of one URL: the router shows `shown`, and the next one opens. */
const PAIRS: readonly {
  readonly pair: string;
  readonly show: () => Promise<unknown>;
  readonly shown: string;
  readonly opens: string;
}[] = [
  {
    pair: "from an index route to its parent",
    show: () => startAt("/users", [USERS]),
    shown: "users.index",
    opens: "users",
  },
  {
    pair: "from the parent to its index route",
    show: async () => {
      await startAt("/", [USERS]);
      await router.navigate("users");
    },
    shown: "users",
    opens: "users.index",
  },
  {
    pair: "from a catch-all to a route added after it",
    show: async () => {
      await startAt("/late", [{ name: "missing", path: "/*rest" }]);
      getRoutesApi(router).add([{ name: "late", path: "/late" }]);
    },
    shown: "missing",
    opens: "late",
  },
];

describe("the tables of #3320", () => {
  it("hold every page, every event and every pair", () => {
    expect(PAGES).toHaveLength(4);
    expect(EVENTS).toHaveLength(4);
    expect(PAIRS).toHaveLength(3);
  });
});

describe("a page its address does not open (#3320)", () => {
  afterEach(() => {
    router.stop();
  });

  it("stays at its fragment through the steps of a dialog", async () => {
    await startAt("/users#part", [USERS]);
    await router.navigate("users");

    const state = router.getState();

    openDialog();
    await travel(-1);
    await travel(1);

    expect(router.getState()).toBe(state);
    expect(pages()).toStrictEqual(["users", "users"]);
    expect(globalThis.location.hash).toBe("#part");
  });

  it("stays through the Back onto the entry of the 404 that was there first", async () => {
    await startAt("/reports/q3", []);
    openDialog();
    getRoutesApi(router).add([REPORT]);
    await router.navigate("report", { id: "q3" });

    const state = router.getState();

    await travel(-1);

    expect(router.getState()).toBe(state);
    expect(pages()).toStrictEqual(["report", "report"]);
    expect(refusals).toStrictEqual([]);
  });

  it("stays through a jump to the entry of another page of its URL, past home", async () => {
    await startAt("/users", [USERS]);
    await router.navigate("home");
    await router.navigate("users");

    const state = router.getState();

    await travel(-2);

    expect(router.getState()).toBe(state);
    expect(pages()).toStrictEqual(["users", "users"]);
    expect(refusals).toStrictEqual([]);

    // The browser stays on the entry it jumped to.
    await travel(1);

    expect(pages()).toStrictEqual(["home", "home"]);
  });

  describe.each(PAGES)("$title", ({ url, show, shown }) => {
    it.each(EVENTS)("stays through $event", async ({ before, make }) => {
      await show(before);

      const state = router.getState();

      expect(state).toMatchObject({ name: shown, path: url });

      await make();

      expect(router.getState()).toBe(state);
      // The entry is the page's, so a later Back to it opens that page.
      expect(recorded()).toBe(shown);
      expect(globalThis.location.pathname).toBe(url);
    });
  });

  // The control: core is asked for the page the address opens, and refuses it.
  it.each(EVENTS)(
    "core refuses the page of the address through $event",
    async ({ before, make, steps }) => {
      await startAt("/reports/q3", [REPORT]);
      before?.();

      const state = router.getState();

      await make();

      expect(router.getState()).toBe(state);
      expect(refusals).toStrictEqual(
        Array.from({ length: steps }, () => errorCodes.SAME_STATES),
      );
    },
  );
});

describe("a navigation to another page of the URL (#3320)", () => {
  afterEach(() => {
    router.stop();
  });

  it.each(PAIRS)("$pair takes the entry", async ({ show, shown, opens }) => {
    await show();

    const entries = globalThis.history.length;

    expect(pages()).toStrictEqual([shown, shown]);

    await router.navigate(opens);

    expect(pages()).toStrictEqual([opens, opens]);
    expect(globalThis.history).toHaveLength(entries);
  });

  // Without the rule of the plugin, such a navigation adds an entry.
  it.each([{ force: true }, { force: true, replace: false }])(
    "takes the entry with %j",
    async (options) => {
      await startAt("/users", [USERS]);

      const entries = globalThis.history.length;

      await router.navigate("users", {}, undefined, options);

      expect(pages()).toStrictEqual(["users", "users"]);
      expect(globalThis.history).toHaveLength(entries);
    },
  );

  it("leaves the page before the pair one Back away", async () => {
    await startAt("/", [USERS]);
    await router.navigate("users.index");
    await router.navigate("users");
    await travel(-1);

    expect(pages()).toStrictEqual(["home", "home"]);
  });

  it.each(["part", "#part"])(
    "takes the entry with the fragment the URL has, asked for as %s",
    async (hash) => {
      await startAt("/users#part", [USERS]);

      const entries = globalThis.history.length;

      await router.navigate("users", {}, undefined, { hash });

      expect(pages()).toStrictEqual(["users", "users"]);
      expect(globalThis.history).toHaveLength(entries);
    },
  );

  it("gets an entry of its own with another fragment", async () => {
    await startAt("/users", [USERS]);

    const entries = globalThis.history.length;

    await router.navigate("users", {}, undefined, { hash: "part" });

    expect(pages()).toStrictEqual(["users", "users"]);
    expect(globalThis.history).toHaveLength(entries + 1);

    await travel(-1);

    expect(pages()).toStrictEqual(["users.index", "users.index"]);
  });
});
