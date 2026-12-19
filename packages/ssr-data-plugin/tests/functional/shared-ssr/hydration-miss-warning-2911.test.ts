import { createRouter } from "@real-router/core";
import { hydrateRouter, serializeRouterState } from "@real-router/ssr-utils";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ssrDataPluginFactory } from "@real-router/ssr-data-plugin";

import {
  MISS,
  PLUGIN_CONTEXT,
  missWarning,
  recordingLogger,
} from "../../helpers";

import type { LoggerConfig, Router } from "@real-router/core";
import type { DataLoaderFactoryMap } from "@real-router/ssr-data-plugin";

/**
 * #2911 — a hydration payload the plugin does not use is reported: once, on
 * the router's logger, naming the route and every reason, before the loader it
 * falls through to runs. What it falls through to is #2060's table; this file
 * owns what the plugin SAYS about it.
 */

const routes = [
  { name: "home", path: "/" },
  {
    name: "users",
    path: "/users",
    children: [
      { name: "list", path: "/" },
      { name: "profile", path: "/:id?tab&tag" },
    ],
  },
  { name: "about", path: "/about" },
];

type Payload = Record<string, unknown>;

/** The payload a server that rendered `path` with the plugin ships. */
async function serverPayload(path: string): Promise<Payload> {
  const server = createRouter(routes, { defaultRoute: "home" });

  server.usePlugin(
    ssrDataPluginFactory({
      "users.list": () => () => "FROM-SERVER",
      "users.profile": () => () => "FROM-SERVER",
    }),
  );

  const state = await server.start(path);
  const payload = JSON.parse(serializeRouterState(state)) as Payload;

  server.stop();

  return payload;
}

/** A payload whose `context` is replaced, and nothing else. */
async function withContext(path: string, context: unknown): Promise<Payload> {
  return { ...(await serverPayload(path)), context };
}

let router: Router | undefined;

function clientRouter(
  loaders: DataLoaderFactoryMap,
  logger: Partial<LoggerConfig>,
): Router {
  router = createRouter(routes, { defaultRoute: "home", logger });
  router.usePlugin(ssrDataPluginFactory(loaders));

  return router;
}

const hydrate = (target: Router, payload: Payload): Promise<unknown> =>
  hydrateRouter(target, payload as unknown as { path: string });

function stopClient(): void {
  router?.stop();
  router = undefined;
}

/**
 * Each row hands the client a payload the plugin does not use, and names every
 * reason the warning must give, in the order it gives them.
 */
const MISSES: {
  readonly name: string;
  readonly route: string;
  readonly build: () => Promise<Payload>;
  readonly misses: readonly string[];
}[] = [
  {
    name: "the payload names another route",
    route: "users.list",
    build: async () => ({
      ...(await serverPayload("/users/42")),
      path: "/users/",
    }),
    misses: [MISS.route("users.profile")],
  },
  {
    // `hydrateRouter`'s object source is declared `{ path: string }`.
    name: "the payload names no route",
    route: "users.list",
    build: () => Promise.resolve({ path: "/users/" }),
    misses: [MISS.noRoute],
  },
  {
    name: "its params differ",
    route: "users.profile",
    build: async () => ({
      ...(await serverPayload("/users/42")),
      path: "/users/7",
    }),
    misses: [MISS.params],
  },
  {
    name: "its search differs",
    route: "users.profile",
    build: async () => ({
      ...(await serverPayload("/users/42?tab=1")),
      path: "/users/42?tab=9",
    }),
    misses: [MISS.search],
  },
  {
    name: "both channels differ",
    route: "users.profile",
    build: async () => ({
      ...(await serverPayload("/users/42?tab=1")),
      path: "/users/7?tab=9",
    }),
    misses: [MISS.params, MISS.search],
  },
  {
    name: "it carries no context",
    route: "users.profile",
    build: async () =>
      Object.fromEntries(
        Object.entries(await serverPayload("/users/42")).filter(
          ([key]) => key !== "context",
        ),
      ),
    misses: [MISS.context],
  },
  {
    name: "its context is null",
    route: "users.profile",
    build: () => withContext("/users/42", null),
    misses: [MISS.context],
  },
  {
    name: "its context is not an object",
    route: "users.profile",
    build: () => withContext("/users/42", "FROM-SERVER"),
    misses: [MISS.context],
  },
  {
    // What `excludeContext: ["data"]` ships, and what a server that ran no
    // loader for the route ships.
    name: "its context carries no data",
    route: "users.profile",
    build: () => withContext("/users/42", { ssrDataMode: "full" }),
    misses: [MISS.data],
  },
  {
    // ⚑ JSON drops an own `undefined`, so a loader that answered `undefined`
    // on the server ships no `data` at all.
    name: "the server's loader answered undefined",
    route: "users.profile",
    build: async () => {
      const server = createRouter(routes, { defaultRoute: "home" });

      server.usePlugin(
        ssrDataPluginFactory({ "users.profile": () => () => undefined }),
      );

      const state = await server.start("/users/42");
      const payload = JSON.parse(serializeRouterState(state)) as Payload;

      server.stop();

      return payload;
    },
    misses: [MISS.data],
  },
  {
    name: "its search differs and its context carries no data",
    route: "users.profile",
    build: async () => ({
      ...(await withContext("/users/42?tab=1", { ssrDataMode: "full" })),
      path: "/users/42?tab=9",
    }),
    misses: [MISS.search, MISS.data],
  },
];

describe("a hydration payload the plugin does not use is reported (#2911)", () => {
  afterEach(stopClient);

  it.each(MISSES)(
    "$name → one warning naming the route and every reason",
    async ({ route, build, misses }) => {
      const { logger, warnings } = recordingLogger();
      const target = clientRouter({ [route]: () => () => "FRESH" }, logger);

      await hydrate(target, await build());

      expect(warnings()).toStrictEqual([missWarning(route, misses)]);
    },
  );

  it("hands the payload's and the committed state's name, params and search with it", async () => {
    const { logger, callback } = recordingLogger();
    const target = clientRouter({ "users.list": () => () => "FRESH" }, logger);

    // Another route, so each of the six fields differs between the two sides.
    await hydrate(target, {
      ...(await serverPayload("/users/42?tab=1")),
      path: "/users/",
    });

    expect(callback).toHaveBeenCalledWith(
      "warn",
      PLUGIN_CONTEXT,
      missWarning("users.list", [MISS.route("users.profile")]),
      {
        payload: {
          name: "users.profile",
          params: { id: "42" },
          search: { tab: 1 },
        },
        committed: { name: "users.list", params: {}, search: {} },
      },
    );
  });

  it("warns before the loader runs, so a loader that hangs is explained", async () => {
    const events: string[] = [];
    const target = clientRouter(
      {
        "users.profile": () => () => {
          events.push("loader");

          return "FRESH";
        },
      },
      {
        level: "none",
        callbackIgnoresLevel: true,
        callback: (level, context) => {
          if (level === "warn" && context === PLUGIN_CONTEXT) {
            events.push("warn");
          }
        },
      },
    );

    await hydrate(target, {
      ...(await serverPayload("/users/42")),
      path: "/users/7",
    });

    expect(events).toStrictEqual(["warn", "loader"]);
  });

  it("goes through the router's logger, so the router's level silences it", async () => {
    const consoleWarn = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    const target = clientRouter(
      { "users.profile": () => () => "FRESH" },
      { level: "error-only" },
    );

    await hydrate(target, {
      ...(await serverPayload("/users/42")),
      path: "/users/7",
    });

    expect(consoleWarn).not.toHaveBeenCalled();
  });

  it("CONTROL — under the default level the console prints it under the plugin's context", async () => {
    const consoleWarn = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    const target = clientRouter({ "users.profile": () => () => "FRESH" }, {});

    await hydrate(target, {
      ...(await serverPayload("/users/42")),
      path: "/users/7",
    });

    expect(consoleWarn).toHaveBeenCalledExactlyOnceWith(
      `[${PLUGIN_CONTEXT}] ${missWarning("users.profile", [MISS.params])}`,
      expect.any(Object),
    );
  });
});

/** A payload whose four fields count their reads. */
function countingPayload(source: Payload): {
  readonly payload: Payload;
  readonly reads: Record<string, number>;
} {
  const reads: Record<string, number> = {
    name: 0,
    params: 0,
    search: 0,
    context: 0,
  };
  const payload: Payload = { path: source.path };

  for (const key of Object.keys(reads)) {
    Object.defineProperty(payload, key, {
      enumerable: true,
      get: () => {
        reads[key] += 1;

        return source[key];
      },
    });
  }

  return { payload, reads };
}

describe("the payload is read once, whatever the plugin does with it (#2911)", () => {
  afterEach(stopClient);

  // What decides reuse is what gets written and what gets reported, so an
  // accessor-backed payload cannot answer the three differently.
  it.each([
    ["used", "/users/42"],
    ["reported for its params", "/users/7"],
    ["reported for its route", "/users/"],
  ])("a payload that is %s has each field read once", async (_label, path) => {
    const { logger } = recordingLogger();
    const target = clientRouter(
      {
        "users.list": () => () => "FRESH",
        "users.profile": () => () => "FRESH",
      },
      logger,
    );
    const { payload, reads } = countingPayload({
      ...(await serverPayload("/users/42")),
      path,
    });

    await hydrate(target, payload);

    expect(reads).toStrictEqual({ name: 1, params: 1, search: 1, context: 1 });
  });
});

describe("nothing is reported when nothing is replaced (#2911)", () => {
  afterEach(stopClient);

  it("a payload that describes the committed state is used, silently", async () => {
    const { logger, warnings } = recordingLogger();
    const loader = vi.fn(() => "FRESH");
    const target = clientRouter({ "users.profile": () => loader }, logger);

    await hydrate(target, await serverPayload("/users/42?tab=1"));

    expect(loader).not.toHaveBeenCalled();
    expect(warnings()).toStrictEqual([]);
  });

  it("a start() without hydrateRouter runs the loader, silently", async () => {
    const { logger, warnings } = recordingLogger();
    const loader = vi.fn(() => "FRESH");
    const target = clientRouter({ "users.profile": () => loader }, logger);

    await target.start("/users/7");

    expect(loader).toHaveBeenCalledTimes(1);
    expect(warnings()).toStrictEqual([]);
  });

  it("a start() after the hydrating one runs the loader, silently", async () => {
    const { logger, warnings } = recordingLogger();
    const loader = vi.fn(() => "FRESH");
    const target = clientRouter({ "users.profile": () => loader }, logger);

    await hydrate(target, await serverPayload("/users/42"));
    target.stop();
    await target.start("/users/7");

    expect(loader).toHaveBeenCalledTimes(1);
    expect(warnings()).toStrictEqual([]);
  });

  it("a client-only route ignores the payload, silently", async () => {
    const { logger, warnings } = recordingLogger();
    const loader = vi.fn(() => "FRESH");
    const target = clientRouter(
      { "users.profile": { ssr: false, loader: () => loader } },
      logger,
    );

    await hydrate(target, {
      ...(await serverPayload("/users/42")),
      path: "/users/7",
    });

    expect(loader).not.toHaveBeenCalled();
    expect(warnings()).toStrictEqual([]);
  });

  it("an entry without a loader replaces nothing, silently", async () => {
    const { logger, warnings } = recordingLogger();
    const target = clientRouter({ "users.profile": { ssr: "full" } }, logger);

    await hydrate(target, {
      ...(await serverPayload("/users/42")),
      path: "/users/7",
    });

    expect(warnings()).toStrictEqual([]);
  });

  it("a route without an entry has no payload to use, silently", async () => {
    const { logger, warnings } = recordingLogger();
    const target = clientRouter(
      { "users.profile": () => () => "FRESH" },
      logger,
    );

    await hydrate(target, {
      ...(await serverPayload("/users/42")),
      path: "/about",
    });

    expect(warnings()).toStrictEqual([]);
  });
});
