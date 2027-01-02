import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter, UNKNOWN_ROUTE } from "@real-router/core";
import { getLifecycleApi, getPluginApi } from "@real-router/core/api";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createDirectionTracker } from "@real-router/react";

import type { Router } from "@real-router/core";

// jsdom's own history: a traversal fires `popstate` on a later task. jsdom
// keeps the object a write is given where a browser stores a clone, and the
// plugin copies what it writes (#2741).

// The traversal, the transition and the plugin's own return each take a task.
const settle = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  }
};

let router: Router | undefined;

/** The tracker is installed before the plugin, as it documents. */
async function setup(): Promise<{ router: Router; destroy: () => void }> {
  globalThis.history.replaceState(null, "", "/");

  const created = createRouter(
    [
      { name: "home", path: "/" },
      { name: "about", path: "/about" },
      { name: "contact", path: "/contact" },
    ],
    { defaultRoute: "home" },
  );
  const tracker = createDirectionTracker(created);

  created.usePlugin(browserPluginFactory());
  await created.start();
  await created.navigate("about");
  router = created;

  return { router: created, destroy: tracker.destroy };
}

describe("createDirectionTracker beside a URL plugin that returns from a refused Back (#2740)", () => {
  afterEach(() => {
    router?.stop();
    router = undefined;
    delete document.documentElement.dataset.navDirection;
  });

  it("the plugin's return does not label the next navigation back", async () => {
    const { router: r, destroy } = await setup();
    let refusing = true;

    getLifecycleApi(r).addDeactivateGuard("about", () => () => !refusing);

    try {
      globalThis.history.back();
      await settle();

      // The plugin took the browser back to the page the router stayed on.
      expect(globalThis.location.pathname).toBe("/about");

      refusing = false;
      await r.navigate("contact");

      expect(document.documentElement.dataset.navDirection).toBe("forward");
    } finally {
      destroy();
    }
  });

  it("a redirect committed while the return travels does not label the next navigation back (#2879)", async () => {
    const { router: r, destroy } = await setup();
    const go = globalThis.history.go.bind(globalThis.history);
    let refusing = true;

    getLifecycleApi(r).addDeactivateGuard("about", () => () => !refusing);

    const spy = vi
      .spyOn(globalThis.history, "go")
      .mockImplementationOnce((delta) => {
        go(delta);
        refusing = false;
        void r.navigate("contact", {}, undefined, { replace: true });
      });

    try {
      globalThis.history.back();
      await settle();

      expect(r.getState()?.name).toBe("contact");
      expect(globalThis.location.pathname).toBe("/contact");

      await r.navigate("home");

      expect(document.documentElement.dataset.navDirection).toBe("forward");
    } finally {
      spy.mockRestore();
      destroy();
    }
  });

  it("a return to an entry with a fragment is recognised too", async () => {
    const { router: r, destroy } = await setup();
    let refusing = true;

    await r.navigate("contact", {}, undefined, { hash: "team" });
    getLifecycleApi(r).addDeactivateGuard("contact", () => () => !refusing);

    try {
      globalThis.history.back();
      await settle();

      expect(globalThis.location.pathname + globalThis.location.hash).toBe(
        "/contact#team",
      );

      refusing = false;
      await r.navigate("home");

      expect(document.documentElement.dataset.navDirection).toBe("forward");
    } finally {
      destroy();
    }
  });

  it("a Back to another fragment of the page is labelled back", async () => {
    const { router: r, destroy } = await setup();

    await r.navigate("contact", {}, undefined, { hash: "team" });
    await r.navigate("contact", {}, undefined, { hash: "office", force: true });

    try {
      globalThis.history.back();
      await settle();

      expect(globalThis.location.hash).toBe("#team");
      expect(document.documentElement.dataset.navDirection).toBe("back");
    } finally {
      destroy();
    }
  });

  it("a URL plugin whose buildUrl throws: every popstate arms the flag, as without one", async () => {
    const created = createRouter([
      { name: "home", path: "/" },
      { name: "about", path: "/about" },
    ]);
    const tracker = createDirectionTracker(created);
    const unextend = getPluginApi(created).extendRouter({
      buildUrl: () => {
        throw new Error("no URL");
      },
    });

    await created.start("/");
    router = created;

    try {
      globalThis.dispatchEvent(new PopStateEvent("popstate"));
      await created.navigate("about");

      expect(document.documentElement.dataset.navDirection).toBe("back");
    } finally {
      tracker.destroy();
      unextend();
    }
  });

  it("a URL plugin whose buildUrl answers undefined: every popstate arms the flag, as without one", async () => {
    const created = createRouter([
      { name: "home", path: "/" },
      { name: "about", path: "/about" },
    ]);
    const tracker = createDirectionTracker(created);
    const unextend = getPluginApi(created).extendRouter({
      buildUrl: () => undefined,
    });

    await created.start("/");
    router = created;

    try {
      globalThis.dispatchEvent(new PopStateEvent("popstate"));
      await created.navigate("about");

      expect(document.documentElement.dataset.navDirection).toBe("back");
    } finally {
      tracker.destroy();
      unextend();
    }
  });

  it("control: an allowed Back is labelled back", async () => {
    const { destroy } = await setup();

    try {
      globalThis.history.back();
      await settle();

      expect(globalThis.location.pathname).toBe("/");
      expect(document.documentElement.dataset.navDirection).toBe("back");
    } finally {
      destroy();
    }
  });
});

// The router can show a page that its address does not open: the 404 a page
// showed in its place, the parent of an index route. A step between the entries
// of that address starts no transition (#3320).
describe("createDirectionTracker on a page its address does not open (#3320)", () => {
  afterEach(() => {
    router?.stop();
    router = undefined;
    delete document.documentElement.dataset.navDirection;
  });

  const ROUTES = [
    { name: "home", path: "/" },
    { name: "report", path: "/reports/:id" },
    { name: "users", path: "/users", children: [{ name: "index", path: "/" }] },
  ];

  // `buildUrl` prints no address for a 404: it answers "" without a base, which
  // resolves to the URL in view, and the base with one.
  const BASES = [
    { title: "browser-plugin", base: "" },
    { title: "browser-plugin under a base", base: "/app" },
  ];

  const PAGES = [
    {
      page: "the 404 a page showed in its place",
      shown: UNKNOWN_ROUTE,
      show: async (r: Router) => {
        await r.navigate("report", { id: "q3" });
        r.navigateToNotFound();
      },
    },
    {
      page: "the parent of an index route",
      shown: "users",
      show: (r: Router) => r.navigate("users"),
    },
  ];

  const openDialog = (): void => {
    globalThis.history.pushState({ name: "dialog" }, "");
  };

  const travel = async (delta: number): Promise<void> => {
    globalThis.history.go(delta);
    await settle();
  };

  const EVENTS = [
    {
      event: "the Back that closes a dialog",
      make: async () => {
        openDialog();
        await travel(-1);
      },
    },
    {
      event: "the Forward that opens it again",
      make: async () => {
        openDialog();
        await travel(-1);
        await travel(1);
      },
    },
    {
      event: "a Back from a dialog to another",
      make: async () => {
        openDialog();
        openDialog();
        await travel(-1);
      },
    },
    {
      event: "a click on a link to #",
      make: async () => {
        const link = document.createElement("a");

        link.href = "#";
        document.body.append(link);
        link.click();
        link.remove();
        await settle();
      },
    },
  ];

  /** Stands on the page `show` leaves, one entry after home. */
  async function standOn(
    base: string,
    show: (r: Router) => unknown,
  ): Promise<{ router: Router; destroy: () => void }> {
    globalThis.history.pushState(null, "", `${base}/`);

    const created = createRouter(ROUTES, { allowNotFound: true });
    const tracker = createDirectionTracker(created);

    created.usePlugin(browserPluginFactory({ base }));
    await created.start();
    await show(created);
    router = created;

    return { router: created, destroy: tracker.destroy };
  }

  // `buildUrl` of hash-plugin prints "#" for a 404, whatever the URL in view.
  it("a 404 under hash-plugin: the Back that closes a dialog leaves the next navigation forward", async () => {
    globalThis.history.pushState(null, "", "/#/reports/q3");

    const created = createRouter(ROUTES, { allowNotFound: true });
    const tracker = createDirectionTracker(created);
    const unextend = getPluginApi(created).extendRouter({
      buildUrl: (name: string) => (name === UNKNOWN_ROUTE ? "#" : "#/"),
      getLocation: () => globalThis.location.hash.slice(1),
    });

    router = created;

    try {
      await created.start("/reports/q3");
      created.navigateToNotFound();
      openDialog();
      await travel(-1);
      await created.navigate("home");

      expect(document.documentElement.dataset.navDirection).toBe("forward");
    } finally {
      tracker.destroy();
      unextend();
    }
  });

  it("has every base, page and event", () => {
    expect(BASES).toHaveLength(2);
    expect(PAGES).toHaveLength(2);
    expect(EVENTS).toHaveLength(4);
  });

  describe.each(BASES)("$title", ({ base }) => {
    describe.each(PAGES)("$page", ({ show, shown }) => {
      it.each(EVENTS)(
        "$event leaves the next navigation forward",
        async ({ make }) => {
          const { router: r, destroy } = await standOn(base, show);

          try {
            await make();

            expect(r.getState()?.name).toBe(shown);

            await r.navigate("home");

            expect(document.documentElement.dataset.navDirection).toBe(
              "forward",
            );
          } finally {
            destroy();
          }
        },
      );

      it("a Back to the page before is labelled back", async () => {
        const { router: r, destroy } = await standOn(base, show);

        try {
          await travel(-1);

          expect(r.getState()?.name).toBe("home");
          expect(document.documentElement.dataset.navDirection).toBe("back");
        } finally {
          destroy();
        }
      });
    });
  });
});
