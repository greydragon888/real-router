// @vitest-environment jsdom
import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter } from "@real-router/core";
import { hydrateRouter, serializeRouterState } from "@real-router/ssr-utils";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  defer,
  invalidate,
  ssrDataPluginFactory,
} from "@real-router/ssr-data-plugin";

import { recordingLogger, resetDeferPage } from "../../helpers";

import type { Route, Router } from "@real-router/core";
import type { ParamsSearch } from "@real-router/core/types";

/**
 * #3234 — `hydrateRouter` commits the server's state with the payload's data,
 * and `completeHydration()` moves the router to the state the address shows.
 * That state takes the payload's answer when the payload answers for it — the
 * same route, params and declared query — and its loader's otherwise, as a
 * start at the address would.
 */

const routes = (): Route[] => [
  { name: "home", path: "/" },
  { name: "products", path: "/products?page" },
  { name: "product", path: "/products/:id" },
  { name: "admin", path: "/admin?tab" },
  { name: "docs", path: "/docs?section" },
  // A query key declared beside a path slot of its name (#843).
  { name: "item", path: "/items/:id?id" },
];

const products = (target: ParamsSearch): unknown => ({
  page: target.search.page ?? 1,
});
const product = (target: ParamsSearch): unknown => ({ id: target.params.id });
const item = (target: ParamsSearch): unknown => ({
  id: target.params.id,
  ref: target.search.id,
});

/** The loaders of a router; the client counts its calls. */
const loadersOf = (
  loadProducts: (target: ParamsSearch) => unknown,
  loadProduct: (target: ParamsSearch) => unknown,
  loadItem: (target: ParamsSearch) => unknown = item,
) => ({
  home: () => () => ({ home: true }),
  products: () => loadProducts,
  product: () => loadProduct,
  admin: { ssr: false as const },
  docs: { ssr: true },
  item: () => loadItem,
});

const loadProducts = vi.fn(products);
const loadProduct = vi.fn(product);
const loadItem = vi.fn(item);

/** The payload a server, or an SSG build, that rendered `path` ships. */
async function payloadFor(path: string): Promise<string> {
  const server = createRouter(routes());

  server.usePlugin(ssrDataPluginFactory(loadersOf(products, product)));

  const state = await server.start(path);

  server.dispose();

  return serializeRouterState(state);
}

let router: Router | undefined;
let log: ReturnType<typeof recordingLogger>;

/** A client router with browser-plugin and the loaders, opened at `opened`. */
function clientAt(opened: string): Router {
  history.replaceState(null, "", opened);
  log = recordingLogger();
  router = createRouter(routes(), { logger: log.logger });
  router.usePlugin(
    browserPluginFactory(),
    ssrDataPluginFactory(loadersOf(loadProducts, loadProduct, loadItem)),
  );

  return router;
}

/** The data each `subscribe` listener reads, in commit order. */
function dataSeen(client: Router): unknown[] {
  const seen: unknown[] = [];

  client.subscribe(({ route }) => {
    seen.push(route.context.data);
  });

  return seen;
}

describe("completeHydration takes the payload's answer or the loader's (#3234)", () => {
  afterEach(() => {
    router?.dispose();
    router = undefined;
    loadProducts.mockReset();
    loadProducts.mockImplementation(products);
    loadProduct.mockClear();
    loadItem.mockClear();
    resetDeferPage();
    history.replaceState(null, "", "/");
  });

  it("loads the page a declared query key moves to", async () => {
    const client = clientAt("/products?page=2");
    const adopted = await hydrateRouter(client, await payloadFor("/products"));
    const seen = dataSeen(client);

    await client.completeHydration?.();

    expect({
      adopted: adopted.context.data,
      seen,
      loads: loadProducts.mock.calls.length,
      warnings: log.warnings(),
    }).toStrictEqual({
      adopted: { page: 1 },
      seen: [{ page: 2 }],
      loads: 1,
      warnings: [],
    });
  });

  it("leaves a stale flag set before the step to the next navigation, as a start does", async () => {
    const client = clientAt("/products?page=2");

    await hydrateRouter(client, await payloadFor("/products"));
    invalidate(client, "data");

    const seen = dataSeen(client);

    await client.completeHydration?.();

    const stepLoads = loadProducts.mock.calls.length;

    await client.navigate("products", {}, { page: 3 });

    expect({
      seen,
      stepLoads,
      loads: loadProducts.mock.calls.length,
    }).toStrictEqual({
      seen: [{ page: 2 }, { page: 3 }],
      stepLoads: 1,
      loads: 2,
    });
  });

  it("keeps the payload's answer for a query key the route does not declare", async () => {
    const client = clientAt("/products?utm_source=mail");

    await hydrateRouter(client, await payloadFor("/products"));

    const seen = dataSeen(client);

    await client.completeHydration?.();

    expect({ seen, loads: loadProducts.mock.calls.length }).toStrictEqual({
      seen: [{ page: 1 }],
      loads: 0,
    });
  });

  it("keeps the payload's answer where a declared query key has the same value", async () => {
    const client = clientAt("/products?page=2&utm_source=mail");

    await hydrateRouter(client, await payloadFor("/products?page=2"));

    const seen = dataSeen(client);

    await client.completeHydration?.();

    expect({ seen, loads: loadProducts.mock.calls.length }).toStrictEqual({
      seen: [{ page: 2 }],
      loads: 0,
    });
  });

  it("loads another page the address shows", async () => {
    const client = clientAt("/products/123");

    await hydrateRouter(client, await payloadFor("/"));

    const seen = dataSeen(client);

    await client.completeHydration?.();

    expect({ seen, loads: loadProduct.mock.calls.length }).toStrictEqual({
      seen: [{ id: "123" }],
      loads: 1,
    });
  });

  it("keeps the payload's answer when the payload carries a query key the route does not declare", async () => {
    const client = clientAt("/products?utm_source=other");

    await hydrateRouter(client, await payloadFor("/products?utm_source=mail"));

    const seen = dataSeen(client);

    await client.completeHydration?.();

    expect({ seen, loads: loadProducts.mock.calls.length }).toStrictEqual({
      seen: [{ page: 1 }],
      loads: 0,
    });
  });

  // A static host that answers every path with the page built for `/`.
  it("loads the page the address shows when the payload is another route's with the same params", async () => {
    const client = clientAt("/products");

    await hydrateRouter(client, await payloadFor("/"));

    const seen = dataSeen(client);

    await client.completeHydration?.();

    expect({ seen, loads: loadProducts.mock.calls.length }).toStrictEqual({
      seen: [{ page: 1 }],
      loads: 1,
    });
  });

  it("loads the page the address shows when the payload is its route's for other params", async () => {
    const client = clientAt("/products/123");

    await hydrateRouter(client, await payloadFor("/products/1"));

    const seen = dataSeen(client);

    await client.completeHydration?.();

    expect({ seen, loads: loadProduct.mock.calls.length }).toStrictEqual({
      seen: [{ id: "123" }],
      loads: 1,
    });
  });

  it("loads the page a query key declared beside a path slot of its name moves to", async () => {
    const client = clientAt("/items/5?id=8");

    await hydrateRouter(client, await payloadFor("/items/5?id=7"));

    const seen = dataSeen(client);

    await client.completeHydration?.();

    expect({ seen, loads: loadItem.mock.calls.length }).toStrictEqual({
      seen: [{ id: "5", ref: 8 }],
      loads: 1,
    });
  });

  it("loads the page the address shows when the payload carries no context", async () => {
    const client = clientAt("/products?utm_source=mail");
    const source = {
      path: "/products",
      name: "products",
      params: {},
      search: {},
    };

    await hydrateRouter(client, source);

    const seen = dataSeen(client);

    await client.completeHydration?.();

    expect({
      seen,
      path: client.getState()?.path,
      loads: loadProducts.mock.calls.length,
    }).toStrictEqual({
      seen: [{ page: 1 }],
      path: "/products?utm_source=mail",
      loads: 2,
    });
  });

  it("aborts the loader of a completion a newer navigation supersedes", async () => {
    const signals: AbortSignal[] = [];

    loadProducts.mockImplementationOnce(
      async (target: ParamsSearch, context?: { signal: AbortSignal }) => {
        if (context !== undefined) {
          signals.push(context.signal);
        }

        await new Promise((resolve) => setTimeout(resolve, 20));

        return products(target);
      },
    );

    const client = clientAt("/products?page=2");

    await hydrateRouter(client, await payloadFor("/products"));

    const completing = client.completeHydration?.();

    // The step's loader runs.
    await new Promise((resolve) => setTimeout(resolve, 0));
    await client.navigate("home");
    await completing;

    expect({
      aborted: signals.map((signal) => signal.aborted),
      name: client.getState()?.name,
    }).toStrictEqual({ aborted: [true], name: "home" });
  });

  it("fails the step with a loader's rejection, which the router logs once", async () => {
    loadProducts.mockRejectedValueOnce(new Error("offline"));

    const client = clientAt("/products?page=2");

    await hydrateRouter(client, await payloadFor("/products"));

    const settled = await client.completeHydration?.().then(
      () => "resolved",
      (error: unknown) => (error as Error).message,
    );

    expect({
      settled,
      path: client.getState()?.path,
      lines: log.callback.mock.calls.map(
        ([level, context, message]) => `${level} [${context}] ${message}`,
      ),
    }).toStrictEqual({
      settled: "offline",
      path: "/products",
      lines: ["error [router] Unexpected navigation error"],
    });
  });

  it("runs no loader for a navigation that supersedes the step", async () => {
    loadProducts.mockImplementationOnce(async (target: ParamsSearch) => {
      await new Promise((resolve) => setTimeout(resolve, 20));

      return products(target);
    });

    const client = clientAt("/products?page=2");

    await hydrateRouter(client, await payloadFor("/products"));

    const completing = client.completeHydration?.();

    // The step's loader runs.
    await new Promise((resolve) => setTimeout(resolve, 0));

    const state = await client.navigate("product", { id: "7" });

    await completing;

    expect({
      data: state.context.data,
      loads: loadProduct.mock.calls.length,
    }).toStrictEqual({ data: undefined, loads: 0 });
  });

  it("runs no loader for a navigation made while the start's loader runs", async () => {
    let release = (): void => undefined;

    loadProducts.mockImplementationOnce(async (target: ParamsSearch) => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });

      return products(target);
    });

    const client = clientAt("/products");
    // A payload with no answer for `data`: the start runs the loader.
    const source = {
      path: "/products",
      name: "products",
      params: {},
      search: {},
      context: {},
    };
    const hydrating = hydrateRouter(client, source).catch(() => undefined);

    await new Promise((resolve) => setTimeout(resolve, 0));

    const state = await client.navigate("product", { id: "7" });

    release();
    await hydrating;

    expect({
      data: state.context.data,
      loads: loadProduct.mock.calls.length,
    }).toStrictEqual({ data: undefined, loads: 0 });
  });

  it("rebuilds the deferred channel of the payload's answer", async () => {
    const server = createRouter(routes());

    server.usePlugin(
      ssrDataPluginFactory({
        ...loadersOf(products, product),
        products: () => () =>
          defer({
            critical: { page: 1 },
            deferred: { reviews: Promise.resolve([]) },
          }),
      }),
    );

    const served = await server.start("/products");

    server.dispose();

    const client = clientAt("/products?utm_source=mail");

    await hydrateRouter(
      client,
      serializeRouterState(served, { excludeContext: ["ssrDataDeferred"] }),
    );
    await client.completeHydration?.();

    const context = client.getState()?.context;

    expect({
      path: client.getState()?.path,
      keys: context?.ssrDataDeferredKeys,
      deferred: Object.keys(context?.ssrDataDeferred ?? {}),
      loads: loadProducts.mock.calls.length,
    }).toStrictEqual({
      path: "/products?utm_source=mail",
      keys: ["reviews"],
      deferred: ["reviews"],
      loads: 0,
    });
  });

  it("loads nothing for a route that renders on the client only", async () => {
    const client = clientAt("/admin?tab=users");

    await hydrateRouter(client, await payloadFor("/admin"));

    const seen = dataSeen(client);

    await client.completeHydration?.();

    expect(seen).toStrictEqual([undefined]);
  });

  it("loads nothing for a route whose entry has no loader", async () => {
    const client = clientAt("/docs?section=2");

    await hydrateRouter(client, await payloadFor("/docs"));

    const seen = dataSeen(client);

    await client.completeHydration?.();

    expect({
      seen,
      path: client.getState()?.path,
      warnings: log.warnings(),
    }).toStrictEqual({
      seen: [undefined],
      path: "/docs?section=2",
      warnings: [],
    });
  });

  it("uses the payload without a move when the address shows its state", async () => {
    const client = clientAt("/products?page=2");
    const state = await hydrateRouter(
      client,
      await payloadFor("/products?page=2"),
    );

    expect({
      data: state.context.data,
      completes: typeof client.completeHydration,
      loads: loadProducts.mock.calls.length,
      warnings: log.warnings(),
    }).toStrictEqual({
      data: { page: 2 },
      completes: "undefined",
      loads: 0,
      warnings: [],
    });
  });
});
