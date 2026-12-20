import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter } from "@real-router/core";
import { getLifecycleApi, getPluginApi } from "@real-router/core/api";
import { hydrateRouter, serializeRouterState } from "@real-router/ssr-utils";
import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RouterProvider } from "@real-router/react";

import type { Plugin, PluginFactory, Router, State } from "@real-router/core";

/**
 * #3234 — scroll restoration while hydration holds the address. The router
 * stands on the state the server rendered and the browser on the entry it
 * opened, whose address shows another state, until the step the provider takes
 * after its first render. A position saved on leaving that page, or on
 * `pagehide`, goes under the key of that address's state as well as under the
 * router's, and Back to the entry reads it from there.
 *
 * The step's body runs a microtask after the provider calls it, so code right
 * after `render()` runs while the address is held.
 */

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

/** The positions saved, by key. */
const saved = (): Record<string, number> =>
  JSON.parse(sessionStorage.getItem("real-router:scroll") ?? "{}") as Record<
    string,
    number
  >;

/**
 * Publishes the page load's `"reload"` on the commit of the step, as
 * navigation-plugin hands the load's record to it.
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

describe("RouterProvider scrollRestoration while hydration holds the address (#3234)", () => {
  let y: number;
  let frames: FrameRequestCallback[];
  let router: Router;

  /** A client the browser opened at `opened`, the server's `/products` page. */
  const client = (opened: string): Router => {
    history.replaceState(null, "", opened);
    router = createRouter(routes);
    router.usePlugin(browserPluginFactory());

    return router;
  };

  /** A client opened at `opened`, hydrated. */
  const hydrated = async (opened: string): Promise<Router> => {
    await hydrateRouter(client(opened), await payload());

    return router;
  };

  /** The provider over `router`, which takes the step after this render. */
  const mount = (): void => {
    render(
      <RouterProvider router={router} scrollRestoration={{ mode: "restore" }}>
        <div />
      </RouterProvider>,
    );
  };

  // Runs the queued frames, and the frames they queue in turn.
  const flush = (): void => {
    for (let i = 0; i < 20 && frames.length > 0; i++) {
      for (const cb of frames.splice(0)) {
        cb(0);
      }
    }
  };

  /** Back to the entry the browser opened, and the frames after it. */
  const backToOpened = async (): Promise<void> => {
    history.back();
    await until(() => router.getState()?.name === "products");
    flush();
  };

  /**
   * Holds the step's navigation, to `?page=2`, on its guard until the
   * returned function releases it; a navigation there after the release
   * passes.
   */
  const holdStep = (): (() => void) => {
    let released = false;
    let pending = (): void => undefined;

    getLifecycleApi(router).addActivateGuard(
      "products",
      () => (toState: State) =>
        toState.search.page === 2 && !released
          ? new Promise<boolean>((resolve) => {
              pending = () => {
                resolve(true);
              };
            })
          : true,
    );

    return () => {
      released = true;
      pending();
    };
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
    await hydrated("/products?page=2");
    mount();
    y = 500;
    await router.navigate("home");
    await router.completeHydration?.();
    flush();
    await backToOpened();

    expect({ path: router.getState()?.path, y }).toStrictEqual({
      path: "/products?page=2",
      y: 500,
    });
  });

  // A campaign link puts its own key first; the router prints the route's
  // declared key first, and Back lands on the state the address matches.
  it("Back returns to the position the page was left at when the address orders its query unlike the router", async () => {
    await hydrated("/products?utm_source=mail&page=2");
    mount();
    y = 500;
    await router.navigate("home");
    await router.completeHydration?.();
    flush();
    await backToOpened();

    expect({ path: router.getState()?.path, y }).toStrictEqual({
      path: "/products?page=2&utm_source=mail",
      y: 500,
    });
  });

  it("a provider mounted while the start runs saves a pagehide under the entry the browser shows and under the router's state", async () => {
    const served = await payload();

    // The start commits the server's page a moment after the provider
    // mounts, and the step's move waits on its guard.
    getLifecycleApi(client("/products?page=2")).addActivateGuard(
      "products",
      () => (toState: State) =>
        new Promise<boolean>((resolve) => {
          setTimeout(
            () => {
              resolve(true);
            },
            toState.search.page === 2 ? 20 : 5,
          );
        }),
    );

    const hydrating = hydrateRouter(router, served);

    mount();
    await hydrating;
    y = 700;
    globalThis.dispatchEvent(new Event("pagehide"));

    const atPageHide = saved();

    await until(() => router.getState()?.path === "/products?page=2");

    expect(atPageHide).toStrictEqual({
      "/products?page=2": 700,
      "/products": 700,
    });
  });

  it("a navigation that leaves the page before the step saves the position under the address when no route matches it, and under the router's state", async () => {
    // The step would commit the not-found page there, whose path is the
    // address. The router's key takes it too, for an address rewritten in
    // place.
    await hydrated("/nowhere");
    mount();
    y = 500;
    await router.navigate("home");

    expect(saved()).toStrictEqual({ "/nowhere": 500, "/products": 500 });
  });

  it("Back returns to the position the page was left at when a click supersedes the step", async () => {
    await hydrated("/products?page=2");

    const releaseStep = holdStep();

    mount();

    const step = router.completeHydration?.();

    // The step's navigation waits on its guard.
    await new Promise((resolve) => setTimeout(resolve, 0));
    y = 500;
    await router.navigate("home");
    releaseStep();
    await step;
    flush();
    await backToOpened();

    expect({ path: router.getState()?.path, y }).toStrictEqual({
      path: "/products?page=2",
      y: 500,
    });
  });

  it("a pagehide while the address is held saves the position under the entry the browser shows and under the router's state", async () => {
    await hydrated("/products?page=2");
    mount();
    y = 700;
    globalThis.dispatchEvent(new Event("pagehide"));

    expect(saved()).toStrictEqual({
      "/products?page=2": 700,
      "/products": 700,
    });
  });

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
    mount();
    y = 700;
    globalThis.dispatchEvent(new Event("pagehide"));

    expect(saved()).toStrictEqual({
      "/products?page=x": 700,
      "/products": 700,
    });
  });

  it("a reload of the server's state while the address is held keeps the position", async () => {
    await hydrated("/products?page=2");
    mount();
    y = 500;
    await router.navigate("products", {}, {}, { reload: true });
    flush();

    // The reload keeps the entry, and the step moves the router after it.
    expect({ path: router.getState()?.path, y }).toStrictEqual({
      path: "/products?page=2",
      y: 500,
    });
  });

  it("after a step that fails, positions go under the address a later commit writes", async () => {
    await hydrated("/products?page=2");
    getLifecycleApi(router).addActivateGuard(
      "products",
      () => (toState: State) => toState.search.page === undefined,
    );
    mount();
    await router.completeHydration?.().catch(() => undefined);
    flush();
    y = 500;
    await router.navigate("products", {}, {}, { reload: true });
    flush();
    y = 400;
    await router.navigate("home");
    flush();
    history.back();
    await until(() => router.getState()?.name === "products");
    flush();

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

  it("Back returns to the position the page was left at after the address is rewritten in place to the server's path", async () => {
    await hydrated("/products?utm_source=mail");
    mount();
    // A script strips the campaign query it has read. The address then shows
    // the server's state, and the step ends without a commit.
    history.replaceState(history.state, "", "/products");
    await router.completeHydration?.();
    flush();
    y = 500;
    await router.navigate("home");
    flush();
    await backToOpened();

    expect({ path: router.getState()?.path, y }).toStrictEqual({
      path: "/products",
      y: 500,
    });
  });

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
      await hydrated("/products?utm_source=mail");
      mount();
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
    await hydrated("/products?page=2");

    let guarded = false;
    let release = (_allowed: boolean): void => undefined;

    getLifecycleApi(router).addActivateGuard("home", () => () => {
      guarded = true;

      return new Promise<boolean>((resolve) => {
        release = resolve;
      });
    });
    holdStep();
    mount();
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
    await hydrated("/products?page=2");
    getLifecycleApi(router).addActivateGuard(
      "products",
      () => (toState: State) => toState.search.page === undefined,
    );
    mount();
    await router.completeHydration?.().catch(() => undefined);
    router.replaceHistoryState("products");
    flush();
    y = 500;
    await router.navigate("home");
    flush();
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
    mount();
    await router.completeHydration?.();
    flush();

    expect({ path: router.getState()?.path, y }).toStrictEqual({
      path: "/products?page=2",
      y: 900,
    });
  });

  it("CONTROL: without a hydration, a pagehide saves the position under the router's state whatever the address shows, and throws nothing", async () => {
    await client("/products").start();
    history.replaceState(null, "", "/elsewhere");
    mount();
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
    await hydrated("/products?page=2");
    mount();
    await router.completeHydration?.();
    flush();
    y = 500;
    await router.navigate("home");
    flush();

    expect(saved()).toStrictEqual({ "/products?page=2": 500 });
  });
});
