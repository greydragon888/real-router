import { createRouter, errorCodes, UNKNOWN_ROUTE } from "@real-router/core";
import { getRoutesApi } from "@real-router/core/api";
import { afterEach, describe, expect, it } from "vitest";

import { hashPluginFactory } from "@real-router/hash-plugin";

import type { Route, Router, RouterError } from "@real-router/core";

// The router can show a page that its address does not open: a page that found
// its record missing shows the 404 in its place, `navigate()` opens the parent
// of an index route. Back and Forward between the entries of that address keep
// the page; a link to it, which arrives as a `popstate` too, opens the address.
// A navigation to another page of the address takes the entry (#3320).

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
  path: string,
  routes: readonly Route[],
  allowNotFound = true,
): Promise<void> {
  globalThis.history.pushState(null, "", `/#${path}`);
  router = createRouter([HOME, ...routes], { allowNotFound });
  router.usePlugin(hashPluginFactory());
  await router.start();
  refusals = [];
  router.usePlugin(() => ({
    onTransitionError: (_to, _from, error) => {
      refusals.push((error as RouterError).code);
    },
  }));
}

interface Page {
  readonly title: string;
  readonly path: string;
  /**
   * Leaves the router on the page `shown` names, at `path`. `before` runs while
   * the router still shows the page that was there first.
   */
  readonly show: (before?: () => void) => Promise<unknown>;
  readonly shown: string;
  /** The page the address opens. */
  readonly opens: string;
}

const PAGES: readonly Page[] = [
  {
    title: "the 404 a page showed in its place",
    path: "/reports/q3",
    show: async (before) => {
      await startAt("/reports/q3", [REPORT]);
      before?.();
      router.navigateToNotFound();
    },
    shown: UNKNOWN_ROUTE,
    opens: "report",
  },
  {
    title: "that 404 under allowNotFound: false",
    path: "/reports/q3",
    show: async (before) => {
      await startAt("/reports/q3", [REPORT], false);
      before?.();
      router.navigateToNotFound();
    },
    shown: UNKNOWN_ROUTE,
    opens: "report",
  },
  {
    title: "the 404 of an address whose route came after it",
    path: "/reports/q3",
    show: async (before) => {
      await startAt("/reports/q3", []);
      before?.();
      getRoutesApi(router).add([REPORT]);
    },
    shown: UNKNOWN_ROUTE,
    opens: "report",
  },
  {
    title: "the parent of an index route",
    path: "/users",
    show: async (before) => {
      await startAt("/users", [USERS]);
      before?.();
      await router.navigate("users");
    },
    shown: "users",
    opens: "users.index",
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
}[] = [
  {
    event: "the Back that closes a dialog, onto an entry a script rewrote",
    make: async () => {
      globalThis.history.replaceState({ own: true }, "");
      openDialog();
      await travel(-1);
    },
  },
  {
    // The entry under the dialog records the page that was there first.
    event: "the Back that closes a dialog opened before the page",
    before: openDialog,
    make: () => travel(-1),
  },
  {
    event: "the Forward that opens the dialog again",
    make: async () => {
      openDialog();
      await travel(-1);
      await travel(1);
    },
  },
  {
    event: "a hashchange past its popstate",
    make: async () => {
      globalThis.history.replaceState({ dialog: true }, "");
      globalThis.dispatchEvent(new HashChangeEvent("hashchange"));
      await settle();
    },
  },
];

/**
 * A click on a link to the fragment the URL has. Chromium and WebKit give the
 * entry a null state and fire a `popstate` alone; Firefox fires nothing, and
 * neither does jsdom (measured on Chromium 160, Firefox 159 and WebKit 27.2).
 */
const clickLinkToTheAddress = async (): Promise<void> => {
  globalThis.history.replaceState(null, "");
  globalThis.dispatchEvent(new PopStateEvent("popstate", { state: null }));
  await settle();
};

describe("the tables of #3320", () => {
  it("hold every page and every event", () => {
    expect(PAGES).toHaveLength(4);
    expect(EVENTS).toHaveLength(4);
  });
});

describe("a page its address does not open (#3320)", () => {
  afterEach(() => {
    router.stop();
  });

  describe.each(PAGES)("$title", ({ path, show, shown, opens }) => {
    it.each(EVENTS)("stays through $event", async ({ before, make }) => {
      await show(before);

      const state = router.getState();

      expect(state).toMatchObject({ name: shown, path });

      await make();

      expect(router.getState()).toBe(state);
      // The entry is the page's, so a later Back to it opens that page.
      expect(globalThis.history.state).toMatchObject({ name: shown, path });
      expect(globalThis.location.hash).toBe(`#${path}`);
    });

    it("gives way to a link to its address", async () => {
      await show();
      await clickLinkToTheAddress();

      expect(router.getState()).toMatchObject({ name: opens, path });
      expect(globalThis.history.state).toMatchObject({ name: opens, path });
    });
  });

  it("stays through the Back onto the entry of the 404 that was there first", async () => {
    await startAt("/reports/q3", []);
    openDialog();
    getRoutesApi(router).add([REPORT]);
    await router.navigate("report", { id: "q3" });

    const state = router.getState();

    await travel(-1);

    expect(router.getState()).toBe(state);
    expect(globalThis.history.state).toMatchObject({ name: "report" });
    expect(refusals).toStrictEqual([]);
  });

  it("stays through a jump to the entry of another page of its URL, past home", async () => {
    await startAt("/users", [USERS]);
    await router.navigate("home");
    await router.navigate("users");

    const state = router.getState();

    await travel(-2);

    expect(router.getState()).toBe(state);
    expect(globalThis.history.state).toMatchObject({ name: "users" });
    expect(refusals).toStrictEqual([]);
  });

  // The click on a link leaves such an entry, and the plugin cannot tell the two
  // apart: the entry of a dialog needs a state of its own.
  it("gives way to the Back between two dialogs opened with a null state", async () => {
    await startAt("/reports/q3", [REPORT]);
    router.navigateToNotFound();
    globalThis.history.pushState(null, "");
    globalThis.history.pushState(null, "");

    await travel(-1);

    expect(router.getState()).toMatchObject({ name: "report" });
    expect(globalThis.history.state).toMatchObject({ name: "report" });
  });

  // The control of `refusals`: core is asked for the page shown, and refuses it.
  it("a link to the address of the page shown is refused", async () => {
    await startAt("/reports/q3", [REPORT]);
    await clickLinkToTheAddress();

    expect(refusals).toStrictEqual([errorCodes.SAME_STATES]);
  });
});

describe("a navigation to another page of the address (#3320)", () => {
  afterEach(() => {
    router.stop();
  });

  it("takes the entry, and Back leaves the address", async () => {
    await startAt("/", [USERS]);
    await router.navigate("users.index");

    const entries = globalThis.history.length;

    await router.navigate("users");

    expect(globalThis.history).toHaveLength(entries);
    expect(globalThis.history.state).toMatchObject({ name: "users" });

    await travel(-1);

    expect(router.getState()).toMatchObject({ name: "home", path: "/" });
  });

  // Without the rule of the plugin, such a navigation adds an entry.
  it.each([{ force: true }, { force: true, replace: false }])(
    "takes the entry with %j",
    async (options) => {
      await startAt("/", [USERS]);
      await router.navigate("users.index");

      const entries = globalThis.history.length;

      await router.navigate("users", {}, undefined, options);

      expect(globalThis.history).toHaveLength(entries);
      expect(globalThis.history.state).toMatchObject({ name: "users" });
    },
  );

  // A link component can be written for the three URL plugins. This one
  // publishes no fragment, so the page has none to part with.
  it("takes the entry when it asks for no fragment", async () => {
    await startAt("/", [USERS]);
    await router.navigate("users.index");

    const entries = globalThis.history.length;

    await router.navigate("users", {}, undefined, { hash: "" });

    expect(globalThis.history).toHaveLength(entries);
    expect(globalThis.history.state).toMatchObject({ name: "users" });
  });
});
