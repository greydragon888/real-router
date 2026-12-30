import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter, getNavigator, RouterError } from "@real-router/core";
import { createRouteSource } from "@real-router/sources";
import { render } from "@testing-library/svelte";

import type { Router, State } from "@real-router/core";

/** What a fallback shows for an error: a `RouterError`'s code, another error's name. */
export const labelOf = (error: RouterError | Error): string =>
  error instanceof RouterError ? error.code : error.name;

export const createTestRouter = (): Router => {
  const router = createRouter([]);

  router.usePlugin(browserPluginFactory());

  return router;
};

export function createTestRouterWithADefaultRouter(): Router {
  const routes = [
    { name: "test", path: "/" },
    { name: "home", path: "/home" },
    { name: "one-more-test", path: "/test" },
    {
      name: "items",
      path: "/items",
      children: [{ name: "item", path: "/:id" }],
    },
    {
      name: "users",
      path: "/users",
      children: [
        { name: "list", path: "/list" },
        { name: "view", path: "/:id" },
        { name: "edit", path: "/:id/edit" },
      ],
    },
    { name: "about", path: "/about" },
  ];

  const router = createRouter(routes, {
    defaultRoute: "test",
    trailingSlash: "never",
    queryParamsMode: "loose",
  });

  router.usePlugin(browserPluginFactory({}));

  return router;
}

/**
 * Mutate `router.getState()` to return a state snapshot with
 * `state.context.ssrDataDeferred` populated. Mirrors the Solid adapter's
 * `injectDeferred` helper. Used by `Await` / `useDeferred` tests to drive
 * the deferred-promise consumer surface without a full
 * `ssr-data-plugin + defer()` round-trip.
 */
export function injectDeferred(
  router: Router,
  map: Record<string, Promise<unknown>>,
): void {
  const state = router.getState();

  if (!state) {
    throw new Error(
      "injectDeferred: router has no active state — call await router.start() first",
    );
  }

  const mutated = {
    ...state,
    context: { ...state.context, ssrDataDeferred: map },
  };

  Object.defineProperty(router, "getState", {
    value: () => mutated,
    configurable: true,
  });
}

// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types
export function renderWithRouter(
  router: Router,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  Component: any,
  props: Record<string, unknown> = {},
) {
  const navigator = getNavigator(router);
  const source = createRouteSource(router);

  // Eagerly subscribe so the snapshot follows every announcement,
  // previousRoute included
  const unsub = source.subscribe(() => {});

  const context = new Map<string, unknown>([
    ["real-router:router", router],
    ["real-router:navigator", navigator],
    [
      "real-router:route",
      {
        navigator,
        get route() {
          return {
            get current() {
              return source.getSnapshot().route;
            },
          };
        },
        get previousRoute() {
          return {
            get current() {
              return source.getSnapshot().previousRoute;
            },
          };
        },
      },
    ],
  ]);

  const result = render(Component, { props, context });

  const originalUnmount = result.unmount;

  result.unmount = () => {
    unsub();
    originalUnmount();
  };

  return result;
}

/** Where `MissingItemPage.svelte` looks its record up. */
export type CheckPlace = "script" | "$effect.pre" | "$effect" | "onMount";

/** What shows `MissingItemPage.svelte` in `MissingItemApp.svelte`. */
export type ItemHost = "view" | "view of the item's node" | "own switch";

/** What `LeftPages` is given. */
export interface LeftPagesProps {
  /** What opens the pages. */
  view:
    | "a <RouteView>"
    | "a <RouteView> in a page of a <RouteView>"
    | "a <RouteView> in a provider of its own"
    | "an {#if} of the app"
    | "an {#if} of the app in a page of a <RouteView>"
    | "an {#if} of the app for each page";
  /** How long the page `home` plays its `out:`. */
  duration: number;
  /** Hears each moment of the page `account`, and of the 404, as it opens. */
  at: (moment: string) => void;
}

/** Hears whose exit handler runs, and for which navigation. */
export type Hears = (
  whose: string,
  route: State,
  nextRoute: State,
) => void | Promise<void>;
