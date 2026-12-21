import {
  ApplicationInitStatus,
  TransferState,
  inject,
  makeStateKey,
  provideAppInitializer,
} from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter } from "@real-router/core";
import { serializeRouterState } from "@real-router/ssr-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ROUTER } from "@real-router/angular";
import { provideClientRouter } from "@real-router/angular/ssr";

import type { Router } from "@real-router/core";

/**
 * #3234 — `provideClientRouter` installs scroll restoration before its app
 * initializer hydrates the router, so the utility learns that hydration holds
 * the address at the start's commit. Until the step, a position saved on
 * leaving the server's page, or on `pagehide`, goes under the key of the state
 * the browser's address shows as well as under the router's. The step is taken
 * after the first render, and these cells render nothing.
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

describe("provideClientRouter scrollRestoration while hydration holds the address (#3234)", () => {
  let y: number;
  let frames: FrameRequestCallback[];
  let router: Router | undefined;

  // Runs the queued frames, and the frames they queue in turn.
  const flush = (): void => {
    for (let i = 0; i < 20 && frames.length > 0; i++) {
      for (const cb of frames.splice(0)) {
        cb(0);
      }
    }
  };

  /** The router the browser opened at `opened`, hydrated from the payload. */
  async function hydratedAt(opened: string): Promise<Router> {
    const json = await payload();

    history.replaceState(null, "", opened);

    TestBed.configureTestingModule({
      providers: [
        provideAppInitializer(() => {
          inject(TransferState).set(
            makeStateKey<string>("@real-router/angular:ssrState"),
            json,
          );
        }),
        provideClientRouter({
          baseRouter: createRouter(routes),
          plugins: [browserPluginFactory()],
          scrollRestoration: { mode: "restore" },
        }),
      ],
    });
    await TestBed.inject(ApplicationInitStatus).donePromise;
    router = TestBed.inject(ROUTER);

    return router;
  }

  /** Back to the entry the browser opened, and the frames after it. */
  const backToOpened = async (client: Router): Promise<void> => {
    history.back();
    await until(() => client.getState()?.name === "products");
    flush();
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
    TestBed.resetTestingModule();
    router = undefined;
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
    const client = await hydratedAt("/products?page=2");

    flush();
    y = 500;
    await client.navigate("home");
    flush();
    await backToOpened(client);

    expect({ path: client.getState()?.path, y }).toStrictEqual({
      path: "/products?page=2",
      y: 500,
    });
  });

  it("a pagehide while the address is held saves the position under the entry the browser shows and under the router's state", async () => {
    await hydratedAt("/products?page=2");
    y = 700;
    globalThis.dispatchEvent(new Event("pagehide"));

    expect(saved()).toStrictEqual({
      "/products?page=2": 700,
      "/products": 700,
    });
  });

  it("Back returns to the position the page was left at after the address is rewritten in place to the server's path", async () => {
    const client = await hydratedAt("/products?utm_source=mail");

    // A script strips the campaign query it has read. The address then shows
    // the server's state, and the step ends without a commit.
    history.replaceState(history.state, "", "/products");
    await client.completeHydration?.();
    flush();
    y = 500;
    await client.navigate("home");
    flush();
    await backToOpened(client);

    expect({ path: client.getState()?.path, y }).toStrictEqual({
      path: "/products",
      y: 500,
    });
  });

  it("CONTROL: without a hold, a pagehide saves the position under the router's state alone", async () => {
    await hydratedAt("/products");
    y = 700;
    globalThis.dispatchEvent(new Event("pagehide"));

    expect(saved()).toStrictEqual({ "/products": 700 });
  });
});
