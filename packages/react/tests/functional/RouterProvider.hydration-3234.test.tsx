import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter } from "@real-router/core";
import { hydrateRouter, serializeRouterState } from "@real-router/ssr-utils";
import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RouterProvider, useRoute } from "@real-router/react";

import type { Options, Router } from "@real-router/core";

/**
 * #3234 — after its first render the provider takes the step that ends
 * hydration. The announcer and the view transitions treat the commit it makes
 * on the page the server rendered as the page load, and one that changes the
 * page as a navigation.
 */

const routes = [
  { name: "home", path: "/" },
  { name: "products", path: "/products?page" },
  { name: "product", path: "/products/:id?tab" },
];

async function payloadFor(path: string): Promise<string> {
  const server = createRouter(routes);
  const state = await server.start(path);

  server.dispose();

  return serializeRouterState(state);
}

let router: Router | undefined;

async function hydratedAt(
  opened: string,
  served: string,
  options?: Partial<Options>,
): Promise<Router> {
  history.replaceState(null, "", opened);
  router = createRouter(routes, options);
  router.usePlugin(browserPluginFactory());
  await hydrateRouter(router, await payloadFor(served));

  return router;
}

function announcer(): Element | null {
  return document.querySelector("[data-real-router-announcer]");
}

const announced = (): string | null | undefined => announcer()?.textContent;

/** The route names the page rendered, in order. */
const rendered: string[] = [];

function Page(): null {
  rendered.push(useRoute().route.name);

  return null;
}

/** Past the Safari-ready window and the announcer's double frame. */
const settle = async (): Promise<void> => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(200);
  });
};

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
    rendered.length = 0;
    announcer()?.remove();
    history.replaceState(null, "", "/");
  });

  it("moves the router to the address after the first render", async () => {
    const client = await hydratedAt("/products?page=2", "/products");
    const before = client.getState()?.path;

    render(
      <RouterProvider router={client}>
        <div />
      </RouterProvider>,
    );
    await settle();

    expect({ before, after: client.getState()?.path }).toStrictEqual({
      before: "/products",
      after: "/products?page=2",
    });
  });

  // StrictMode runs the effects twice, in development only: the step's
  // commit reaches the announcer of the second run.
  it.each([true, false])(
    "announces no commit that keeps the server's page, reactStrictMode %s",
    async (reactStrictMode) => {
      const client = await hydratedAt("/products?page=2", "/products");

      render(
        <RouterProvider router={client} announceNavigation>
          <div />
        </RouterProvider>,
        { reactStrictMode },
      );
      await settle();

      expect({
        path: client.getState()?.path,
        text: announced(),
      }).toStrictEqual({ path: "/products?page=2", text: "" });
    },
  );

  // The announcer takes another path for another page (#3349).
  it("announces no commit that keeps the server's page at an address that spells its path another way", async () => {
    const client = await hydratedAt("/products/a%2Cb?tab=2", "/products/a,b", {
      rewritePathOnMatch: false,
    });
    const before = client.getState()?.path;

    render(
      <RouterProvider router={client} announceNavigation>
        <div />
      </RouterProvider>,
    );
    await settle();

    expect({
      before,
      after: client.getState()?.path,
      text: announced(),
    }).toStrictEqual({
      before: "/products/a,b",
      after: "/products/a%2Cb?tab=2",
      text: "",
    });
  });

  it.each([true, false])(
    "announces a commit that changes the page, reactStrictMode %s",
    async (reactStrictMode) => {
      const client = await hydratedAt("/products/123", "/");

      render(
        <RouterProvider router={client} announceNavigation>
          <div />
        </RouterProvider>,
        { reactStrictMode },
      );
      await settle();

      expect(announced()).toBe("Navigated to product");
    },
  );

  it("runs no view transition for a commit that keeps the server's page", async () => {
    const start = stubStartViewTransition();
    const client = await hydratedAt("/products?page=2", "/products");

    render(
      <RouterProvider router={client} viewTransitions>
        <div />
      </RouterProvider>,
    );
    await settle();

    expect({
      path: client.getState()?.path,
      runs: start.mock.calls.length,
    }).toStrictEqual({ path: "/products?page=2", runs: 0 });
  });

  it("runs a view transition for a commit that changes the page", async () => {
    const start = stubStartViewTransition();
    const client = await hydratedAt("/products/123", "/");

    render(
      <RouterProvider router={client} viewTransitions>
        <div />
      </RouterProvider>,
    );
    await settle();

    expect(start).toHaveBeenCalledTimes(1);
  });

  // The first render is the one that hydrates the server's markup.
  it("renders the server's page first, then the address's", async () => {
    const client = await hydratedAt("/products/123", "/");

    render(
      <RouterProvider router={client}>
        <Page />
      </RouterProvider>,
    );
    await settle();

    expect({ first: rendered[0], last: rendered.at(-1) }).toStrictEqual({
      first: "home",
      last: "product",
    });
  });
});
