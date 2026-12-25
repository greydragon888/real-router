// @vitest-environment jsdom
import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter } from "@real-router/core";
import { getLifecycleApi } from "@real-router/core/api";
import { navigationPluginFactory } from "@real-router/navigation-plugin";
import { afterEach, describe, expect, it } from "vitest";

import { hydrateRouter } from "@real-router/ssr-utils";

import { MockNavigation } from "../../../navigation-plugin/tests/helpers/mockNavigation";
import { createMockNavigationBrowser } from "../../../navigation-plugin/tests/helpers/testUtils";

import type { PluginFactory, Route, Router } from "@real-router/core";

/**
 * An address the client cannot read — a page a static host served for it, or
 * one cached before the route's codec changed — is named once, by the step
 * (#3017): `completeHydration()` rejects with what the callback threw, core
 * writes its line and `onTransitionError` gets the same object. It is named
 * also when a navigation of the application, such as a redirect to sign in,
 * took the router off the server's state before the step, and the router stays
 * where that navigation left it.
 */

const REFUSED = new Error("decodeParams refused");

const ROUTES: Route[] = [
  { name: "home", path: "/" },
  { name: "login", path: "/login" },
  {
    name: "item",
    path: "/item/:id",
    decodeParams: (channels) => {
      if (channels.params.id === "bad") {
        throw REFUSED;
      }

      return channels;
    },
  },
];

const HOME = { name: "home", params: {}, search: {}, path: "/", context: {} };

/** A payload whose own path the client cannot read. */
const UNREADABLE = {
  ...HOME,
  name: "item",
  params: { id: "bad" },
  path: "/item/bad",
};

const URL_PLUGINS = [
  { name: "browser-plugin", factory: () => browserPluginFactory() },
  {
    name: "navigation-plugin",
    factory: (opened: string) =>
      navigationPluginFactory(
        {},
        createMockNavigationBrowser(
          new MockNavigation(`${location.origin}${opened}`),
        ),
      ),
  },
] as const;

const UNEXPECTED = [
  "error",
  "router",
  "Unexpected navigation error",
  REFUSED,
] as const;

let router: Router | undefined;

interface Client {
  readonly router: Router;
  readonly lines: unknown[][];
  readonly failures: unknown[];
}

/** A client opened at `opened`, before its hydration. */
function clientAt(
  factory: (opened: string) => PluginFactory,
  opened: string,
  allowNotFound = true,
): Client {
  const lines: unknown[][] = [];
  const failures: unknown[] = [];

  history.replaceState(null, "", opened);
  router = createRouter(ROUTES, {
    allowNotFound,
    logger: {
      level: "none",
      callbackIgnoresLevel: true,
      callback: (...line) => {
        lines.push(line);
      },
    },
  });
  router.usePlugin(factory(opened), () => ({
    onTransitionError: (_toState, _fromState, error) => {
      failures.push(error);
    },
  }));

  return { router, lines, failures };
}

/** What the step's promise settles with. */
const step = async (client: Router): Promise<unknown> =>
  (client.completeHydration?.() ?? Promise.resolve("no step")).then(
    (value: unknown) => value ?? "resolved",
    (error: unknown) => error,
  );

describe("completeHydration() at an address the client cannot read (#3017)", () => {
  afterEach(() => {
    router?.dispose();
    router = undefined;
    history.replaceState(null, "", "/");
  });

  describe.each(URL_PLUGINS)("under $name", ({ factory }) => {
    it("the step names it, and the router stays on the server's page", async () => {
      const client = clientAt(factory, "/item/bad");

      await hydrateRouter(client.router, HOME);

      expect(client.lines).toStrictEqual([]);
      await expect(step(client.router)).resolves.toBe(REFUSED);
      expect(client.lines).toStrictEqual([UNEXPECTED]);
      expect(client.failures).toHaveLength(1);
      expect(client.failures[0]).toBe(REFUSED);
      expect(client.router.getState()?.path).toBe("/");
    });

    it("the step names it after the application has left for another page, and the router stays there", async () => {
      const client = clientAt(factory, "/item/bad");

      await hydrateRouter(client.router, HOME);
      await client.router.navigate("login");

      expect(client.lines).toStrictEqual([]);
      await expect(step(client.router)).resolves.toBe(REFUSED);
      expect(client.lines).toStrictEqual([UNEXPECTED]);
      expect(client.failures).toHaveLength(1);
      expect(client.failures[0]).toBe(REFUSED);
      expect(client.router.getState()?.path).toBe("/login");
      expect(client.router.completeHydration).toBeUndefined();
    });

    it("the step names it after waiting for the application's navigation", async () => {
      const client = clientAt(factory, "/item/bad");
      let allow = (): void => undefined;

      getLifecycleApi(client.router).addActivateGuard(
        "login",
        () => () =>
          new Promise<boolean>((resolve) => {
            allow = () => {
              resolve(true);
            };
          }),
      );
      await hydrateRouter(client.router, HOME);

      const left = client.router.navigate("login");
      const taken = step(client.router);

      await Promise.resolve();
      allow();
      await left;

      await expect(taken).resolves.toBe(REFUSED);
      expect(client.lines).toStrictEqual([UNEXPECTED]);
      expect(client.router.getState()?.path).toBe("/login");
    });

    it("naming it cancels no navigation of the application that runs", async () => {
      const client = clientAt(factory, "/item/bad");
      let allow = (): void => undefined;

      getLifecycleApi(client.router).addActivateGuard(
        "item",
        () => () =>
          new Promise<boolean>((resolve) => {
            allow = () => {
              resolve(true);
            };
          }),
      );
      await hydrateRouter(client.router, HOME);
      await client.router.navigate("login");

      const next = client.router.navigate("item", { id: "good" });

      await expect(step(client.router)).resolves.toBe(REFUSED);

      allow();

      await expect(next).resolves.toMatchObject({ path: "/item/good" });
      expect(client.lines).toStrictEqual([UNEXPECTED]);
      expect(client.router.getState()?.path).toBe("/item/good");
    });

    it("CONTROL — an address the client reads leaves no line, and the step moves there", async () => {
      const client = clientAt(factory, "/item/good");

      await hydrateRouter(client.router, HOME);

      await expect(step(client.router)).resolves.toBe("resolved");
      expect(client.lines).toStrictEqual([]);
      expect(client.failures).toStrictEqual([]);
      expect(client.router.getState()?.path).toBe("/item/good");
    });

    it("CONTROL — an address the client reads leaves no line once the application has left", async () => {
      const client = clientAt(factory, "/item/good");

      await hydrateRouter(client.router, HOME);
      await client.router.navigate("login");

      await expect(step(client.router)).resolves.toBe("resolved");
      expect(client.lines).toStrictEqual([]);
      expect(client.failures).toStrictEqual([]);
      expect(client.router.getState()?.path).toBe("/login");
    });

    it("CONTROL — a navigation of the application that supersedes the step's ends it, at an address the client reads", async () => {
      const client = clientAt(factory, "/item/good");
      let entered = (): void => undefined;
      const entering = new Promise<void>((resolve) => {
        entered = resolve;
      });

      getLifecycleApi(client.router).addActivateGuard("item", () => () => {
        entered();

        return new Promise<boolean>(() => undefined);
      });
      await hydrateRouter(client.router, HOME);

      const taken = step(client.router);

      await entering;
      await client.router.navigate("login");

      await expect(taken).resolves.toBe("resolved");
      // Core's own word on the superseded navigation, and none of the step's.
      expect(client.lines).toStrictEqual([
        [
          "warn",
          "router",
          expect.stringMatching(/^Concurrent navigation detected/),
        ],
      ]);
      expect(client.failures).toStrictEqual([]);
      expect(client.router.getState()?.path).toBe("/login");
    });

    it("an address no route matches is no error: a line only while the router stays on the server's page", async () => {
      const stays = clientAt(factory, "/nowhere", false);

      await hydrateRouter(stays.router, HOME);

      await expect(step(stays.router)).resolves.toMatchObject({
        code: "ROUTE_NOT_FOUND",
      });
      expect(stays.lines).toStrictEqual([
        [
          "warn",
          "ssr-utils",
          "completeHydration: the router stays on the page the server rendered",
          expect.objectContaining({ code: "ROUTE_NOT_FOUND" }),
        ],
      ]);

      stays.router.dispose();

      const left = clientAt(factory, "/nowhere", false);

      await hydrateRouter(left.router, HOME);
      await left.router.navigate("login");

      await expect(step(left.router)).resolves.toBe("resolved");
      expect(left.lines).toStrictEqual([]);
      expect(left.failures).toStrictEqual([]);
    });

    it.each([
      ["the address too", "/item/bad"],
      ["not the address", "/item/good"],
    ])(
      "a payload whose path cannot be read rejects the hydration with the same object: %s",
      async (_what, opened) => {
        const client = clientAt(factory, opened);

        await expect(hydrateRouter(client.router, UNREADABLE)).rejects.toBe(
          REFUSED,
        );
      },
    );
  });

  // The hold and its member live until the start's refusal, so a listener of
  // that refusal is what sees whether they were taken.
  it.each([
    ["is the payload's: no step is added", "/nowhere", "undefined"],
    ["is another one: the step is added", "/elsewhere", "function"],
  ])(
    "a page no route matches, whose address %s",
    async (_what, opened, member) => {
      const client = clientAt(() => browserPluginFactory(), opened, false);
      const seen: string[] = [];

      client.router.usePlugin((router) => ({
        onTransitionError: () => {
          seen.push(typeof router.completeHydration);
        },
      }));

      await expect(
        hydrateRouter(client.router, { ...HOME, path: "/nowhere" }),
      ).rejects.toMatchObject({ code: "ROUTE_NOT_FOUND" });

      expect(seen).toStrictEqual([member]);
    },
  );

  it("a router stopped before the step runs reads no address", async () => {
    const client = clientAt(() => browserPluginFactory(), "/item/bad");

    await hydrateRouter(client.router, HOME);

    const taken = step(client.router);

    client.router.stop();

    await expect(taken).resolves.toBe("resolved");
    expect(client.lines).toStrictEqual([]);
  });

  // A sign-out that starts the router again while a slow guard holds the step.
  it("a router started again after a stop reads no address either", async () => {
    const client = clientAt(() => browserPluginFactory(), "/item/bad");

    getLifecycleApi(client.router).addActivateGuard(
      "login",
      () => () => new Promise<boolean>(() => undefined),
    );
    await hydrateRouter(client.router, HOME);
    client.router.navigate("login").catch(() => undefined);

    const taken = step(client.router);

    await Promise.resolve();
    client.router.stop();
    await client.router.start("/item/good");

    await expect(taken).resolves.toBe("resolved");
    expect(client.lines).toStrictEqual([]);
    expect(client.failures).toStrictEqual([]);
    expect(client.router.getState()?.path).toBe("/item/good");
  });
});
