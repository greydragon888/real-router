// packages/solid/tests/property/routerProvider.properties.ts

/**
 * Property-based tests for the `routeSelector` that `RouterProvider` puts in
 * `RouterContext`, read through the context as a consumer reads it.
 *
 * Invariants:
 * 1. A tracked read answers `router.isActiveRoute(name)` after every
 *    navigation, on a tree where forwards and defaults decide the answer
 *    (#2947).
 * 2. A computation reading a name re-runs once per flip of core's answer for
 *    it, and on no other navigation.
 * 3. `routeSelector("")` is false, tracked or not, before and after start, and
 *    core is not asked for it.
 */

import { fc, test } from "@fast-check/vitest";
import { createRouter, errorCodes } from "@real-router/core";
import {
  children,
  createComponent,
  createRenderEffect,
  createRoot,
  flush,
  useContext,
} from "solid-js";
import { describe, expect, vi } from "vitest";

import { RouterContext, RouterProvider } from "@real-router/solid";

import { NUM_RUNS } from "./helpers";

import type { Params, Route, Router } from "@real-router/core";
import type { RouterContextValue } from "@real-router/solid";

type RouteSelector = RouterContextValue["routeSelector"];

const ROUTES: Route[] = [
  { name: "home", path: "/", forwardTo: "dashboard" },
  {
    name: "dashboard",
    path: "/dashboard",
    children: [{ name: "stats", path: "/stats" }],
  },
  { name: "settings", path: "/settings" },
  {
    name: "users",
    path: "/users",
    forwardTo: "users.list",
    children: [
      { name: "list", path: "/list" },
      { name: "view", path: "/:id" },
    ],
  },
  { name: "landing", path: "/landing", forwardTo: () => "settings" },
  { name: "page", path: "/page/:id", defaultParams: { id: "1" } },
];

const LINK_NAMES = [
  "home",
  "dashboard",
  "dashboard.stats",
  "settings",
  "users",
  "users.list",
  "users.view",
  "landing",
  "page",
] as const;

const NAVIGATIONS: readonly { name: string; params: Params }[] = [
  { name: "home", params: {} },
  { name: "dashboard", params: {} },
  { name: "dashboard.stats", params: {} },
  { name: "settings", params: {} },
  { name: "users", params: {} },
  { name: "users.view", params: { id: "5" } },
  { name: "landing", params: {} },
  { name: "page", params: { id: "1" } },
  { name: "page", params: { id: "7" } },
];

const arbLinkNames = fc.uniqueArray(fc.constantFrom(...LINK_NAMES), {
  minLength: 1,
  maxLength: 3,
});

const arbNavigations = fc.array(fc.constantFrom(...NAVIGATIONS), {
  minLength: 1,
  maxLength: 10,
});

async function startedRouter(): Promise<Router> {
  const router = createRouter(ROUTES);

  await router.start("/settings");

  return router;
}

/**
 * Swallows only `SAME_STATES`, which a generated sequence hits by repeating the
 * page it is on; any other refusal means the fixture and the sequence disagree,
 * and is thrown rather than left to freeze the router.
 */
async function navigateAllowingSameState(
  router: Router,
  nav: (typeof NAVIGATIONS)[number],
): Promise<void> {
  try {
    await router.navigate(nav.name, nav.params);
  } catch (error) {
    if ((error as { code?: unknown }).code !== errorCodes.SAME_STATES) {
      throw error;
    }
  }
}

/**
 * Mounts a `RouterProvider` for `router` — no DOM: its tree is context
 * providers only — and runs `track` in one render effect per name inside it.
 * Returns the provider's `routeSelector`, for reads outside any effect.
 */
function mountProvider(
  router: Router,
  names: readonly string[],
  track: (routeSelector: RouteSelector, name: string) => void,
): { routeSelector: RouteSelector; dispose: () => void } {
  const holder: { context?: RouterContextValue | null } = {};

  const dispose = createRoot((disposeRoot) => {
    const view = createComponent(RouterProvider, {
      router,
      get children() {
        return createComponent(() => {
          const context = useContext(RouterContext);

          holder.context = context;

          for (const name of names) {
            createRenderEffect(
              () => {
                if (context) {
                  track(context.routeSelector, name);
                }
              },
              () => {},
            );
          }

          return null;
        }, {});
      },
    });

    // A provider makes its children when they are read, and a memo nobody reads
    // is disposed.
    createRenderEffect(
      children(() => view),
      () => {},
    );

    return disposeRoot;
  });

  flush();

  const { context } = holder;

  if (!context) {
    throw new Error("RouterContext was not provided");
  }

  return { routeSelector: context.routeSelector, dispose };
}

describe("routeSelector — Property Tests (Solid RouterProvider)", () => {
  test.prop([arbLinkNames, arbNavigations], { numRuns: NUM_RUNS.elevated })(
    "Invariants 1–2: a tracked read answers core after every navigation and re-runs on each flip only",
    async (names, navigations) => {
      const router = await startedRouter();
      const lastRead = new Map<string, boolean>();
      let runs = 0;

      const { dispose } = mountProvider(
        router,
        names,
        (routeSelector, name) => {
          runs++;
          lastRead.set(name, routeSelector(name));
        },
      );

      const answers = new Map(
        names.map((name) => [name, router.isActiveRoute(name)]),
      );
      let flips = 0;
      const stale: string[] = [];

      for (const nav of navigations) {
        await navigateAllowingSameState(router, nav);
        flush();

        for (const name of names) {
          const answer = router.isActiveRoute(name);

          if (answer !== answers.get(name)) {
            flips++;
            answers.set(name, answer);
          }
          if (lastRead.get(name) !== answer) {
            stale.push(`${name} on ${router.getState()?.path ?? "-"}`);
          }
        }
      }

      expect(stale).toStrictEqual([]);
      expect(runs).toBe(names.length + flips);

      dispose();
      router.stop();
    },
  );

  test.prop([arbNavigations], { numRuns: NUM_RUNS.standard })(
    'Invariant 3: routeSelector("") is false, tracked or not, before and after start, and core is not asked for it',
    async (navigations) => {
      const router = createRouter(ROUTES);
      const asked = vi.spyOn(router, "isActiveRoute");
      const reads: boolean[] = [];

      const { routeSelector, dispose } = mountProvider(
        router,
        [""],
        (select, name) => {
          reads.push(select(name));
        },
      );

      reads.push(routeSelector(""));

      await router.start("/settings");
      flush();

      for (const nav of navigations) {
        await navigateAllowingSameState(router, nav);
        flush();
        reads.push(routeSelector(""));
      }

      // Control: the spy sees the reads that do reach core.
      const control = routeSelector("settings");

      expect({
        reads: reads.length,
        lit: reads.filter(Boolean).length,
        askedForEmpty: asked.mock.calls.filter(([name]) => name === "").length,
        askedForControl: asked.mock.calls.some(([name]) => name === "settings"),
        control,
      }).toStrictEqual({
        // The effect's one run, the read before start, one per navigation.
        reads: navigations.length + 2,
        lit: 0,
        askedForEmpty: 0,
        askedForControl: true,
        control: router.isActiveRoute("settings"),
      });

      dispose();
      router.stop();
    },
  );
});
