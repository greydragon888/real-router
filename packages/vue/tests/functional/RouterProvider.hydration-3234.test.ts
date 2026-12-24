import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter } from "@real-router/core";
import { hydrateRouter, serializeRouterState } from "@real-router/ssr-utils";
import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, reactive } from "vue";

import { RouterProvider, useRoute } from "@real-router/vue";

import type { Router } from "@real-router/core";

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

/** The route names the page rendered, in order. */
const rendered: string[] = [];

const Page = defineComponent({
  setup() {
    const { route } = useRoute();

    return () => {
      rendered.push(route.value.name);

      return h("p", route.value.name);
    };
  },
});

/** Past the Safari-ready window and the announcer's double frame. */
const settle = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(200);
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
    rendered.length = 0;
    document.querySelector("[data-real-router-announcer]")?.remove();
    history.replaceState(null, "", "/");
  });

  it("announces no commit that keeps the server's page", async () => {
    const client = await hydratedAt("/products?page=2", "/products");

    mount(
      defineComponent({
        setup: () => () =>
          h(
            RouterProvider,
            { router: client, announceNavigation: true },
            { default: () => h("div") },
          ),
      }),
    );
    await settle();

    expect({ path: client.getState()?.path, text: announced() }).toStrictEqual({
      path: "/products?page=2",
      text: "",
    });
  });

  it("keeps the scroll of the page left under the hold, for a router stored in reactive() too", async () => {
    const kept = new Map<string, string>();

    vi.stubGlobal("sessionStorage", {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => kept.set(key, value),
    });
    vi.stubGlobal("scrollY", 240);

    const client = await hydratedAt("/products?page=2", "/products");
    // Core cannot read the Proxy, and the listener must not throw on it.
    const store = reactive({ router: client }) as { router: Router };

    mount(
      defineComponent({
        setup: () => () =>
          h(
            RouterProvider,
            { router: store.router, scrollRestoration: { mode: "restore" } },
            { default: () => h("div") },
          ),
      }),
    );
    // Before the step's body, which runs a microtask after the first render.
    await client.navigate("home");

    expect(JSON.parse(kept.get("real-router:scroll") ?? "null")).toStrictEqual({
      "/products": 240,
      "/products?page=2": 240,
    });
  });

  it("announces a commit that changes the page", async () => {
    const client = await hydratedAt("/products/123", "/");

    mount(
      defineComponent({
        setup: () => () =>
          h(
            RouterProvider,
            { router: client, announceNavigation: true },
            { default: () => h("div") },
          ),
      }),
    );
    await settle();

    expect(announced()).toBe("Navigated to product");
  });

  it("runs no view transition for a commit that keeps the server's page", async () => {
    const start = stubStartViewTransition();
    const client = await hydratedAt("/products?page=2", "/products");

    mount(
      defineComponent({
        setup: () => () =>
          h(
            RouterProvider,
            { router: client, viewTransitions: true },
            { default: () => h("div") },
          ),
      }),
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

    mount(
      defineComponent({
        setup: () => () =>
          h(
            RouterProvider,
            { router: client, viewTransitions: true },
            { default: () => h("div") },
          ),
      }),
    );
    await settle();

    expect(start).toHaveBeenCalledTimes(1);
  });

  // The first render is the one that hydrates the server's markup.
  it("renders the server's page first, then the address's", async () => {
    const client = await hydratedAt("/products/123", "/");

    mount(
      defineComponent({
        setup: () => () =>
          h(RouterProvider, { router: client }, { default: () => h(Page) }),
      }),
    );
    await settle();

    expect({ first: rendered[0], last: rendered.at(-1) }).toStrictEqual({
      first: "home",
      last: "product",
    });
  });
});
