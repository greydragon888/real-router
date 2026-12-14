import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter } from "@real-router/core";
import { hydrateRouter, serializeRouterState } from "@real-router/ssr-utils";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  completeHydration,
  createScrollRestoration,
  skipPageLoadCommits,
} from "../../../src/dom-utils";

import type { Router } from "@real-router/core";

/**
 * #3234 — the router as the helpers that speak for navigations see it, and
 * the step an adapter takes after the first render.
 */

const routes = [
  { name: "home", path: "/" },
  { name: "products", path: "/products?page" },
  { name: "product", path: "/products/:id" },
];

/** The payload a server that rendered `path` ships. */
async function payloadFor(path: string): Promise<string> {
  const server = createRouter(routes);
  const state = await server.start(path);

  server.dispose();

  return serializeRouterState(state);
}

let router: Router | undefined;

/** A router opened at `opened`, hydrated from the page `served`. */
async function hydratedAt(opened: string, served: string): Promise<Router> {
  history.replaceState(null, "", opened);
  router = createRouter(routes);
  router.usePlugin(browserPluginFactory());
  await hydrateRouter(router, await payloadFor(served));

  return router;
}

describe("page-load helpers (#3234)", () => {
  afterEach(() => {
    router?.dispose();
    router = undefined;
    history.replaceState(null, "", "/");
  });

  it("the view's listeners skip the commit that keeps the server's page", async () => {
    const client = await hydratedAt("/products?page=2", "/products");
    const view = skipPageLoadCommits(client);
    const heard: string[] = [];

    view.subscribeLeave(({ nextRoute }) => {
      heard.push(`leave ${nextRoute.path}`);
    });
    view.subscribe(({ route }) => {
      heard.push(route.path);
    });

    await client.completeHydration?.();

    const moved = client.getState()?.path;

    await client.navigate("home");

    expect({ moved, heard }).toStrictEqual({
      moved: "/products?page=2",
      heard: ["leave /", "/"],
    });
  });

  it("the view's listeners hear a completion that changes the page", async () => {
    const client = await hydratedAt("/products/123", "/");
    const view = skipPageLoadCommits(client);
    const heard: string[] = [];

    view.subscribeLeave(({ nextRoute }) => {
      heard.push(`leave ${nextRoute.path}`);
    });
    view.subscribe(({ route }) => {
      heard.push(route.path);
    });

    await client.completeHydration?.();

    expect(heard).toStrictEqual(["leave /products/123", "/products/123"]);
  });

  it("the view's listeners unsubscribe as the router's do", async () => {
    const client = await hydratedAt("/", "/");
    const view = skipPageLoadCommits(client);
    const heard = vi.fn();
    const kept = vi.fn();
    const off = view.subscribe(heard);
    const offLeave = view.subscribeLeave(heard);

    view.subscribe(kept);
    off();
    offLeave();
    await client.navigate("products");

    expect({
      heard: heard.mock.calls.length,
      kept: kept.mock.calls.length,
    }).toStrictEqual({ heard: 0, kept: 1 });
  });

  it("every other member of the view is the router's", async () => {
    const client = await hydratedAt("/products", "/products");

    expect(skipPageLoadCommits(client).getState()).toBe(client.getState());
  });

  it("completeHydration takes the step hydration left", async () => {
    const client = await hydratedAt("/products?page=2", "/products");

    completeHydration(client);

    await vi.waitFor(() => {
      expect(client.getState()?.path).toBe("/products?page=2");
    });
  });

  // A static host serves the page built for `/products` at `/products?page=2`:
  // the page the server rendered there is no entry of its own, so the step
  // leaves no position to save for it.
  it.each([
    ["keeps the page", "/products?page=2", "/products"],
    ["changes the page", "/products/7", "/"],
  ])(
    "scroll restoration keeps the position saved for the server's path when the step %s",
    async (_label, opened, served) => {
      const storage = new Map<string, string>([
        ["real-router:scroll", JSON.stringify({ [served]: 3000 })],
      ]);

      // The real `sessionStorage` is not spyable under vitest + jsdom
      // (IMPLEMENTATION_NOTES.md § "Adapter scroll tests mock `sessionStorage`").
      vi.stubGlobal("sessionStorage", {
        get length() {
          return storage.size;
        },
        clear: () => {
          storage.clear();
        },
        getItem: (key: string) => storage.get(key) ?? null,
        key: () => null,
        removeItem: (key: string) => {
          storage.delete(key);
        },
        setItem: (key: string, value: string) => {
          storage.set(key, value);
        },
      });
      vi.stubGlobal("scrollTo", vi.fn());
      vi.stubGlobal("requestAnimationFrame", () => 0);

      const client = await hydratedAt(opened, served);
      const restoration = createScrollRestoration(client);

      await client.completeHydration?.();

      const saved = (
        JSON.parse(storage.get("real-router:scroll") ?? "{}") as Record<
          string,
          number
        >
      )[served];

      restoration.destroy();
      vi.unstubAllGlobals();

      expect({ path: client.getState()?.path, saved }).toStrictEqual({
        path: opened,
        saved: 3000,
      });
    },
  );

  it("completeHydration changes nothing when hydration left no step", async () => {
    const client = await hydratedAt("/products", "/products");
    const before = client.getState();

    completeHydration(client);
    await Promise.resolve();

    expect(client.getState()).toBe(before);
  });
});
