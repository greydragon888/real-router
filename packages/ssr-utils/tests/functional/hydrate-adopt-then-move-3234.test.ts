// @vitest-environment jsdom
import { browserPluginFactory } from "@real-router/browser-plugin";
import {
  createRouter,
  errorCodes,
  events,
  RouterError,
  UNKNOWN_ROUTE,
} from "@real-router/core";
import { getPluginApi, getRoutesApi } from "@real-router/core/api";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  getHydrationState,
  hydrateRouter,
  serializeRouterState,
} from "@real-router/ssr-utils";

import type { Options, Route, Router, State } from "@real-router/core";
import type {
  ParamsSearch,
  SerializedRouterState,
} from "@real-router/core/types";

/**
 * #3234 — hydration commits the server's state and leaves the address bar
 * alone; after the UI's first render `router.completeHydration()` moves the
 * router to the state the address shows.
 */

/** Keeps `ref` in state and off the route's URL. */
const hideRef = ({ params, search }: ParamsSearch): ParamsSearch => ({
  params,
  search: Object.fromEntries(
    Object.entries(search).filter(([key]) => key !== "ref"),
  ),
});

const routes = (): Route[] => [
  { name: "home", path: "/" },
  { name: "products", path: "/products?page" },
  { name: "product", path: "/products/:id" },
  { name: "list", path: "/list?page&ref", encodeParams: hideRef },
];

/** The payload a server, or an SSG build, that rendered `path` ships. */
async function payloadFor(path: string): Promise<string> {
  const server = createRouter(routes());
  const state = await server.start(path);

  server.dispose();

  return serializeRouterState(state);
}

/** What the address bar shows. */
const address = (): string =>
  location.pathname + location.search + location.hash;

/** The levels of what this package reports to the router's logger. */
const reports: string[] = [];

const options: Partial<Options> = {
  logger: {
    level: "error-only",
    callbackIgnoresLevel: true,
    callback: (level: string, context: string) => {
      if (context === "ssr-utils") {
        reports.push(level);
      }
    },
  },
};

let router: Router | undefined;

/** A client router with browser-plugin, opened at `opened`. */
function clientAt(
  opened: string,
  extra: Route[] = routes(),
  own: Partial<Options> = {},
): Router {
  history.replaceState(null, "", opened);
  router = createRouter(extra, { ...options, ...own });
  router.usePlugin(browserPluginFactory());

  return router;
}

/** Each commit a `subscribe` listener sees, as `path` plus the mark it reads. */
function commitsOf(client: Router): string[] {
  const seen: string[] = [];

  client.subscribe(({ route }) => {
    const mark = (route.context as { hydration?: unknown }).hydration;

    seen.push(`${route.path} ${JSON.stringify(mark ?? null)}`);
  });

  return seen;
}

/** Each failure `onTransitionError` gets, by its code or its message. */
function failuresOf(client: Router): string[] {
  const seen: string[] = [];

  client.usePlugin(() => ({
    onTransitionError: (_toState, _fromState, error) => {
      seen.push(error instanceof RouterError ? error.code : error.message);
    },
  }));

  return seen;
}

/** The events whose listeners the step registers. */
const STEP_EVENTS = [
  events.TRANSITION_START,
  events.TRANSITION_SUCCESS,
  events.TRANSITION_ERROR,
  events.TRANSITION_CANCEL,
  events.ROUTER_STOP,
] as const;

/** The listener limit of a client whose room `roomOf` measures. */
const LISTENER_LIMIT = 50;

/**
 * How many more listeners each of `STEP_EVENTS` takes before the router
 * refuses one. Throws when the router refuses none: it has no such limit.
 */
function roomOf(client: Router): number[] {
  const api = getPluginApi(client);

  return STEP_EVENTS.map((event) => {
    const removers: (() => void)[] = [];

    try {
      while (removers.length <= LISTENER_LIMIT) {
        removers.push(api.addEventListener(event, () => undefined));
      }
    } catch {
      return removers.length;
    } finally {
      for (const remove of removers) {
        remove();
      }
    }

    throw new Error(`"${event}" takes listeners past the limit`);
  });
}

/** What an adapter calls after the first render. */
const completeHydration = async (client: Router): Promise<void> => {
  await client.completeHydration?.();
};

/** What a caller that awaits the step gets: the code or message of a rejection. */
const outcomeOf = async (client: Router): Promise<string> =>
  (client.completeHydration?.() ?? Promise.resolve()).then(
    () => "resolved",
    (error: unknown) =>
      (error as { code?: string }).code ?? (error as Error).message,
  );

/** A traversal, its transition and the plugin's own return each take a task. */
const settle = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  }
};

/** What the entry the browser stands on records, its position aside. */
const recordOf = (): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries((history.state ?? {}) as Record<string, unknown>).filter(
      ([key]) => key !== "position",
    ),
  );

/** The path the entry the browser stands on records. */
const entryPath = (): unknown =>
  (history.state as { path?: unknown } | null)?.path;

/** Whether the `hydration` context namespace is free to claim. */
function claimable(client: Router): boolean {
  try {
    getPluginApi(client).claimContextNamespace("hydration").release();

    return true;
  } catch {
    return false;
  }
}

describe("hydration adopts the server's state, then moves to the address (#3234)", () => {
  afterEach(() => {
    router?.dispose();
    router = undefined;
    reports.length = 0;
    history.replaceState(null, "", "/");
  });

  describe("the adoption", () => {
    it("leaves the address bar as the browser opened it", async () => {
      const client = clientAt("/products?page=2&utm_source=mail#top");

      await hydrateRouter(client, await payloadFor("/products"));

      expect(address()).toBe("/products?page=2&utm_source=mail#top");
    });

    it("commits the server's state, a key encodeParams hides included", async () => {
      const client = clientAt("/list?page=2&ref=mail");

      const state = await hydrateRouter(
        client,
        await payloadFor("/list?page=2&ref=mail"),
      );

      expect(state.search).toStrictEqual({ page: 2, ref: "mail" });
    });

    it("commits the server's state without a URL plugin too", async () => {
      router = createRouter(routes(), options);

      const state = await hydrateRouter(
        router,
        await payloadFor("/list?page=2&ref=mail"),
      );

      expect(state.search).toStrictEqual({ page: 2, ref: "mail" });
    });

    it("commits the server's params, a key the path does not print included", async () => {
      const server = createRouter(routes());

      await server.start("/");

      const served = await server.navigate("product", {
        id: "1",
        from: "list",
      });

      server.dispose();

      const state = await hydrateRouter(
        clientAt("/products/1"),
        serializeRouterState(served),
      );

      expect(state.params).toStrictEqual({ id: "1", from: "list" });
    });

    describe("a payload whose state cannot be printed (#3017)", () => {
      type Line = [level: string, message: string, thrown: unknown];

      /** A date in the path, and a param the path does not print. */
      const DAY: Route = {
        name: "day",
        path: "/day/:day",
        decodeParams: ({ params, search }) => ({
          params: { ...params, day: new Date(params.day) },
          search,
        }),
        encodeParams: ({ params, search }) => ({
          params: {
            day: (params.day as unknown as Date).toISOString().slice(0, 10),
          },
          search,
        }),
      };

      /** Hydrates a client that reports to `lines`, with no URL plugin. */
      async function hydrateWith(
        payload: string | { path: string },
        route: Route = DAY,
      ): Promise<{ state: State | undefined; lines: Line[] }> {
        const lines: Line[] = [];

        router = createRouter([...routes(), route], {
          allowNotFound: true,
          logger: {
            level: "none",
            callbackIgnoresLevel: true,
            callback: (level, context, message, ...args) => {
              if (context === "ssr-utils") {
                lines.push([level, message, args[0]]);
              }
            },
          },
        });

        const state = await hydrateRouter(router, payload).catch(
          () => undefined,
        );

        return { state, lines };
      }

      const payloadOf = (name: string, params: object, path: string): string =>
        JSON.stringify({ name, params, search: {}, path, context: {} });

      // `JSON.parse` hands the encoder a string where the server had a `Date`.
      it("a throw of encodeParams: nothing is adopted, and one line has the error", async () => {
        const { state, lines } = await hydrateWith(
          payloadOf(
            "day",
            { day: "2026-05-08T00:00:00.000Z", from: "list" },
            "/day/2026-05-08",
          ),
        );

        expect(state?.params).toStrictEqual({ day: new Date("2026-05-08") });
        expect(lines).toStrictEqual([
          [
            "warn",
            `The server's state of route "day" cannot be printed, so its params and search are read from the URL alone.`,
            expect.any(TypeError),
          ],
        ]);
        expect(String(lines[0][2])).toContain("toISOString is not a function");
      });

      it("a route the client does not hold: one line has core's refusal", async () => {
        const { state, lines } = await hydrateWith(
          payloadOf("gone", {}, "/products"),
        );

        expect(state?.name).toBe("products");
        expect(lines).toStrictEqual([
          [
            "warn",
            `The server's state of route "gone" cannot be printed, so its params and search are read from the URL alone.`,
            new Error("[router.buildPath] 'gone' is not defined"),
          ],
        ]);
      });

      it("CONTROL — a bare path names no state, and nothing is said", async () => {
        const { state, lines } = await hydrateWith({ path: "/products/1" });

        expect(state?.params).toStrictEqual({ id: "1" });
        expect(lines).toStrictEqual([]);
      });

      // The start refuses such a state, and the call rejects with what the print
      // threw: a line here would name one error twice.
      it("the state the path matches cannot be printed: this package says nothing", async () => {
        const { state, lines } = await hydrateWith(
          payloadOf("odd", { id: "server" }, "/odd/client"),
          {
            name: "odd",
            path: "/odd/:id",
            encodeParams: (channels) => {
              if (channels.params.id === "client") {
                throw new Error("the matched state does not print");
              }

              return channels;
            },
          },
        );

        expect(state).toBeUndefined();
        expect(lines).toStrictEqual([]);
      });
    });

    it("adopts nothing once hydration has settled", async () => {
      const client = clientAt("/list?page=2&ref=mail");

      const hydrated = await hydrateRouter(
        client,
        await payloadFor("/list?page=2&ref=mail"),
      );

      await client.navigate("home");

      const state = await client.navigate("list", {}, { page: 2 });

      expect({
        hydrated: hydrated.search,
        state: state.search,
      }).toStrictEqual({
        hydrated: { page: 2, ref: "mail" },
        state: { page: 2 },
      });
    });

    it("adopts nothing once hydration has rejected", async () => {
      let refuse = true;
      const client = clientAt(
        "/list?page=2",
        routes().map((route) =>
          route.name === "list"
            ? { ...route, canActivate: () => () => !refuse }
            : route,
        ),
      );

      const rejected = await hydrateRouter(
        client,
        await payloadFor("/list?page=2&ref=mail"),
      ).then(
        () => false,
        () => true,
      );

      refuse = false;

      const state = await client.start("/list?page=2");

      expect({ rejected, search: state.search }).toStrictEqual({
        rejected: true,
        search: { page: 2 },
      });
    });

    // A decoder that writes a key it reads only when the URL carries it, and
    // `undefined` otherwise — the form `ref ? f(ref) : undefined`.
    it("adopts a key its path hides when the route's decoder answers undefined for it", async () => {
      const decoding = (): Route[] =>
        routes().map((route) =>
          route.name === "list"
            ? {
                ...route,
                decodeParams: ({ params, search }: ParamsSearch) => ({
                  params,
                  search: {
                    ...search,
                    ref:
                      typeof search.ref === "string"
                        ? search.ref.toLowerCase()
                        : undefined,
                  },
                }),
              }
            : route,
        );
      const server = createRouter(decoding());
      const served = await server.start("/list?page=2&ref=MAIL");

      server.dispose();

      const state = await hydrateRouter(
        clientAt("/list?page=2", decoding()),
        serializeRouterState(served),
      );

      expect(state.search).toStrictEqual({ page: 2, ref: "mail" });
    });

    it("hydrates from a payload that inherits its fields", async () => {
      router = createRouter(routes(), options);

      const own = JSON.parse(
        await payloadFor("/products"),
      ) as SerializedRouterState;
      const inherited = Object.create(own) as SerializedRouterState;

      const state = await hydrateRouter(router, inherited);

      expect({ name: state.name, path: state.path }).toStrictEqual({
        name: "products",
        path: "/products",
      });
    });

    // A static route beside a parameter route: `/products/new` matches the
    // static one, and a state of the other prints the same path.
    it("adopts nothing from a payload of another route that prints the same path", async () => {
      const withCreate = (): Route[] => [
        ...routes(),
        { name: "create", path: "/products/new" },
      ];
      const server = createRouter(withCreate());

      await server.start("/");

      const named = await server.navigate("product", { id: "new" });

      server.dispose();

      const state = await hydrateRouter(
        clientAt("/products/new", withCreate()),
        serializeRouterState(named),
      );

      expect({ name: state.name, params: state.params }).toStrictEqual({
        name: "create",
        params: {},
      });
    });

    it("keeps the address through a revalidation before the move", async () => {
      const client = clientAt("/products?page=2");

      await hydrateRouter(client, await payloadFor("/products"));

      const seen = commitsOf(client);

      getRoutesApi(client).replace(routes());
      await settle();

      expect({ seen, address: address() }).toStrictEqual({
        seen: ["/products null"],
        address: "/products?page=2",
      });
    });

    it("starts at an address that spells the server's state its own way", async () => {
      const client = clientAt("/products/");

      const state = await hydrateRouter(client, await payloadFor("/products"));

      expect({
        path: state.path,
        address: address(),
        completion: typeof client.completeHydration,
      }).toStrictEqual({
        path: "/products/",
        address: "/products/",
        completion: "undefined",
      });
    });
  });

  describe("completeHydration", () => {
    it("moves to the state the address shows", async () => {
      const client = clientAt("/products?page=2&utm_source=mail#top");

      await hydrateRouter(client, await payloadFor("/products"));

      const entries = history.length;

      await completeHydration(client);

      expect({
        search: client.getState()?.search,
        address: address(),
        entry: entryPath(),
        added: history.length - entries,
        deposited: getHydrationState(client),
      }).toStrictEqual({
        search: { page: 2, utm_source: "mail" },
        address: "/products?page=2&utm_source=mail#top",
        entry: "/products?page=2&utm_source=mail",
        added: 0,
        deposited: null,
      });
    });

    it("commits nothing when the address shows the adopted state", async () => {
      const client = clientAt("/list?page=2&ref=mail");

      const hydrated = await hydrateRouter(
        client,
        await payloadFor("/list?page=2&ref=mail"),
      );

      const seen = commitsOf(client);

      await completeHydration(client);

      expect({ hydrated: hydrated.search, seen, reports }).toStrictEqual({
        hydrated: { page: 2, ref: "mail" },
        seen: [],
        reports: [],
      });
    });

    // A cache that keys pages without their tracking parameters serves the
    // page rendered for one value of `ref` at an address with another.
    it("moves to the value the address gives a key its print hides", async () => {
      const control = createRouter(routes(), options);

      control.usePlugin(browserPluginFactory());
      history.replaceState(null, "", "/list?page=2&ref=other");
      await control.start();

      const written = address();

      control.dispose();

      const client = clientAt("/list?page=2&ref=other");
      const adopted = await hydrateRouter(
        client,
        await payloadFor("/list?page=2&ref=mail"),
      );

      await completeHydration(client);

      expect({
        adopted: adopted.search,
        moved: client.getState()?.search,
        address: address(),
        reports,
      }).toStrictEqual({
        adopted: { page: 2, ref: "mail" },
        moved: { page: 2, ref: "other" },
        address: written,
        reports: [],
      });
    });

    it("releases the hydration namespace when it settles", async () => {
      const client = clientAt("/products?page=2");

      await hydrateRouter(client, await payloadFor("/products"));

      const marked = commitsOf(client);

      await completeHydration(client);

      expect({ marked, claimable: claimable(client) }).toStrictEqual({
        marked: ['/products?page=2 {"completes":true,"keepsPage":true}'],
        claimable: true,
      });
    });

    it("writes the entry start() writes when nothing moves", async () => {
      const control = createRouter(routes(), options);

      control.usePlugin(browserPluginFactory());
      history.replaceState(null, "", "/list?page=2&ref=mail");
      await control.start();

      const written = { address: address(), record: recordOf() };

      control.dispose();

      const client = clientAt("/list?page=2&ref=mail");

      await hydrateRouter(client, await payloadFor("/list?page=2&ref=mail"));
      await completeHydration(client);

      expect({ address: address(), record: recordOf() }).toStrictEqual(written);
    });

    it("marks a commit that keeps the page, for its listeners only", async () => {
      const client = clientAt("/products?page=2");

      await hydrateRouter(client, await payloadFor("/products"));

      const seen = commitsOf(client);

      await completeHydration(client);

      expect({
        seen,
        after: (client.getState()?.context as { hydration?: unknown })
          .hydration,
      }).toStrictEqual({
        seen: ['/products?page=2 {"completes":true,"keepsPage":true}'],
        after: undefined,
      });
    });

    it("marks a commit that changes the page as one that leaves it", async () => {
      const client = clientAt("/products/123");

      await hydrateRouter(client, await payloadFor("/"));

      const seen = commitsOf(client);

      await completeHydration(client);

      expect(seen).toStrictEqual([
        '/products/123 {"completes":true,"keepsPage":false}',
      ]);
    });

    // The page is its route and its params, a param the server's path does
    // not print included.
    it("marks a commit that drops a param the server's path does not print as one that leaves the page", async () => {
      const server = createRouter(routes());

      await server.start("/");

      const served = await server.navigate("product", {
        id: "1",
        from: "list",
      });

      server.dispose();

      const client = clientAt("/products/1?utm_source=mail");

      await hydrateRouter(client, serializeRouterState(served));

      const seen = commitsOf(client);

      await completeHydration(client);

      expect(seen).toStrictEqual([
        '/products/1?utm_source=mail {"completes":true,"keepsPage":false}',
      ]);
    });

    it("keeps the server's page, reports it and rejects when the address cannot be reached", async () => {
      const guarded = routes().map((route) =>
        route.name === "products"
          ? {
              ...route,
              canActivate: () => (toState: State) => toState.search.page !== 2,
            }
          : route,
      );
      const client = clientAt("/products?page=2", guarded);

      await hydrateRouter(client, await payloadFor("/products"));
      reports.length = 0;

      const settled = await outcomeOf(client);

      expect({
        settled,
        path: client.getState()?.path,
        address: address(),
        reports,
        deposited: getHydrationState(client),
        claimable: claimable(client),
      }).toStrictEqual({
        settled: "CANNOT_ACTIVATE",
        path: "/products",
        address: "/products?page=2",
        reports: ["warn"],
        deposited: null,
        claimable: true,
      });
    });

    it("waits for a navigation already in flight, and stays where it commits", async () => {
      const slow = routes().map((route) =>
        route.name === "home"
          ? {
              ...route,
              canActivate: () => () =>
                new Promise<boolean>((resolve) => {
                  setTimeout(() => {
                    resolve(true);
                  }, 20);
                }),
            }
          : route,
      );
      const client = clientAt("/products?page=2", slow);

      await hydrateRouter(client, await payloadFor("/products"));

      const installed = typeof client.completeHydration;
      const navigation = client.navigate("home");

      await completeHydration(client);
      await navigation;

      expect({ installed, name: client.getState()?.name }).toStrictEqual({
        installed: "function",
        name: "home",
      });
    });

    it("runs once", async () => {
      const client = clientAt("/products?page=2");

      await hydrateRouter(client, await payloadFor("/products"));

      const before = typeof client.completeHydration;

      await completeHydration(client);

      expect({
        before,
        after: typeof client.completeHydration,
      }).toStrictEqual({ before: "function", after: "undefined" });
    });

    it("is not installed on a router without a URL plugin", async () => {
      const bare = createRouter(routes(), options);

      await hydrateRouter(bare, await payloadFor("/products"));

      const without = typeof bare.completeHydration;

      bare.dispose();

      const client = clientAt("/products?page=2");

      await hydrateRouter(client, await payloadFor("/products"));

      expect({
        without,
        with: typeof client.completeHydration,
      }).toStrictEqual({ without: "undefined", with: "function" });
    });

    it("removes its listeners when it ends", async () => {
      const client = clientAt("/products?page=2", routes(), {
        limits: { maxListeners: LISTENER_LIMIT, warnListeners: 0 },
      });
      const room = roomOf(client);

      await hydrateRouter(client, await payloadFor("/products"));
      await client.completeHydration?.();

      expect({
        measured: room.every((taken) => taken > 0),
        room: roomOf(client),
      }).toStrictEqual({ measured: true, room });
    });
  });

  describe("completeHydration at the edges", () => {
    /** `routes()` with `guard` on the route named `name`. */
    const guardedOn = (
      name: string,
      guard: () => boolean | Promise<boolean>,
    ): Route[] =>
      routes().map((route) =>
        route.name === name ? { ...route, canActivate: () => guard } : route,
      );

    /** Resolves `true` after the guard's caller has moved on. */
    const later = (): Promise<boolean> =>
      new Promise<boolean>((resolve) => {
        setTimeout(() => {
          resolve(true);
        }, 20);
      });

    it("starts a not-found page at the address it was rendered for", async () => {
      const client = clientAt("/missing");

      const state = await hydrateRouter(client, await payloadFor("/missing"));

      expect({
        name: state.name,
        path: state.path,
        completion: (client as Router & { completeHydration?: unknown })
          .completeHydration,
      }).toStrictEqual({
        name: UNKNOWN_ROUTE,
        path: "/missing",
        completion: undefined,
      });
    });

    // A static host serves its built not-found page at any unknown address.
    it("keeps the address of a not-found page through a redirect its commit queues and a guard refuses", async () => {
      const client = clientAt("/old-page?utm=x", [
        ...routes(),
        {
          name: "account",
          path: "/account",
          canActivate: () => async () => {
            await later();

            return false;
          },
        },
      ]);
      let redirect: Promise<unknown> | undefined;

      client.subscribe(() => {
        redirect ??= Promise.resolve()
          .then(() => client.navigate("account"))
          .catch(() => undefined);
      });

      await hydrateRouter(client, await payloadFor("/404"));
      await redirect;
      getRoutesApi(client).replace(routes());
      await settle();

      expect({
        name: client.getState()?.name,
        address: address(),
      }).toStrictEqual({
        name: UNKNOWN_ROUTE,
        address: "/old-page?utm=x",
      });
    });

    it("moves a not-found page to the unknown address it is served at, as the same page", async () => {
      const client = clientAt("/foo/bar");

      await hydrateRouter(client, await payloadFor("/404"));

      const seen = commitsOf(client);

      await completeHydration(client);

      expect({
        seen,
        address: address(),
        entry: entryPath(),
      }).toStrictEqual({
        seen: ['/foo/bar {"completes":true,"keepsPage":true}'],
        address: "/foo/bar",
        entry: "/foo/bar",
      });
    });

    it("stays on a not-found page the application commits at another path before the move", async () => {
      const client = clientAt("/foo/bar");

      await hydrateRouter(client, await payloadFor("/404"));
      client.navigateToNotFound("/elsewhere");

      const seen = commitsOf(client);
      const outcome = await outcomeOf(client);

      expect({
        outcome,
        seen,
        path: client.getState()?.path,
        reports,
      }).toStrictEqual({
        outcome: "resolved",
        seen: [],
        path: "/elsewhere",
        reports: [],
      });
    });

    it("moves a not-found page served at a route's address to that route", async () => {
      const client = clientAt("/products/123");

      await hydrateRouter(client, await payloadFor("/404"));

      const seen = commitsOf(client);

      await completeHydration(client);

      expect(seen).toStrictEqual([
        '/products/123 {"completes":true,"keepsPage":false}',
      ]);
    });

    it("moves a page served at an unknown address to the not-found page", async () => {
      const client = clientAt("/missing");

      await hydrateRouter(client, await payloadFor("/"));

      const seen = commitsOf(client);

      await completeHydration(client);

      expect({ name: client.getState()?.name, seen }).toStrictEqual({
        name: UNKNOWN_ROUTE,
        seen: ['/missing {"completes":true,"keepsPage":false}'],
      });
    });

    it("keeps the server's page, reports it and rejects when no route matches the address and no not-found page is allowed", async () => {
      const client = clientAt("/nowhere", routes(), { allowNotFound: false });

      await hydrateRouter(client, await payloadFor("/products"));

      const observed = failuresOf(client);
      const settled = await outcomeOf(client);

      expect({
        settled,
        observed,
        path: client.getState()?.path,
        address: address(),
        reports,
      }).toStrictEqual({
        settled: "ROUTE_NOT_FOUND",
        observed: ["ROUTE_NOT_FOUND"],
        path: "/products",
        address: "/nowhere",
        reports: ["warn"],
      });
    });

    // Core reports what reading the address threw, as it does any failure of a
    // navigation, and the step adds no line.
    it("keeps the server's page and rejects with the error when matching the address throws: the router's observers get it once", async () => {
      const client = clientAt("/old", [
        ...routes(),
        {
          name: "old",
          path: "/old",
          forwardTo: () => {
            throw new Error("no forward");
          },
        },
      ]);

      await hydrateRouter(client, await payloadFor("/products"));

      const observed = failuresOf(client);
      const settled = await outcomeOf(client);

      expect({
        settled,
        observed,
        path: client.getState()?.path,
        address: address(),
        reports,
      }).toStrictEqual({
        settled: "no forward",
        observed: ["no forward"],
        path: "/products",
        address: "/old",
        reports: [],
      });
    });

    it("releases the address when hydration rejects", async () => {
      const client = clientAt(
        "/products?page=2",
        guardedOn("products", () => false),
      );

      const rejected = await hydrateRouter(
        client,
        await payloadFor("/products"),
      ).then(
        () => false,
        () => true,
      );

      await client.start("/");

      expect({ rejected, address: address() }).toStrictEqual({
        rejected: true,
        address: "/",
      });
    });

    it("moves after the server's page is reloaded", async () => {
      const client = clientAt("/products?page=2");

      await hydrateRouter(client, await payloadFor("/products"));
      await client.navigate("products", {}, {}, { reload: true });
      await completeHydration(client);

      expect({
        path: client.getState()?.path,
        address: address(),
        entry: entryPath(),
      }).toStrictEqual({
        path: "/products?page=2",
        address: "/products?page=2",
        entry: "/products?page=2",
      });
    });

    it("moves without asking the server's page whether it may be left", async () => {
      const client = clientAt(
        "/products/123",
        routes().map((route) =>
          route.name === "home"
            ? { ...route, canDeactivate: () => () => false }
            : route,
        ),
      );

      await hydrateRouter(client, await payloadFor("/"));
      await completeHydration(client);

      expect({ name: client.getState()?.name, reports }).toStrictEqual({
        name: "product",
        reports: [],
      });
    });

    it("ends the hold when it keeps the server's page", async () => {
      const client = clientAt("/nowhere", routes(), { allowNotFound: false });

      await hydrateRouter(client, await payloadFor("/products"));
      await outcomeOf(client);

      const kept = { address: address(), reports: [...reports] };

      await client.navigate("products", {}, {}, { reload: true });

      expect({ kept, address: address() }).toStrictEqual({
        kept: { address: "/nowhere", reports: ["warn"] },
        address: "/products",
      });
    });

    it("moves after a navigation that was refused", async () => {
      const client = clientAt(
        "/products?page=2",
        guardedOn("home", () => false),
      );

      await hydrateRouter(client, await payloadFor("/products"));
      await client.navigate("home").catch(() => undefined);
      await completeHydration(client);

      expect(client.getState()?.path).toBe("/products?page=2");
    });

    it("moves after a navigation that was cancelled", async () => {
      const client = clientAt("/products?page=2", guardedOn("home", later));

      await hydrateRouter(client, await payloadFor("/products"));

      const controller = new AbortController();
      const navigation = client
        .navigate("home", {}, {}, { signal: controller.signal })
        .catch(() => undefined);

      controller.abort();
      await navigation;
      await completeHydration(client);

      expect(client.getState()?.path).toBe("/products?page=2");
    });

    it("stays where the application navigated before the move", async () => {
      const client = clientAt("/products?page=2");

      await hydrateRouter(client, await payloadFor("/products"));

      const before = address();
      const seen = commitsOf(client);

      await client.navigate("home");
      await completeHydration(client);

      expect({
        before,
        seen,
        name: client.getState()?.name,
        address: address(),
        reports,
      }).toStrictEqual({
        before: "/products?page=2",
        seen: ["/ null"],
        name: "home",
        address: "/",
        reports: [],
      });
    });

    it("commits nothing when the address comes to show the server's state", async () => {
      const client = clientAt("/products?page=2");

      await hydrateRouter(client, await payloadFor("/products"));
      history.replaceState(null, "", "/products");

      const installed = typeof client.completeHydration;
      const seen = commitsOf(client);

      await completeHydration(client);

      expect({ installed, seen }).toStrictEqual({
        installed: "function",
        seen: [],
      });
    });

    it("is not reported when a newer navigation supersedes it", async () => {
      let asked = 0;
      const client = clientAt(
        "/products?page=2",
        guardedOn("products", () => {
          asked += 1;

          return later();
        }),
      );

      await hydrateRouter(client, await payloadFor("/"));

      const moving = completeHydration(client);

      // The step's navigation waits on its guard.
      await new Promise((resolve) => setTimeout(resolve, 0));
      await client.navigate("product", { id: "1" });
      await moving;

      expect({ asked, name: client.getState()?.name, reports }).toStrictEqual({
        asked: 1,
        name: "product",
        reports: [],
      });
    });

    it("moves unmarked, and reports it, when another plugin holds the hydration namespace", async () => {
      const client = clientAt("/products?page=2");

      const theirs = { completes: true, keepsPage: true } as const;

      client.usePlugin((held) => {
        const claim = getPluginApi(held).claimContextNamespace("hydration");

        return {
          onTransitionStart: (toState: State) => {
            claim.write(toState, theirs);
          },
        };
      });
      await hydrateRouter(client, await payloadFor("/products"));
      await completeHydration(client);

      expect({
        path: client.getState()?.path,
        kept: client.getState()?.context.hydration === theirs,
        reports,
      }).toStrictEqual({
        path: "/products?page=2",
        kept: true,
        reports: ["warn"],
      });
    });

    it("ends with a stop: the router's next start writes its entry", async () => {
      const client = clientAt("/products?page=2");

      await hydrateRouter(client, await payloadFor("/products"));

      const before = typeof client.completeHydration;

      client.stop();
      await client.start("/products");

      expect({
        before,
        completion: typeof client.completeHydration,
        address: address(),
      }).toStrictEqual({
        before: "function",
        completion: "undefined",
        address: "/products",
      });
    });

    it("leaves alone a navigation a listener of the hydration's commit starts", async () => {
      const client = clientAt("/products?page=2", [
        ...routes(),
        { name: "login", path: "/login", canActivate: () => later },
      ]);
      let first = true;
      let redirect: Promise<string> | undefined;

      client.subscribe(() => {
        if (first) {
          first = false;
          // A listener defers its navigation, as core's REENTRANT_NAVIGATION
          // refusal asks.
          queueMicrotask(() => {
            redirect = client.navigate("login").then(
              () => "committed",
              (error: unknown) => (error as RouterError).code,
            );
          });
        }
      });

      await hydrateRouter(client, await payloadFor("/products"));
      await completeHydration(client);

      expect({
        redirect: await redirect,
        name: client.getState()?.name,
        address: address(),
      }).toStrictEqual({
        redirect: "committed",
        name: "login",
        address: "/login",
      });
    });

    it("writes the address of a redirect the start's guard makes when it refuses", async () => {
      const client = clientAt("/products?page=2", [
        ...guardedOn("products", async () => {
          await later();
          void router?.navigate("login").catch(() => undefined);

          return false;
        }),
        { name: "login", path: "/login" },
      ]);

      const outcome = await hydrateRouter(
        client,
        await payloadFor("/products"),
      ).then(
        ({ name }) => name,
        (error: unknown) => (error as RouterError).code,
      );

      expect({
        outcome,
        name: client.getState()?.name,
        address: address(),
        entry: entryPath(),
      }).toStrictEqual({
        outcome: "login",
        name: "login",
        address: "/login",
        entry: "/login",
      });
    });

    it("names an address nobody can read when it is called while the start's guard redirects", async () => {
      const refusal = new Error("decode refused");
      const client = clientAt("/products?page=bad", [
        ...guardedOn("products", async () => {
          await later();
          void router?.navigate("login").catch(() => undefined);

          return false;
        }).map((route) =>
          route.name === "products"
            ? {
                ...route,
                decodeParams: (channels: ParamsSearch) => {
                  if (channels.search.page === "bad") {
                    throw refusal;
                  }

                  return channels;
                },
              }
            : route,
        ),
        { name: "login", path: "/login" },
      ]);
      const hydration = hydrateRouter(client, await payloadFor("/products"));
      const step = outcomeOf(client);

      await hydration;

      await expect(step).resolves.toBe("decode refused");
      expect(client.getState()?.name).toBe("login");
    });

    it("writes the address of a redirect a listener makes when the server's page cannot be read", async () => {
      const client = clientAt("/products?page=2", [
        {
          name: "products",
          path: "/products?page",
          decodeParams: () => {
            throw new Error("decode refused");
          },
        },
        { name: "login", path: "/login" },
      ]);

      client.usePlugin((own) => ({
        onTransitionError: () => {
          queueMicrotask(() => {
            void own.navigate("login");
          });
        },
      }));

      await expect(
        hydrateRouter(client, await payloadFor("/products")),
      ).rejects.toThrow("decode refused");

      expect({
        name: client.getState()?.name,
        address: address(),
        completion: typeof client.completeHydration,
      }).toStrictEqual({
        name: "login",
        address: "/login",
        completion: "undefined",
      });
    });

    describe("when the server's path shows no page on the client", () => {
      const login: Route = { name: "login", path: "/login" };
      const unreadable = (): Route[] => [
        {
          name: "products",
          path: "/products?page",
          decodeParams: ({ params, search }) => {
            if (search.page === undefined) {
              throw new Error("decode refused");
            }

            return { params, search };
          },
        },
        login,
      ];
      const CLIENTS: readonly (readonly [string, () => Route[]])[] = [
        ["its codec throws", unreadable],
        ["the client lacks its route", () => [login]],
      ];

      const DOORS: readonly (readonly [
        string,
        (client: Router, payload: string) => Promise<State>,
      ])[] = [
        [
          "on the line after hydrateRouter()",
          async (client, payload) => {
            const hydration = hydrateRouter(client, payload);

            await client.navigate("login");

            return hydration;
          },
        ],
        [
          "deferred out of onStart",
          (client, payload) => {
            client.usePlugin((own) => ({
              onStart: () => {
                queueMicrotask(() => {
                  void own.navigate("login");
                });
              },
            }));

            return hydrateRouter(client, payload);
          },
        ],
      ];

      it("the tables hold their rows", () => {
        expect(CLIENTS).toHaveLength(2);
        expect(DOORS).toHaveLength(2);
      });

      describe.each(CLIENTS)("%s", (_why, clientRoutes) => {
        it.each(DOORS)(
          "a page the application opens %s writes its address, and stays",
          async (_when, open) => {
            const client = clientAt("/products?page=2", clientRoutes(), {
              allowNotFound: false,
            });

            const state = await open(client, await payloadFor("/products"));

            expect({ name: state.name, address: address() }).toStrictEqual({
              name: "login",
              address: "/login",
            });

            await client.completeHydration?.();

            expect({
              name: client.getState()?.name,
              address: address(),
            }).toStrictEqual({ name: "login", address: "/login" });
          },
        );
      });

      it("the navigations that follow do not read the server's path again", async () => {
        const decodeParams = vi.fn<NonNullable<Route["decodeParams"]>>(() => {
          throw new Error("decode refused");
        });
        const client = clientAt("/login", [
          { name: "products", path: "/products", decodeParams },
          { name: "home", path: "/" },
          login,
        ]);
        const hydration = hydrateRouter(client, await payloadFor("/products"));

        await client.navigate("login");
        await hydration;

        const { length } = decodeParams.mock.calls;

        await client.navigate("home");
        await client.navigate("login");

        expect(length).toBeGreaterThan(0);
        expect(decodeParams).toHaveBeenCalledTimes(length);
      });

      it("a step taken while the start runs names an address nobody can read, and leaves the page the application opens", async () => {
        const client = clientAt("/products", unreadable());
        const hydration = hydrateRouter(client, await payloadFor("/products"));
        const step = outcomeOf(client);

        await client.navigate("login");
        await hydration;

        await expect(step).resolves.toBe("decode refused");
        expect({
          name: client.getState()?.name,
          address: address(),
        }).toStrictEqual({ name: "login", address: "/login" });
      });

      it("an interceptor that adds the route and tries again: the step moves to the address", async () => {
        const client = clientAt("/late?page=2", [{ name: "home", path: "/" }], {
          allowNotFound: false,
        });

        getPluginApi(client).addInterceptor("start", async (next, path) => {
          try {
            return await next(path);
          } catch {
            getRoutesApi(client).add({ name: "late", path: "/late?page" });

            return next(path);
          }
        });

        await hydrateRouter(client, {
          name: "late",
          params: {},
          search: {},
          path: "/late",
        } as SerializedRouterState);

        expect(address()).toBe("/late?page=2");

        await completeHydration(client);

        expect(client.getState()?.path).toBe("/late?page=2");
      });
    });

    it("resolves with what a start interceptor answers, nothing included", async () => {
      const client = clientAt("/products?page=2");

      getPluginApi(client).addInterceptor("start", async (next, path) => {
        await next(path);

        return undefined as unknown as State;
      });

      await expect(
        hydrateRouter(client, await payloadFor("/products")),
      ).resolves.toBeUndefined();
      expect(client.getState()?.path).toBe("/products");
    });

    describe("on a router whose first page was refused before", () => {
      /** A client whose guard refuses `/products` once. */
      const refusedOnce = async (): Promise<Router> => {
        let open = false;
        const client = clientAt(
          "/products?page=2",
          guardedOn("products", () => {
            const answer = open;

            open = true;

            return answer;
          }),
        );

        await expect(
          hydrateRouter(client, await payloadFor("/products")),
        ).rejects.toMatchObject({ code: errorCodes.CANNOT_ACTIVATE });

        return client;
      };

      it("keeps the address, and moves to it", async () => {
        const client = await refusedOnce();

        await hydrateRouter(client, await payloadFor("/products"));

        const adopted = { path: client.getState()?.path, address: address() };

        await completeHydration(client);

        expect({
          adopted,
          path: client.getState()?.path,
          address: address(),
        }).toStrictEqual({
          adopted: { path: "/products", address: "/products?page=2" },
          path: "/products?page=2",
          address: "/products?page=2",
        });
      });

      it("ends with a stop, as on a fresh one", async () => {
        const client = await refusedOnce();

        await hydrateRouter(client, await payloadFor("/products"));

        client.stop();
        await client.start("/products");

        expect({
          completion: typeof client.completeHydration,
          address: address(),
        }).toStrictEqual({ completion: "undefined", address: "/products" });
      });
    });

    it("removes itself when an onStart hook stops the router", async () => {
      const client = clientAt("/products?page=2");

      client.usePlugin((own) => ({
        onStart: () => {
          own.stop();
        },
      }));

      await expect(
        hydrateRouter(client, await payloadFor("/products")),
      ).rejects.toMatchObject({ code: errorCodes.TRANSITION_CANCELLED });

      expect({
        completion: typeof client.completeHydration,
        address: address(),
      }).toStrictEqual({
        completion: "undefined",
        address: "/products?page=2",
      });
    });

    it("removes itself as soon as a redirect cancels the start's transition", async () => {
      const client = clientAt("/products?page=2", [
        ...guardedOn("products", async () => {
          await later();
          void router?.navigate("login").catch(() => undefined);

          return false;
        }),
        { name: "login", path: "/login" },
      ]);
      let member: string | undefined;

      getPluginApi(client).addEventListener(
        events.TRANSITION_START,
        (toState: State) => {
          if (toState.name === "login") {
            member = typeof client.completeHydration;
          }
        },
      );

      await hydrateRouter(client, await payloadFor("/products")).catch(
        () => undefined,
      );

      expect(member).toBe("undefined");
    });

    it("keeps the entry the page loaded on when the application moves before the step and a Back is refused", async () => {
      let refuse = false;

      history.replaceState(null, "", "/before");
      history.pushState(null, "", "/products?page=2");

      const client = clientAt(
        "/products?page=2",
        routes().map((route) =>
          route.name === "home"
            ? { ...route, canDeactivate: () => () => !refuse }
            : route,
        ),
      );

      await hydrateRouter(client, await payloadFor("/products"));
      await client.navigate("home");
      await completeHydration(client);

      refuse = true;
      history.back();
      await settle();

      const refused = address();

      refuse = false;
      history.back();
      await settle();

      expect({
        refused,
        allowed: address(),
        name: client.getState()?.name,
      }).toStrictEqual({
        refused: "/",
        allowed: "/products?page=2",
        name: "products",
      });
    });

    // Guards cannot redirect, so an application redirects on a refusal from a
    // listener of the error, after the listener returns.
    it("writes the address of a redirect an error listener makes when the start's guard refuses", async () => {
      const client = clientAt("/products?page=2", [
        ...guardedOn("products", () => false),
        { name: "login", path: "/login" },
      ]);

      client.usePlugin(() => ({
        onTransitionError: () => {
          queueMicrotask(() => {
            void client.navigate("login").catch(() => undefined);
          });
        },
      }));

      const rejected = await hydrateRouter(
        client,
        await payloadFor("/products"),
      ).then(
        () => undefined,
        (error: unknown) => (error as RouterError).code,
      );

      expect({
        rejected,
        name: client.getState()?.name,
        address: address(),
        entry: entryPath(),
      }).toStrictEqual({
        rejected: "CANNOT_ACTIVATE",
        name: "login",
        address: "/login",
        entry: "/login",
      });
    });

    // A client a release behind the server's: the page it serves names a
    // route the client does not have, and no not-found page is allowed.
    describe("when the client lacks the route the server rendered", () => {
      const behind = (): Route[] =>
        routes().filter((route) => route.name !== "products");
      const strict: Partial<Options> = { allowNotFound: false };

      it("rejects as start() does, after one line on the state it cannot take", async () => {
        const logged: string[] = [];
        const logging: Partial<Options> = {
          ...strict,
          logger: {
            level: "error-only",
            callbackIgnoresLevel: true,
            callback: (level: string, context: string) => {
              logged.push(`${level} ${context}`);
            },
          },
        };
        const control = clientAt("/products?page=2", behind(), logging);
        const expected = await control.start("/products").then(
          () => undefined,
          (error: unknown) => (error as RouterError).code,
        );
        const expectedLog = logged.splice(0);

        control.dispose();

        const client = clientAt("/products?page=2", behind(), logging);
        const rejected = await hydrateRouter(
          client,
          await payloadFor("/products"),
        ).then(
          () => undefined,
          (error: unknown) => (error as RouterError).code,
        );

        expect({
          rejected,
          logged,
          completion: typeof client.completeHydration,
          address: address(),
        }).toStrictEqual({
          rejected: expected,
          logged: ["warn ssr-utils", ...expectedLog],
          completion: "undefined",
          address: "/products?page=2",
        });
      });

      it("leaves the address to the start the application makes then", async () => {
        const client = clientAt("/products?page=2", behind(), strict);

        await hydrateRouter(client, await payloadFor("/products")).catch(
          () => undefined,
        );
        await client.start("/");

        expect({ address: address(), entry: entryPath() }).toStrictEqual({
          address: "/",
          entry: "/",
        });
      });
    });

    it("is refused before the start, holding nothing, when another plugin holds its name", async () => {
      const client = clientAt("/products?page=2", routes(), {
        limits: { maxListeners: LISTENER_LIMIT, warnListeners: 0 },
      });

      client.usePlugin((taken) => ({
        teardown: getPluginApi(taken).extendRouter({
          completeHydration: () => undefined,
        }),
      }));

      const room = roomOf(client);
      const rejected = await hydrateRouter(
        client,
        await payloadFor("/products"),
      ).then(
        () => undefined,
        (error: unknown) => (error as RouterError).code,
      );

      const started = client.getState();
      const left = roomOf(client);

      await client.start();

      expect({
        rejected,
        started,
        measured: room.every((taken) => taken > 0),
        room: left,
        address: address(),
        entry: entryPath(),
      }).toStrictEqual({
        rejected: "PLUGIN_CONFLICT",
        started: undefined,
        measured: true,
        room,
        address: "/products?page=2",
        entry: "/products?page=2",
      });
    });

    it("keeps the address of a start that runs when a second hydration is refused", async () => {
      const client = clientAt("/products?page=2", guardedOn("products", later));
      const payload = await payloadFor("/products");
      const hydrating = hydrateRouter(client, payload);
      const refused = await hydrateRouter(client, payload).then(
        () => undefined,
        (error: unknown) => (error as RouterError).code,
      );

      await hydrating;

      const started = address();

      await completeHydration(client);

      expect({
        refused,
        started,
        path: client.getState()?.path,
        address: address(),
      }).toStrictEqual({
        refused: "PLUGIN_CONFLICT",
        started: "/products?page=2",
        path: "/products?page=2",
        address: "/products?page=2",
      });
    });

    // Core reports a refusal that starts no transition while another runs
    // (#2779).
    it("leaves alone a navigation that runs when another one is refused", async () => {
      const client = clientAt("/products?page=2", [
        ...routes(),
        { name: "login", path: "/login", canActivate: () => later },
      ]);

      await hydrateRouter(client, await payloadFor("/products"));

      const redirect = client.navigate("login");
      const refused = await getPluginApi(client)
        .readPath("/products")
        .navigate()
        .then(
          () => undefined,
          (error: unknown) => (error as RouterError).code,
        );

      await completeHydration(client);
      await redirect;

      expect({
        refused,
        name: client.getState()?.name,
        address: address(),
      }).toStrictEqual({
        refused: "SAME_STATES",
        name: "login",
        address: "/login",
      });
    });

    it("waits for the start when it is called while the start runs", async () => {
      const client = clientAt("/products?page=2", guardedOn("products", later));
      const hydrating = hydrateRouter(client, await payloadFor("/products"));
      const completing = client.completeHydration?.();
      const started = await hydrating;

      await completing;

      expect({
        started: started.path,
        path: client.getState()?.path,
        address: address(),
      }).toStrictEqual({
        started: "/products",
        path: "/products?page=2",
        address: "/products?page=2",
      });
    });

    it("moves once when it is called twice while the start runs", async () => {
      const client = clientAt("/products?page=2", guardedOn("products", later));
      const seen = commitsOf(client);
      const hydrating = hydrateRouter(client, await payloadFor("/products"));
      const first = client.completeHydration?.();
      const second = client.completeHydration?.();

      await hydrating;
      await Promise.all([first, second]);

      expect({ seen, reports }).toStrictEqual({
        seen: [
          "/products null",
          '/products?page=2 {"completes":true,"keepsPage":true}',
        ],
        reports: [],
      });
    });

    it("moves when a navigation that runs when it is called is refused", async () => {
      const client = clientAt(
        "/products?page=2",
        guardedOn("home", async () => {
          await later();

          return false;
        }),
      );

      await hydrateRouter(client, await payloadFor("/products"));

      const refused = client.navigate("home").then(
        () => "committed",
        (error: unknown) => (error as RouterError).code,
      );

      await completeHydration(client);

      expect({
        refused: await refused,
        path: client.getState()?.path,
        address: address(),
        reports,
      }).toStrictEqual({
        refused: "CANNOT_ACTIVATE",
        path: "/products?page=2",
        address: "/products?page=2",
        reports: [],
      });
    });

    it("moves again when a navigation that supersedes it is refused", async () => {
      const client = clientAt(
        "/products?page=2",
        routes().map((route) => {
          if (route.name === "home") {
            return { ...route, canActivate: () => () => false };
          }

          return route.name === "products"
            ? {
                ...route,
                canActivate: () => (toState: State) =>
                  toState.search.page === 2 ? later() : true,
              }
            : route;
        }),
      );

      await hydrateRouter(client, await payloadFor("/products"));

      const moving = client.completeHydration?.();

      // The step's navigation waits on its guard.
      await new Promise((resolve) => setTimeout(resolve, 0));

      const refused = await client.navigate("home").then(
        () => "committed",
        (error: unknown) => (error as RouterError).code,
      );

      await moving;

      expect({
        refused,
        path: client.getState()?.path,
        address: address(),
        reports,
      }).toStrictEqual({
        refused: "CANNOT_ACTIVATE",
        path: "/products?page=2",
        address: "/products?page=2",
        reports: [],
      });
    });

    // The call is refused, and it cancels a navigation that leaves the page
    // shown (#3513), the step's among them.
    it("moves again when a call for the page shown cancels it", async () => {
      const client = clientAt("/products?page=2", guardedOn("products", later));

      await hydrateRouter(client, await payloadFor("/products"));

      const moving = client.completeHydration?.();

      // The step's navigation waits on its guard.
      await new Promise((resolve) => setTimeout(resolve, 0));

      const refused = await client.navigate("products").then(
        () => "committed",
        (error: unknown) => (error as RouterError).code,
      );

      await moving;

      expect({
        refused,
        path: client.getState()?.path,
        address: address(),
        reports,
      }).toStrictEqual({
        refused: "SAME_STATES",
        path: "/products?page=2",
        address: "/products?page=2",
        reports: [],
      });
    });

    it("ends when the router stops while it waits for a navigation", async () => {
      const client = clientAt(
        "/products?page=2",
        guardedOn("home", () => new Promise<boolean>(() => undefined)),
      );

      await hydrateRouter(client, await payloadFor("/products"));

      const navigation = client.navigate("home").catch(() => undefined);
      const moving = client.completeHydration?.();
      let waits = true;

      void moving?.then(() => {
        waits = false;
      });

      // The step waits for the navigation.
      await new Promise((resolve) => setTimeout(resolve, 0));

      const waited = waits;

      client.stop();
      await navigation;

      const settled = await Promise.race([
        moving?.then(() => "resolved"),
        new Promise((resolve) => {
          setTimeout(() => {
            resolve("pending");
          }, 50);
        }),
      ]);

      expect({
        waited,
        settled,
        state: client.getState(),
        claimable: claimable(client),
        reports,
      }).toStrictEqual({
        waited: true,
        settled: "resolved",
        state: undefined,
        claimable: true,
        reports: [],
      });
    });

    it("hands a call from a listener of its own navigation the promise it settles", async () => {
      const client = clientAt("/products?page=2");

      await hydrateRouter(client, await payloadFor("/products"));

      const taken = client.completeHydration;
      let again: Promise<void> | undefined;

      client.subscribeLeave(() => {
        again ??= taken?.();
      });

      const first = taken?.();

      await first;

      expect({
        same: again === first,
        path: client.getState()?.path,
        reports,
      }).toStrictEqual({
        same: true,
        path: "/products?page=2",
        reports: [],
      });
    });

    it("removes its member when its body runs", async () => {
      const client = clientAt("/products?page=2");

      await hydrateRouter(client, await payloadFor("/products"));

      let member: string | undefined;

      client.subscribeLeave(() => {
        member ??= typeof client.completeHydration;
      });

      const before = typeof client.completeHydration;

      await client.completeHydration?.();

      expect({ before, member }).toStrictEqual({
        before: "function",
        member: "undefined",
      });
    });

    it("rejects, and reports it once, when a guard cancels its navigation quietly", async () => {
      let calls = 0;
      const client = clientAt(
        "/products?page=2",
        routes().map((route) =>
          route.name === "products"
            ? {
                ...route,
                canActivate: () => (toState: State) => {
                  if (toState.search.page === undefined) {
                    return true;
                  }

                  calls += 1;

                  throw new RouterError(errorCodes.TRANSITION_CANCELLED);
                },
              }
            : route,
        ),
      );

      await hydrateRouter(client, await payloadFor("/products"));

      const settled = await outcomeOf(client);

      expect({
        settled,
        calls,
        path: client.getState()?.path,
        address: address(),
        reports,
      }).toStrictEqual({
        settled: "CANCELLED",
        calls: 1,
        path: "/products",
        address: "/products?page=2",
        reports: ["warn"],
      });
    });

    it.each([
      ["a newer navigation supersedes it", "home"],
      ["a call for the page shown cancels it", "products"],
    ])("rejects, and reports it once, when %s again", async (_call, name) => {
      let calls = 0;
      const client = clientAt(
        "/products?page=2",
        routes().map((route): Route => {
          if (route.name === "home") {
            return { ...route, canActivate: () => () => false };
          }

          return route.name === "products"
            ? {
                ...route,
                canActivate: (owner) => (toState) => {
                  if (toState.search.page === undefined) {
                    return true;
                  }

                  calls += 1;
                  void owner.navigate(name).catch(() => undefined);

                  return false;
                },
              }
            : route;
        }),
      );

      await hydrateRouter(client, await payloadFor("/products"));

      const settled = await outcomeOf(client);

      expect({
        settled,
        calls,
        path: client.getState()?.path,
        address: address(),
        reports,
      }).toStrictEqual({
        settled: "CANCELLED",
        calls: 2,
        path: "/products",
        address: "/products?page=2",
        reports: ["warn"],
      });
    });

    it.each([
      ["during its navigation", false],
      ["while it waits for a navigation", true],
    ])(
      "rejects, and reports it once, when a Back the router refuses comes %s",
      async (_when, waits) => {
        // The Back comes while the guard decides, however slow the machine is.
        const undecided = (): Promise<boolean> =>
          new Promise<boolean>(() => undefined);

        // A run of entries the plugin wrote: home, then the page reloaded.
        history.replaceState(null, "", "/");

        const writer = createRouter(routes());

        writer.usePlugin(browserPluginFactory());
        await writer.start();
        await writer.navigate("products", {}, { page: "2" });
        writer.dispose();

        const client = createRouter(
          routes().map((route) => {
            if (route.name === "home") {
              return { ...route, canActivate: () => () => false };
            }

            if (route.name === "product") {
              return { ...route, canActivate: () => undecided };
            }

            return route.name === "products"
              ? {
                  ...route,
                  canActivate: () => (toState: State) =>
                    toState.search.page === undefined ? true : undecided(),
                }
              : route;
          }),
          options,
        );

        router = client;
        client.usePlugin(browserPluginFactory());
        await hydrateRouter(client, await payloadFor("/products"));

        const navigation = waits
          ? client.navigate("product", { id: "1" }).catch(() => undefined)
          : undefined;
        const settled = outcomeOf(client);

        // The step's navigation, or the application's, waits on its guard.
        await new Promise((resolve) => setTimeout(resolve, 0));
        history.back();
        await settle();
        await navigation;

        expect({
          settled: await settled,
          path: client.getState()?.path,
          address: address(),
          reports,
        }).toStrictEqual({
          settled: "CANCELLED",
          path: "/products",
          address: "/products?page=2",
          reports: ["warn"],
        });
      },
    );

    it("moves when a listener called before its own ends a navigation inside the navigation's announce", async () => {
      const client = clientAt("/products?page=2", guardedOn("home", later));
      const aborting = new AbortController();

      client.subscribeLeave(() => undefined);
      getPluginApi(client).addEventListener(
        events.TRANSITION_START,
        (toState: State) => {
          if (toState.name === "home") {
            aborting.abort();
          }
        },
      );

      await hydrateRouter(client, await payloadFor("/products"));

      const navigation = client
        .navigate("home", {}, {}, { signal: aborting.signal })
        .then(
          () => "committed",
          (error: unknown) => (error as RouterError).code,
        );
      const settled = await outcomeOf(client);

      expect({
        navigation: await navigation,
        settled,
        path: client.getState()?.path,
        reports,
      }).toStrictEqual({
        navigation: "CANCELLED",
        settled: "resolved",
        path: "/products?page=2",
        reports: [],
      });
    });

    it("resolves without a report when the router stops during its navigation", async () => {
      const client = clientAt(
        "/products?page=2",
        routes().map((route) =>
          route.name === "products"
            ? {
                ...route,
                canActivate: () => (toState: State) =>
                  toState.search.page === undefined ? true : later(),
              }
            : route,
        ),
      );

      await hydrateRouter(client, await payloadFor("/products"));

      const settled = outcomeOf(client);

      // The step's navigation waits on its guard.
      await new Promise((resolve) => setTimeout(resolve, 0));
      client.stop();

      expect({
        settled: await settled,
        state: client.getState(),
        claimable: claimable(client),
        reports,
      }).toStrictEqual({
        settled: "resolved",
        state: undefined,
        claimable: true,
        reports: [],
      });
    });

    it("stays, without a report, when the browser comes to an entry that shows the server's state", async () => {
      const client = clientAt("/products?page=2");

      await hydrateRouter(client, await payloadFor("/products"));
      history.replaceState(history.state, "", "/products");

      const settled = await outcomeOf(client);

      expect({
        settled,
        path: client.getState()?.path,
        address: address(),
        reports,
      }).toStrictEqual({
        settled: "resolved",
        path: "/products",
        address: "/products",
        reports: [],
      });
    });

    it("rejects with the start's error when it is called while a start that fails runs", async () => {
      const client = clientAt(
        "/products?page=2",
        guardedOn("products", async () => {
          await later();

          return false;
        }),
      );
      const hydrating = hydrateRouter(
        client,
        await payloadFor("/products"),
      ).then(
        () => undefined,
        (error: unknown) => (error as RouterError).code,
      );
      const completing = client.completeHydration?.()?.then(
        () => "resolved",
        (error: unknown) => (error as RouterError).code,
      );
      const rejected = await hydrating;

      expect({
        rejected,
        completed: await completing,
        state: client.getState(),
        address: address(),
        completion: typeof client.completeHydration,
        reports,
      }).toStrictEqual({
        rejected: "CANNOT_ACTIVATE",
        completed: "CANNOT_ACTIVATE",
        state: undefined,
        address: "/products?page=2",
        completion: "undefined",
        reports: [],
      });
    });

    it("adds no line for the error of a start that throws while it waits", async () => {
      const failure = new Error("session expired");
      const client = clientAt(
        "/products?page=2",
        guardedOn("products", async () => {
          await later();

          throw failure;
        }),
      );
      const hydrating = hydrateRouter(client, await payloadFor("/products"));
      const completing = client.completeHydration?.();

      await expect(hydrating).rejects.toBe(failure);
      await expect(completing).rejects.toBe(failure);

      expect(reports).toStrictEqual([]);
    });
  });

  describe("a payload's channel in each container shape", () => {
    type Bag = Record<string, unknown>;

    // The container shapes of `packages/core/tests/helpers/hostileBags.ts`,
    // local because no task of this package is keyed on that file. A key
    // the bag inherits or holds non-enumerable is not supplied, nor is a
    // channel that is not an object: hydration then commits the state the
    // payload's path gives, and the move reaches the address all the same.
    const shapes: readonly (readonly [
      string,
      (bag: Bag) => unknown,
      boolean,
    ])[] = [
      ["an own enumerable bag", (bag) => ({ ...bag }), true],
      ["a bag that inherits its keys", (bag) => Object.create(bag), false],
      [
        "a bag whose keys are not enumerable",
        (bag) => {
          const out: Bag = {};

          for (const [key, value] of Object.entries(bag)) {
            Object.defineProperty(out, key, { value, enumerable: false });
          }

          return out;
        },
        false,
      ],
      ["a pass-through proxy", (bag) => new Proxy({ ...bag }, {}), true],
      [
        "a null-prototype bag",
        (bag) => Object.assign(Object.create(null) as Bag, bag),
        true,
      ],
      [
        "a bag with an own __proto__ key, as JSON.parse yields",
        (bag) =>
          Object.assign(
            JSON.parse('{"__proto__":"from-the-wire"}') as Bag,
            bag,
          ),
        true,
      ],
      ["undefined", () => undefined, false],
      ["null", () => null, false],
      ["an empty string", () => "", false],
      ["zero", () => 0, false],
      ["a string", () => "nope", false],
      ["a number", () => 7, false],
    ];

    /** The payload of `state`, with its `channel` reshaped. */
    const reshaped = (
      state: State,
      channel: "params" | "search",
      wrap: (bag: Bag) => unknown,
    ): Bag => {
      const payload = JSON.parse(serializeRouterState(state)) as Bag;

      payload[channel] = wrap(payload[channel] as Bag);

      return payload;
    };

    it.each(shapes)("%s", async (_label, wrap, adopted) => {
      const server = createRouter(routes());
      const listed = await server.start("/list?page=2&ref=mail");

      await server.navigate("home");

      const viewed = await server.navigate("product", {
        id: "1",
        from: "list",
      });

      server.dispose();

      const lister = clientAt("/list?page=2&ref=mail");
      const { search } = await hydrateRouter(
        lister,
        reshaped(listed, "search", wrap) as unknown as { path: string },
      );

      await completeHydration(lister);

      const moved = lister.getState()?.search;

      lister.dispose();

      const { params } = await hydrateRouter(
        clientAt("/products/1"),
        reshaped(viewed, "params", wrap) as unknown as { path: string },
      );

      expect({
        search,
        moved,
        params,
      }).toStrictEqual({
        search: adopted ? { page: 2, ref: "mail" } : { page: 2 },
        moved: { page: 2, ref: "mail" },
        params: adopted ? { id: "1", from: "list" } : { id: "1" },
      });
    });

    // A route without slots prints the payload's path whatever `params`
    // holds, so the adoption reaches a string there; it supplies no key.
    it("takes no key from a string channel on a route without slots", async () => {
      const server = createRouter(routes());
      const served = await server.start("/");

      server.dispose();

      const { params } = await hydrateRouter(
        clientAt("/"),
        reshaped(served, "params", () => "nope") as unknown as {
          path: string;
        },
      );

      expect(params).toStrictEqual({});
    });
  });
});
