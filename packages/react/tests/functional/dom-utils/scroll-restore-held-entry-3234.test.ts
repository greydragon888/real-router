// @vitest-environment jsdom
/**
 * `createScrollRestoration` while hydration holds the address (#3234). The
 * router stands on the state the server rendered, and the browser shows the
 * entry it opened, whose address shows another state: the position saved on
 * leaving that page, or on `pagehide`, goes under the key of that address's
 * state as well as under the router's, and Back to the entry reads it from
 * there. A commit that keeps the server's state keeps the entry, and the hold
 * ends at a commit of another state or at one after which the address has
 * changed.
 */
import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter } from "@real-router/core";
import { getLifecycleApi, getPluginApi } from "@real-router/core/api";
import { hydrateRouter, serializeRouterState } from "@real-router/ssr-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createScrollRestoration } from "../../../src/dom-utils";

import type { Plugin, PluginFactory, Router, State } from "@real-router/core";

const routes = [
  { name: "home", path: "/" },
  { name: "products", path: "/products?page" },
];

/** The payload a server that rendered `/products` ships. */
async function payload(): Promise<string> {
  const server = createRouter(routes);
  const state = await server.start("/products");

  server.dispose();

  return serializeRouterState(state);
}

// The real `sessionStorage` is not spyable under vitest + jsdom
// (IMPLEMENTATION_NOTES.md § "Adapter scroll tests mock `sessionStorage`").
function createMockStorage(): Storage {
  const store = new Map<string, string>();

  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return [...store.keys()][index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

// Throws when the navigation a cell waits for never lands.
async function until(predicate: () => boolean): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (predicate()) {
      return;
    }

    await new Promise((resolve) => setTimeout(resolve, 5));
  }

  throw new Error("the awaited navigation did not land");
}

// Runs the queued frames, and the frames they queue in turn.
function flush(frames: FrameRequestCallback[]): void {
  for (let i = 0; i < 20 && frames.length > 0; i++) {
    for (const cb of frames.splice(0)) {
      cb(0);
    }
  }
}

/** The positions saved, by key. */
const saved = (): Record<string, number> =>
  JSON.parse(sessionStorage.getItem("real-router:scroll") ?? "{}") as Record<
    string,
    number
  >;

/** Holds the step's navigation on its guard for 20 ms. */
function slowStep(router: Router): void {
  getLifecycleApi(router).addActivateGuard(
    "products",
    () => (toState: State) =>
      toState.search.page === 2
        ? new Promise<boolean>((resolve) => {
            setTimeout(() => {
              resolve(true);
            }, 20);
          })
        : true,
  );
}

/**
 * Publishes the page load's `"reload"` on the commit of the step, as
 * navigation-plugin hands the load's record to it (#3234).
 */
const loadedByReload: PluginFactory = (client) => {
  const claim = getPluginApi(client).claimContextNamespace("navigation");

  return {
    onTransitionStart: (toState) => {
      if (toState.context.hydration?.completes === true) {
        claim.write(toState, { navigationType: "reload" });
      }
    },
    teardown: () => {
      claim.release();
    },
  } satisfies Plugin;
};

describe("createScrollRestoration while hydration holds the address (#3234)", () => {
  let y: number;
  let frames: FrameRequestCallback[];
  let router: Router;
  let sr: { destroy: () => void } | undefined;

  /** A client the browser opened at `opened`, the server's `/products` page. */
  const client = (opened: string): Router => {
    history.replaceState(null, "", opened);
    router = createRouter(routes);
    router.usePlugin(browserPluginFactory());

    return router;
  };

  /** Back to the entry the browser opened, and the frames after it. */
  const backToOpened = async (): Promise<void> => {
    history.back();
    await until(() => router.getState()?.name === "products");
    flush(frames);
  };

  /**
   * A client opened at `opened` and hydrated, with scroll restoration
   * installed after `hydrateRouter`, as the five web adapters install it, or
   * before it, as Angular does.
   */
  const hydrated = async (
    order: "after" | "before",
    opened: string,
  ): Promise<void> => {
    if (order === "before") {
      sr = createScrollRestoration(client(opened), { mode: "restore" });
      await hydrateRouter(router, await payload());
    } else {
      await hydrateRouter(client(opened), await payload());
      sr = createScrollRestoration(router, { mode: "restore" });
    }
  };

  beforeEach(() => {
    y = 0;
    frames = [];
    vi.stubGlobal("sessionStorage", createMockStorage());
    vi.stubGlobal(
      "scrollTo",
      vi.fn((opts: ScrollToOptions) => {
        y = opts.top ?? 0;
      }),
    );
    vi.stubGlobal(
      "requestAnimationFrame",
      (cb: FrameRequestCallback): number => {
        frames.push(cb);

        return frames.length;
      },
    );
    Object.defineProperty(globalThis, "scrollY", {
      get: () => y,
      configurable: true,
    });
  });

  afterEach(() => {
    sr?.destroy();
    sr = undefined;
    router.dispose();
    vi.unstubAllGlobals();
    Object.defineProperty(globalThis, "scrollY", {
      value: 0,
      configurable: true,
      writable: true,
    });
    history.scrollRestoration = "auto";
    history.replaceState(null, "", "/");
  });

  it("Back returns to the position the page was left at when the application leaves it before the step", async () => {
    await hydrateRouter(client("/products?page=2"), await payload());
    sr = createScrollRestoration(router, { mode: "restore" });
    y = 500;
    await router.navigate("home");
    await router.completeHydration?.();
    flush(frames);
    await backToOpened();

    expect({ path: router.getState()?.path, y }).toStrictEqual({
      path: "/products?page=2",
      y: 500,
    });
  });

  it("a navigation that leaves the page before the step saves the position under the address when no route matches it, and under the router's state", async () => {
    // The step commits the not-found page there, whose path is the address.
    // The router's key takes it too, for an address rewritten in place.
    await hydrateRouter(client("/nowhere"), await payload());
    sr = createScrollRestoration(router, { mode: "restore" });
    y = 500;
    await router.navigate("home");

    expect(saved()).toStrictEqual({ "/nowhere": 500, "/products": 500 });
  });

  it("Back returns to the position the page was left at when a click supersedes the step", async () => {
    await hydrateRouter(client("/products?page=2"), await payload());
    sr = createScrollRestoration(router, { mode: "restore" });
    slowStep(router);

    const step = router.completeHydration?.();

    // The step's navigation waits on its guard.
    await new Promise((resolve) => setTimeout(resolve, 0));
    y = 500;
    await router.navigate("home");
    await step;
    flush(frames);
    await backToOpened();

    expect({ path: router.getState()?.path, y }).toStrictEqual({
      path: "/products?page=2",
      y: 500,
    });
  });

  it("Back returns to that position when scroll restoration is installed before hydration", async () => {
    sr = createScrollRestoration(client("/products?page=2"), {
      mode: "restore",
    });
    await hydrateRouter(router, await payload());
    flush(frames);
    y = 500;
    await router.navigate("home");
    flush(frames);
    await backToOpened();

    expect({ path: router.getState()?.path, y }).toStrictEqual({
      path: "/products?page=2",
      y: 500,
    });
  });

  it.each(["after", "before"] as const)(
    "a pagehide while the address is held saves the position under the entry the browser shows and under the router's state, scroll restoration installed %s hydration",
    async (order) => {
      await hydrated(order, "/products?page=2");
      y = 700;
      globalThis.dispatchEvent(new Event("pagehide"));

      expect(saved()).toStrictEqual({
        "/products?page=2": 700,
        "/products": 700,
      });
    },
  );

  it("a pagehide while the address is held saves the position under the address when matching it throws, and under the router's state", async () => {
    history.replaceState(null, "", "/products?page=x");
    router = createRouter([
      { name: "home", path: "/" },
      {
        name: "products",
        path: "/products?page",
        // A page that is not a number is refused while the URL is matched.
        decodeParams: ({ params, search }) => {
          if (search.page !== undefined && Number.isNaN(Number(search.page))) {
            throw new TypeError("page is not a number");
          }

          return { params, search };
        },
      },
    ]);
    router.usePlugin(browserPluginFactory());
    await hydrateRouter(router, await payload());
    sr = createScrollRestoration(router, { mode: "restore" });
    y = 700;
    globalThis.dispatchEvent(new Event("pagehide"));

    expect(saved()).toStrictEqual({
      "/products?page=x": 700,
      "/products": 700,
    });
  });

  it("a reload of the server's state while the address is held keeps the position", async () => {
    await hydrateRouter(client("/products?page=2"), await payload());
    sr = createScrollRestoration(router, { mode: "restore" });
    flush(frames);
    y = 500;
    await router.navigate("products", {}, {}, { reload: true });
    flush(frames);

    expect({ path: router.getState()?.path, y }).toStrictEqual({
      path: "/products",
      y: 500,
    });
  });

  it("after a step that fails, positions go under the address a later commit writes", async () => {
    await hydrateRouter(client("/products?page=2"), await payload());
    sr = createScrollRestoration(router, { mode: "restore" });
    getLifecycleApi(router).addActivateGuard(
      "products",
      () => (toState: State) => toState.search.page === undefined,
    );
    await router.completeHydration?.().catch(() => undefined);
    flush(frames);
    y = 500;
    await router.navigate("products", {}, {}, { reload: true });
    flush(frames);
    y = 400;
    await router.navigate("home");
    flush(frames);
    history.back();
    await until(() => router.getState()?.name === "products");
    flush(frames);

    expect({
      path: router.getState()?.path,
      y,
      saved: saved(),
    }).toStrictEqual({
      path: "/products",
      y: 400,
      saved: { "/products": 400, "/": 0 },
    });
  });

  it("installed while the start runs, it saves a pagehide under the entry the browser shows and under the router's state", async () => {
    getLifecycleApi(client("/products?page=2")).addActivateGuard(
      "products",
      () => (toState: State) =>
        toState.search.page === undefined
          ? new Promise<boolean>((resolve) => {
              setTimeout(() => {
                resolve(true);
              }, 5);
            })
          : true,
    );

    const hydrating = hydrateRouter(router, await payload());

    sr = createScrollRestoration(router, { mode: "restore" });
    await hydrating;
    y = 700;
    globalThis.dispatchEvent(new Event("pagehide"));

    expect(saved()).toStrictEqual({
      "/products?page=2": 700,
      "/products": 700,
    });
  });

  it.each(["after", "before"] as const)(
    "Back returns to the position the page was left at after the address is rewritten in place to the server's path, scroll restoration installed %s hydration",
    async (order) => {
      await hydrated(order, "/products?utm_source=mail");
      // A script strips the campaign query it has read. The address then
      // shows the server's state, and the step ends without a commit.
      history.replaceState(history.state, "", "/products");
      await router.completeHydration?.();
      flush(frames);
      y = 500;
      await router.navigate("home");
      flush(frames);
      await backToOpened();

      expect({ path: router.getState()?.path, y }).toStrictEqual({
        path: "/products",
        y: 500,
      });
    },
  );

  it.each([
    ["before the step", async (): Promise<void> => undefined],
    [
      "after the step",
      async (): Promise<void> => {
        await router.completeHydration?.();
      },
    ],
  ])(
    "a pagehide after the address is rewritten in place to the server's path saves the position under the router's state, the address the entry shows, %s",
    async (_moment, settle) => {
      await hydrated("after", "/products?utm_source=mail");
      history.replaceState(history.state, "", "/products");
      await settle();
      y = 700;
      globalThis.dispatchEvent(new Event("pagehide"));

      expect(saved()).toStrictEqual({
        "/products": 700,
        "/products?utm_source=mail": 700,
      });
    },
  );

  // The address of a navigation the router has not committed names the entry
  // the browser is on, not the page on screen: navigation-plugin commits an
  // intercepted link's URL at once, and an F5 then restores this page's
  // position on the destination.
  it("a pagehide while a Back the router has not committed shows another address saves no position under that address", async () => {
    history.replaceState(null, "", "/");
    history.pushState(null, "", "/products?page=2");
    await hydrated("after", "/products?page=2");

    let guarded = false;
    let release = (_allowed: boolean): void => undefined;

    getLifecycleApi(router).addActivateGuard("home", () => () => {
      guarded = true;

      return new Promise<boolean>((resolve) => {
        release = resolve;
      });
    });
    history.back();
    await until(() => guarded);
    y = 700;
    globalThis.dispatchEvent(new Event("pagehide"));

    const atPageHide = saved();

    release(true);
    await until(() => router.getState()?.name === "home");

    expect(atPageHide).toStrictEqual({
      "/products": 700,
      "/products?page=2": 700,
    });
  });

  it("after a step that fails, Back returns to the position the page was left at once the application writes the router's URL in place", async () => {
    await hydrated("after", "/products?page=2");
    getLifecycleApi(router).addActivateGuard(
      "products",
      () => (toState: State) => toState.search.page === undefined,
    );
    await router.completeHydration?.().catch(() => undefined);
    router.replaceHistoryState("products");
    flush(frames);
    y = 500;
    await router.navigate("home");
    flush(frames);
    await backToOpened();

    expect({ path: router.getState()?.path, y }).toStrictEqual({
      path: "/products",
      y: 500,
    });
  });

  it("a reload restores, at the step, the position the page was left at", async () => {
    // What `pagehide` saved under the address before the reload.
    sessionStorage.setItem(
      "real-router:scroll",
      JSON.stringify({ "/products?page=2": 900 }),
    );
    client("/products?page=2").usePlugin(loadedByReload);
    await hydrateRouter(router, await payload());
    sr = createScrollRestoration(router, { mode: "restore" });
    await router.completeHydration?.();
    flush(frames);

    expect({ path: router.getState()?.path, y }).toStrictEqual({
      path: "/products?page=2",
      y: 900,
    });
  });

  it("CONTROL: without a hydration, a pagehide saves the position under the router's state whatever the address shows, and throws nothing", async () => {
    await client("/products").start();
    history.replaceState(null, "", "/elsewhere");
    sr = createScrollRestoration(router, { mode: "restore" });
    y = 700;

    // jsdom reports a listener's exception as an `error` event on the window.
    const errors: unknown[] = [];
    const onError = (event: ErrorEvent): void => {
      errors.push(event.error);
      event.preventDefault();
    };

    globalThis.addEventListener("error", onError);
    globalThis.dispatchEvent(new Event("pagehide"));
    globalThis.removeEventListener("error", onError);

    expect({ saved: saved(), errors }).toStrictEqual({
      saved: { "/products": 700 },
      errors: [],
    });
  });

  it("CONTROL: once the step has moved the router, the position goes under the router's state", async () => {
    await hydrateRouter(client("/products?page=2"), await payload());
    sr = createScrollRestoration(router, { mode: "restore" });
    await router.completeHydration?.();
    flush(frames);
    y = 500;
    await router.navigate("home");
    flush(frames);

    expect(saved()).toStrictEqual({ "/products?page=2": 500 });
  });
});
