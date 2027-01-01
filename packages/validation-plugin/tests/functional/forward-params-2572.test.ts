import { createRouter } from "@real-router/core";
import { getRoutesApi } from "@real-router/core/api";
import { describe, expect, it } from "vitest";

import { validationPlugin } from "@real-router/validation-plugin";

import type { Route, Router } from "@real-router/core";

/**
 * Whether a navigation can follow a static `forwardTo` is core's question, and
 * the plugin adds no answer of its own (#2572): every door answers with the
 * plugin installed as it answers without it.
 *
 * ⚑ A cell pins both verdicts to the one core owes, so a row that stops reaching
 * core's rule fails instead of comparing two acceptances.
 */
interface Row {
  readonly what: string;
  /** The entered route first; the routes after it are a table of their own. */
  readonly routes: readonly [Route, ...Route[]];
  /** What core's refusal says past the door it names. */
  readonly refused?: string;
}

const ACCEPTED = "accepted";

const ROWS: readonly Row[] = [
  {
    what: "whose target fills the param by default",
    routes: [
      { name: "s", path: "/s", forwardTo: "t" },
      { name: "t", path: "/t/:id", defaultParams: { id: "7" } },
    ],
  },
  {
    what: "whose source fills the param by default",
    routes: [
      { name: "s", path: "/s", forwardTo: "t", defaultParams: { id: "7" } },
      { name: "t", path: "/t/:id" },
    ],
  },
  {
    what: "that passes a route with a param the end does not need",
    routes: [
      { name: "s", path: "/s", forwardTo: "m" },
      { name: "m", path: "/m/:id", forwardTo: "t" },
      { name: "t", path: "/t" },
    ],
  },
  {
    what: "that passes a route whose callback names the end",
    routes: [
      { name: "s", path: "/s", forwardTo: "m" },
      { name: "m", path: "/m/:id", forwardTo: () => "t" },
      { name: "t", path: "/t" },
    ],
  },
  {
    what: "whose source renames the param in its decoder",
    routes: [
      {
        name: "s",
        path: "/s/:user",
        forwardTo: "t",
        decodeParams: ({ params, search }) => ({
          params: { id: params.user },
          search,
        }),
      },
      { name: "t", path: "/t/:id" },
    ],
  },
  {
    what: "whose target nothing gives the param",
    routes: [
      { name: "s", path: "/s", forwardTo: "t" },
      { name: "t", path: "/t/:id" },
    ],
    refused:
      'forwardTo target "t" requires params [id] that are not available in source route "s".',
  },
  {
    what: "whose target takes the param of the source's path in its query",
    routes: [
      { name: "s", path: "/s/:id", forwardTo: "t" },
      { name: "t", path: "/t?id" },
    ],
    refused:
      'Route "t" declares `id` as a query param, but it was given in the URL of route "s"',
  },
];

interface Door {
  readonly door: string;
  /** The door the refusal names. */
  readonly names: string;
  readonly act: (
    routes: Row["routes"],
    routerOver: (held: readonly Route[]) => Router,
  ) => void;
}

const DOORS: readonly Door[] = [
  {
    door: "usePlugin after createRouter",
    names: "addRoute",
    act: (routes, routerOver) => {
      routerOver(routes);
    },
  },
  {
    door: "add, the whole chain in the batch",
    names: "addRoute",
    act: (routes, routerOver) => {
      getRoutesApi(routerOver([])).add([...routes]);
    },
  },
  {
    door: "add, the rest of the chain in the table",
    names: "addRoute",
    act: ([entered, ...rest], routerOver) => {
      getRoutesApi(routerOver(rest)).add(entered);
    },
  },
  {
    door: "replace",
    names: "addRoute",
    act: (routes, routerOver) => {
      getRoutesApi(routerOver([{ name: "old", path: "/old" }])).replace([
        ...routes,
      ]);
    },
  },
  {
    door: "update",
    names: "updateRoute",
    act: ([{ name, path, ...patch }, ...rest], routerOver) => {
      getRoutesApi(routerOver([{ name, path }, ...rest])).update(name, patch);
    },
  },
];

function verdict(
  { act }: Door,
  routes: Row["routes"],
  withPlugin: boolean,
): string {
  const routerOver = (held: readonly Route[]): Router => {
    const router = createRouter([...held]);

    if (withPlugin) {
      router.usePlugin(validationPlugin());
    }

    return router;
  };

  try {
    act(routes, routerOver);

    return ACCEPTED;
  } catch (error) {
    return (error as Error).message;
  }
}

describe("the plugin leaves a forward's params to core (#2572)", () => {
  describe.each(DOORS)("$door", (door) => {
    it.each(ROWS)("judges a forward $what as core does", (row) => {
      const plugin = verdict(door, row.routes, true);

      expect(plugin).toBe(verdict(door, row.routes, false));
      expect(plugin.startsWith(`[router.${door.names}] ${row.refused}`)).toBe(
        row.refused !== undefined,
      );
      expect(plugin === ACCEPTED).toBe(row.refused === undefined);
    });
  });
});
