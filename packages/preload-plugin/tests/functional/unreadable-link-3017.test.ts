import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import { hashPluginFactory } from "@real-router/hash-plugin";
import { navigationPluginFactory } from "@real-router/navigation-plugin";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { preloadPluginFactory } from "@real-router/preload-plugin";

import { MockNavigation } from "../../../navigation-plugin/tests/helpers/mockNavigation";
import { createMockNavigationBrowser } from "../../../navigation-plugin/tests/helpers/testUtils";
import {
  createAnchor,
  fireMouseOver,
  fireTouchStart,
  waitForTimer,
} from "../helpers/testUtils";

import type { PluginFactory, Route, Router } from "@real-router/core";

/**
 * What a hover or a touch does with a link under each URL plugin (#3017). The
 * plugin turns the link's URL into a path with `urlToPath` and reads it with
 * `api.readPath`: a link whose reading a callback of its route refuses preloads
 * nothing, leaves no window error and one line with what the callback threw; a
 * link the application does not print preloads nothing and leaves no line.
 */

const ORIGIN = globalThis.location.origin;

/** Each URL plugin, and the URL it prints for a router path. */
const URL_PLUGINS = [
  { name: "browser-plugin", factory: browserPluginFactory, prefix: "" },
  { name: "hash-plugin", factory: hashPluginFactory, prefix: "/#" },
  {
    name: "navigation-plugin",
    factory: (options: { base?: string } = {}): PluginFactory =>
      navigationPluginFactory(
        options,
        createMockNavigationBrowser(new MockNavigation(`${ORIGIN}/`)),
      ),
    prefix: "",
  },
] as const;

const GESTURES = [
  { gesture: "hover", fire: fireMouseOver },
  { gesture: "touch", fire: fireTouchStart },
] as const;

const REFUSED = new Error("the callback refused");

const refuse = (): never => {
  throw REFUSED;
};

/** A callback of the application that refuses the link to `/item/bad`. */
const CALLBACKS: readonly {
  readonly callback: string;
  readonly route?: Partial<Route>;
  readonly setup?: (router: Router) => void;
}[] = [
  {
    callback: "decodeParams",
    route: {
      decodeParams: (channels) =>
        channels.params.id === "bad" ? refuse() : channels,
    },
  },
  {
    callback: "encodeParams",
    route: {
      encodeParams: (channels) =>
        channels.params.id === "bad" ? refuse() : channels,
    },
  },
  {
    callback: "forwardTo",
    route: {
      forwardTo: (_getDependency, params) =>
        params.id === "bad" ? refuse() : "target",
    },
  },
  {
    callback: "a forwardState interceptor",
    setup: (router) => {
      getPluginApi(router).addInterceptor(
        "forwardState",
        (next, name, params, search) =>
          params.id === "bad" ? refuse() : next(name, params, search),
      );
    },
  },
];

describe("preload-plugin — a link the router cannot read (#3017)", () => {
  let router: Router | undefined;
  let lines: unknown[][];
  let windowErrors: unknown[];
  const preloaded = vi.fn(() => Promise.resolve());

  const onWindowError = (event: ErrorEvent): void => {
    event.preventDefault();
    windowErrors.push(event.error);
  };

  /** A started router whose `item` and `target` routes preload. */
  const started = async (
    urlPlugin: PluginFactory | undefined,
    options: {
      readonly route?: Partial<Route>;
      readonly allowNotFound?: boolean;
      readonly setup?: ((router: Router) => void) | undefined;
    } = {},
  ): Promise<Router> => {
    const preload = () => preloaded;

    router = createRouter(
      [
        { name: "home", path: "/" },
        { name: "item", path: "/item/:id", preload, ...options.route },
        { name: "target", path: "/target/:id", preload },
      ],
      {
        allowNotFound: options.allowNotFound ?? false,
        logger: {
          level: "none",
          callbackIgnoresLevel: true,
          callback: (...line) => {
            lines.push(line);
          },
        },
      },
    );

    if (urlPlugin) {
      router.usePlugin(urlPlugin);
    }

    options.setup?.(router);
    router.usePlugin(preloadPluginFactory({ networkAware: false }));
    await router.start("/");

    return router;
  };

  /** What `fire` on a link to `href` leaves behind. */
  const point = async (
    fire: (anchor: HTMLAnchorElement) => void,
    href: string,
  ): Promise<Record<string, unknown>> => {
    const anchor = createAnchor(href);

    fire(anchor);
    await waitForTimer(200);

    return {
      preloads: preloaded.mock.calls.length,
      cached: router?.getPreloadedState?.(anchor.href)?.name,
      lines,
      windowErrors,
    };
  };

  const NOTHING = {
    preloads: 0,
    cached: undefined,
    lines: [],
    windowErrors: [],
  };

  beforeEach(() => {
    vi.useFakeTimers();
    history.replaceState(null, "", "/");
    lines = [];
    windowErrors = [];
    preloaded.mockClear();
    globalThis.addEventListener("error", onWindowError);
  });

  afterEach(() => {
    globalThis.removeEventListener("error", onWindowError);
    router?.dispose();
    router = undefined;
    document.body.innerHTML = "";
    vi.useRealTimers();
  });

  describe.each(URL_PLUGINS)("under $name", ({ factory, prefix }) => {
    describe.each(GESTURES)("$gesture", ({ fire }) => {
      it.each(CALLBACKS)(
        "$callback refuses it: no preload, no window error, one line with the error",
        async ({ route = {}, setup }) => {
          await started(factory(), { route, setup });

          const href = `${prefix}/item/bad`;

          await expect(point(fire, href)).resolves.toStrictEqual({
            ...NOTHING,
            lines: [
              [
                "warn",
                "preload-plugin",
                `The link "${ORIGIN}${href}" cannot be read, so it is not preloaded`,
                REFUSED,
              ],
            ],
          });
          expect(lines[0][3]).toBe(REFUSED);
        },
      );

      it.each(CALLBACKS)(
        "CONTROL — a link $callback reads is preloaded",
        async ({ route = {}, setup }) => {
          await started(factory(), { route, setup });

          await expect(
            point(fire, `${prefix}/item/good`),
          ).resolves.toStrictEqual({
            ...NOTHING,
            preloads: 1,
            cached: route.forwardTo ? "target" : "item",
          });
        },
      );

      it.each([true, false])(
        "a link no route matches is not preloaded, under allowNotFound: %s",
        async (allowNotFound) => {
          await started(factory(), { allowNotFound });

          await expect(point(fire, `${prefix}/nowhere`)).resolves.toStrictEqual(
            NOTHING,
          );
        },
      );

      it("a link to another origin is not preloaded", async () => {
        await started(factory());

        await expect(
          point(fire, `https://other.example${prefix}/item/good`),
        ).resolves.toStrictEqual(NOTHING);
      });
    });
  });

  it.each([URL_PLUGINS[0], URL_PLUGINS[2]])(
    "under $name, a link outside `base` is not preloaded, and one inside it is",
    async ({ factory }) => {
      await started(factory({ base: "/app" }));

      await expect(point(fireMouseOver, "/item/good")).resolves.toStrictEqual(
        NOTHING,
      );
      await expect(
        point(fireMouseOver, "/app/item/good"),
      ).resolves.toStrictEqual({ ...NOTHING, preloads: 1, cached: "item" });
    },
  );

  it("under hash-plugin, a link without a fragment is not preloaded", async () => {
    await started(hashPluginFactory());

    await expect(point(fireMouseOver, "/item/good")).resolves.toStrictEqual(
      NOTHING,
    );
  });

  it("a second hover before the pointer leaves the link repeats no line", async () => {
    await started(browserPluginFactory(), CALLBACKS[0]);

    const anchor = createAnchor("/item/bad");

    fireMouseOver(anchor);
    fireMouseOver(anchor);

    expect(lines).toHaveLength(1);
  });

  describe("a URL plugin without `urlToPath`", () => {
    /** A plugin that adds `matchUrl` alone, as one of an earlier release does. */
    const matchUrlOnly: PluginFactory = (client) => {
      const api = getPluginApi(client);

      return {
        teardown: api.extendRouter({
          matchUrl: (url: string) => api.matchPath(new URL(url).pathname),
        }),
      };
    };

    it("is named once, at the start, and no link is preloaded", async () => {
      await started(matchUrlOnly);

      await expect(point(fireMouseOver, "/item/good")).resolves.toStrictEqual({
        ...NOTHING,
        lines: [
          [
            "warn",
            "preload-plugin",
            "The URL plugin of this router adds no `urlToPath`, so no link is preloaded",
          ],
        ],
      });
    });

    it("CONTROL — a router with no URL plugin gets no line", async () => {
      await started(undefined);

      await expect(point(fireMouseOver, "/item/good")).resolves.toStrictEqual(
        NOTHING,
      );
    });
  });

  // The `href` of an SVG link is an object.
  it.each(GESTURES)(
    "a link inside an SVG image preloads nothing on $gesture, and leaves no window error",
    async ({ fire }) => {
      await started(browserPluginFactory());

      const link = document.createElementNS("http://www.w3.org/2000/svg", "a");

      link.setAttribute("href", "/item/good");
      document.body.append(link);
      fire(link);
      await waitForTimer(200);

      expect(preloaded).not.toHaveBeenCalled();
      expect(windowErrors).toStrictEqual([]);
      expect(lines).toStrictEqual([]);
    },
  );
});
