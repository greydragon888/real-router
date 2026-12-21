import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter } from "@real-router/core";
import { hydrateRouter, serializeRouterState } from "@real-router/ssr-utils";
import { render, screen } from "@testing-library/svelte";
import { flushSync } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import RouteCaptureWithProvider from "../helpers/RouteCaptureWithProvider.svelte";
import RouterProviderAnnounceTest from "../helpers/RouterProviderAnnounceTest.svelte";
import RouterProviderViewTransitionsTest from "../helpers/RouterProviderViewTransitionsTest.svelte";

import type { Router } from "@real-router/core";
import type { RouteContext } from "@real-router/svelte";

/**
 * #3234 — after its first render the provider takes the step that ends
 * hydration. The announcer and the view transitions treat the commit it makes
 * on the page the server rendered as the page load, and one that changes the
 * page as a navigation.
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

const announced = (): string | null | undefined =>
  document.querySelector("[data-real-router-announcer]")?.textContent;

function stubStartViewTransition(): ReturnType<typeof vi.fn> {
  const start = vi.fn((update: () => void | Promise<void>) => {
    void update();

    return { skipTransition: vi.fn() };
  });

  (
    document as Document & { startViewTransition?: unknown }
  ).startViewTransition = start as unknown as Document["startViewTransition"];

  return start;
}

/** Past the Safari-ready window and the announcer's double frame. */
const settle = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(200);
  flushSync();
};

describe("RouterProvider completes hydration (#3234)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      setTimeout(() => {
        cb(0);
      }, 0);

      return 0;
    });
  });

  afterEach(() => {
    router?.dispose();
    router = undefined;
    delete (document as unknown as { startViewTransition?: unknown })
      .startViewTransition;
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.querySelector("[data-real-router-announcer]")?.remove();
    history.replaceState(null, "", "/");
  });

  it("announces no commit that keeps the server's page", async () => {
    const client = await hydratedAt("/products?page=2", "/products");

    render(RouterProviderAnnounceTest, {
      props: { router: client, announceNavigation: true },
    });
    flushSync();
    await settle();

    expect({ path: client.getState()?.path, text: announced() }).toStrictEqual({
      path: "/products?page=2",
      text: "",
    });
  });

  it("announces a commit that changes the page", async () => {
    const client = await hydratedAt("/products/123", "/");

    render(RouterProviderAnnounceTest, {
      props: { router: client, announceNavigation: true },
    });
    flushSync();
    await settle();

    expect(announced()).toBe("Navigated to product");
  });

  it("runs no view transition for a commit that keeps the server's page", async () => {
    const start = stubStartViewTransition();
    const client = await hydratedAt("/products?page=2", "/products");

    render(RouterProviderViewTransitionsTest, {
      props: { router: client, viewTransitions: true },
    });
    flushSync();
    await settle();

    expect({
      path: client.getState()?.path,
      runs: start.mock.calls.length,
    }).toStrictEqual({ path: "/products?page=2", runs: 0 });
  });

  it("runs a view transition for a commit that changes the page", async () => {
    const start = stubStartViewTransition();
    const client = await hydratedAt("/products/123", "/");

    render(RouterProviderViewTransitionsTest, {
      props: { router: client, viewTransitions: true },
    });
    flushSync();
    await settle();

    expect(start).toHaveBeenCalledTimes(1);
  });

  // The first render is the one that hydrates the server's markup.
  it("renders the server's page first, then the address's", async () => {
    const client = await hydratedAt("/products/123", "/");
    const first: (string | undefined)[] = [];

    render(RouteCaptureWithProvider, {
      props: {
        router: client,
        onCapture: (context: RouteContext) => {
          first.push(context.route.current?.name);
        },
      },
    });
    flushSync();
    await settle();

    expect({
      first,
      now: screen.getByTestId("route-name").textContent,
    }).toStrictEqual({ first: ["home"], now: "product" });
  });
});
