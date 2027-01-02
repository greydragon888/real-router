import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import { describe, expect, it } from "vitest";

import { persistentParamsPluginFactory } from "@real-router/persistent-params-plugin";

import type { Route } from "@real-router/core";

/**
 * The plugin declares its keys on the root path, which makes each of them a
 * query param of every route. A table that carries such a key in its path
 * channel is one core refuses there (#2572), and the installation fails with the
 * plugin's own error and core's refusal as the `cause`. The routes and the root
 * path stay as they were: core refuses a root path before it changes anything.
 */
const REFUSED: readonly {
  readonly label: string;
  readonly routes: Route[];
  /** What core's refusal opens with. */
  readonly says: string;
  /** A URL of the table, and the page it opens without the plugin. */
  readonly url: string;
  readonly opens: string;
}[] = [
  {
    label: "a route holds the key in its `defaultParams`",
    routes: [{ name: "home", path: "/", defaultParams: { lang: "en" } }],
    says: '[router.setRootPath] Route "home" declares `lang` as a query param, but it was given in this route\'s `defaultParams`',
    url: "/",
    opens: "/",
  },
  {
    label: "a route forwards a path param of that name",
    routes: [
      { name: "old", path: "/old/:lang", forwardTo: "page" },
      { name: "page", path: "/page" },
    ],
    says: '[router.setRootPath] Route "page" declares `lang` as a query param, but it was given in the URL of route "old"',
    url: "/old/en",
    opens: "/page",
  },
];

/** The error `register` throws; an installation that passes fails the cell. */
function refusalOf(register: () => unknown): Error {
  try {
    register();
  } catch (error) {
    return error as Error;
  }

  throw new Error("the installation was accepted");
}

describe("a key the table carries in its path channel fails the installation (#2572)", () => {
  it.each(REFUSED)("when $label", async ({ routes, says, url, opens }) => {
    const router = createRouter(routes);
    const { cause, message } = refusalOf(() =>
      router.usePlugin(persistentParamsPluginFactory({ lang: "en" })),
    );

    expect(cause).toBeInstanceOf(TypeError);

    const refusal = (cause as Error).message;

    expect(refusal.startsWith(says)).toBe(true);
    expect(message).toBe(
      `[@real-router/persistent-params-plugin] Failed to initialize: ${refusal}`,
    );

    const api = getPluginApi(router);
    const reached = routes.at(-1)?.name ?? "";

    // The route the key reaches in the path channel does not declare it.
    expect(api.getDeclaredQueryNames(reached)).toStrictEqual([]);

    await expect(router.start(url)).resolves.toMatchObject({ path: opens });

    // Nothing of the plugin is left to declare the key on the next root path,
    // which core would refuse as well.
    expect(api.setRootPath("/app")).toBe(true);

    router.dispose();
  });
});
