import { createRouter } from "@real-router/core";
import { getPluginApi, getRoutesApi } from "@real-router/core/api";
import { describe, expect, it } from "vitest";

import { validationPlugin } from "@real-router/validation-plugin";

import type { Route, Router } from "@real-router/core";

/**
 * `replace()` judges its batch as the whole new table (#2562).
 *
 * `add` extends the registered table, so its batch is judged against it.
 * `replace` discards that table: judged against it, a batch that keeps a route
 * is refused as a duplicate, and a forward resolves against a route the batch
 * drops. The reference for every row is the same batch ADDED to an empty router
 * under the same root — the table `replace` produces, reached through the door
 * whose judgement is not in question.
 *
 * ⚑ **A cell pins all three verdicts, not only the replace one.** Without the
 * plugin, the reference and the replace verdict agree on every row below, so a
 * cell that compared only those two would pass on a plugin that never ran. The
 * refusal below that bare core does not make is what proves it ran.
 */

const ACCEPTED = "accepted";
const NEEDS_ID = `[router.addRoute] forwardTo target "target" requires params [id] that are not available in source route "x". Add them to its path, give them a value in its \`defaultParams\`, or return them from its \`decodeParams\`.`;
const LOSES_LANG = `[router] Path "~/x" of route "x" drops ':lang' (bound by "/:lang"): the route's URL would read back without the value. Repeat ':lang' in the path, or declare the route where nothing above it binds ':lang'.`;

interface Row {
  readonly what: string;
  /** The table `replace` swaps out. */
  readonly before: readonly Route[];
  readonly batch: readonly Route[];
  readonly rootPath?: string;
  /** The plugin's verdict, on `replace` and on the reference alike. */
  readonly plugin: string;
  /** Bare core's verdict on the same `replace`. */
  readonly bare: string;
}

const ROWS: readonly Row[] = [
  {
    what: "re-declares nothing the current table holds",
    before: [{ name: "home", path: "/" }],
    batch: [
      { name: "a", path: "/a" },
      { name: "b", path: "/b", forwardTo: "a" },
    ],
    plugin: ACCEPTED,
    bare: ACCEPTED,
  },
  {
    what: "re-declares every route it replaces (the HMR recipe)",
    before: [
      { name: "home", path: "/" },
      { name: "users", path: "/users" },
    ],
    batch: [
      { name: "home", path: "/" },
      { name: "users", path: "/users" },
    ],
    plugin: ACCEPTED,
    bare: ACCEPTED,
  },
  {
    what: "gives a current path to a new name",
    before: [{ name: "home", path: "/" }],
    batch: [{ name: "root", path: "/" }],
    plugin: ACCEPTED,
    bare: ACCEPTED,
  },
  {
    what: "re-declares a nested route",
    before: [
      {
        name: "users",
        path: "/users",
        children: [{ name: "view", path: "/:id" }],
      },
    ],
    batch: [
      {
        name: "users",
        path: "/users",
        children: [{ name: "view", path: "/:id" }],
      },
    ],
    plugin: ACCEPTED,
    bare: ACCEPTED,
  },
  {
    what: "forwards to a route it keeps",
    before: [
      { name: "home", path: "/" },
      { name: "target", path: "/target" },
    ],
    batch: [
      { name: "target", path: "/target" },
      { name: "x", path: "/x", forwardTo: "target" },
    ],
    plugin: ACCEPTED,
    bare: ACCEPTED,
  },
  {
    what: "keeps a forward target and drops the param it had",
    before: [
      { name: "home", path: "/" },
      { name: "target", path: "/target/:id" },
    ],
    batch: [
      { name: "target", path: "/target" },
      { name: "x", path: "/x", forwardTo: "target" },
    ],
    plugin: ACCEPTED,
    bare: ACCEPTED,
  },
  {
    what: "reverses a forward the current table holds",
    before: [
      { name: "a", path: "/a", forwardTo: "b" },
      { name: "b", path: "/b" },
    ],
    batch: [
      { name: "a", path: "/a" },
      { name: "b", path: "/b", forwardTo: "a" },
    ],
    plugin: ACCEPTED,
    bare: ACCEPTED,
  },
  {
    what: "forwards to a route it drops",
    before: [
      { name: "home", path: "/" },
      { name: "target", path: "/target" },
    ],
    batch: [{ name: "x", path: "/x", forwardTo: "target" }],
    plugin: `[router] forwardTo target "target" does not exist for route "x"`,
    bare: `[router] forwardTo target "target" does not exist for route "x"`,
  },
  {
    what: "forwards to a nested route it drops",
    before: [
      {
        name: "users",
        path: "/users",
        children: [{ name: "view", path: "/:id" }],
      },
    ],
    batch: [{ name: "x", path: "/x/:id", forwardTo: "users.view" }],
    plugin: `[router] forwardTo target "users.view" does not exist for route "x"`,
    bare: `[router] forwardTo target "users.view" does not exist for route "x"`,
  },
  {
    what: "keeps a forward target and gives it a param the source lacks",
    before: [
      { name: "home", path: "/" },
      { name: "target", path: "/target" },
    ],
    batch: [
      { name: "target", path: "/target/:id" },
      { name: "x", path: "/x", forwardTo: "target" },
    ],
    // Core's refusal (#2572): the plugin asks nothing about the params.
    plugin: NEEDS_ID,
    bare: NEEDS_ID,
  },
  {
    // The root survives `replace`, so an absolute path still leaves it. Core
    // refuses the loss (#2570), and the plugin has no copy of that check.
    what: "loses the root's param through an absolute path",
    before: [{ name: "home", path: "/" }],
    batch: [{ name: "x", path: "~x" }],
    rootPath: "/:lang",
    plugin: LOSES_LANG,
    bare: LOSES_LANG,
  },
  {
    what: "repeats the root's param in an absolute path",
    before: [{ name: "home", path: "/" }],
    batch: [{ name: "x", path: "~x/:lang" }],
    rootPath: "/:lang",
    plugin: ACCEPTED,
    bare: ACCEPTED,
  },
  {
    what: "duplicates a name inside itself",
    before: [{ name: "home", path: "/" }],
    batch: [
      { name: "a", path: "/a" },
      { name: "a", path: "/b" },
    ],
    plugin: `[router.addRoute] Duplicate route "a" in batch`,
    bare: `[router.addRoute] Duplicate route "a" in batch`,
  },
  {
    what: "declares a defaultParams that is not an object",
    before: [{ name: "home", path: "/" }],
    batch: [{ name: "x", path: "/x", defaultParams: [] as never }],
    plugin: `[router.addRoute] defaultParams must be an object for route "x", got array[0]`,
    bare: ACCEPTED,
  },
];

function verdict(run: () => void): string {
  try {
    run();

    return ACCEPTED;
  } catch (error) {
    return (error as Error).message;
  }
}

function routerOver(
  routes: readonly Route[],
  withPlugin: boolean,
  rootPath: string | undefined,
): Router {
  const router = createRouter([...routes]);

  if (rootPath !== undefined) {
    getPluginApi(router).setRootPath(rootPath);
  }

  if (withPlugin) {
    router.usePlugin(validationPlugin());
  }

  return router;
}

describe("replace() judges its batch as the whole new table (#2562)", () => {
  it.each(ROWS)(
    "a batch that $what: replace answers as add answers into an empty router",
    ({ before, batch, rootPath, plugin, bare }) => {
      const replaced = verdict(() => {
        getRoutesApi(routerOver(before, true, rootPath)).replace([...batch]);
      });
      const reference = verdict(() => {
        getRoutesApi(routerOver([], true, rootPath)).add([...batch]);
      });
      const bareReplaced = verdict(() => {
        getRoutesApi(routerOver(before, false, rootPath)).replace([...batch]);
      });

      expect({ replaced, reference, bareReplaced }).toStrictEqual({
        replaced: plugin,
        reference: plugin,
        bareReplaced: bare,
      });
    },
  );
});

/**
 * WHEN a batch door reads the table it judges against.
 *
 * ⚑ The plugin's check runs application code before that: it reads a route
 * function's `constructor` to tell an async one apart, so a getter of the
 * application's own runs inside the check. Core judges the batch after the
 * check, so what it reads — the root path and the routes — is what that code
 * left.
 */
describe("a batch door reads the table when it judges the batch (#2562)", () => {
  /** A codec that runs `act` when the check reads what kind of function it is. */
  const codecRunning = (act: () => void): NonNullable<Route["decodeParams"]> =>
    Object.defineProperty((channels) => channels, "constructor", {
      get() {
        act();

        return Function;
      },
    });

  const DOORS = [
    {
      door: "replace",
      run: (router: Router, batch: Route[]) => {
        getRoutesApi(router).replace(batch);
      },
    },
    {
      door: "add",
      run: (router: Router, batch: Route[]) => {
        getRoutesApi(router).add(batch);
      },
    },
  ] as const;

  it.each(DOORS)(
    "$door reads a root set by the batch's own function during the check",
    ({ run }) => {
      const router = routerOver([{ name: "home", path: "/" }], true, undefined);
      const decodeParams = codecRunning(() => {
        getPluginApi(router).setRootPath("/:lang");
      });

      expect(
        verdict(() => {
          run(router, [{ name: "x", path: "~x", decodeParams }]);
        }),
      ).toBe(LOSES_LANG);
    },
  );

  it("add reads a route added by the batch's own function during the check", () => {
    const router = routerOver([{ name: "home", path: "/" }], true, undefined);
    const routes = getRoutesApi(router);
    const decodeParams = codecRunning(() => {
      if (!routes.has("taken")) {
        routes.add({ name: "taken", path: "/x" });
      }
    });

    expect(
      verdict(() => {
        routes.add({ name: "x", path: "/x", decodeParams });
      }),
    ).toBe(
      `[router] Duplicate route path: routes "taken" and "x" resolve to the same URL, and only one of them would open. Give them distinct paths.`,
    );
  });
});
