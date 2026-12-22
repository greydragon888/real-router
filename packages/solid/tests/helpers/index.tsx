import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter, RouterError } from "@real-router/core";
import { vi } from "vitest";

import type { Router } from "@real-router/core";

/** What a fallback shows for an error: a `RouterError`'s code, another error's name. */
export const labelOf = (error: RouterError | Error): string =>
  error instanceof RouterError ? error.code : error.name;

/**
 * Counts the live router subscriptions: `router.subscribe` adds one, and the
 * first call of the unsubscribe it returned takes it away.
 */
export function countLiveSubscriptions(router: Router): () => number {
  const subscribe = router.subscribe;
  let live = 0;

  vi.spyOn(router, "subscribe").mockImplementation((listener) => {
    const unsubscribe = subscribe(listener);
    let active = true;

    live++;

    return () => {
      if (active) {
        active = false;
        live--;
      }

      unsubscribe();
    };
  });

  return () => live;
}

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

export function createLargeRouter(routeCount = 100): Router {
  const routes = [];

  for (let i = 0; i < routeCount; i++) {
    routes.push({
      name: `route${i}`,
      path: `/route${i}`,
      children: [
        { name: "list", path: "/list" },
        { name: "view", path: "/:id" },
        { name: "edit", path: "/:id/edit" },
        { name: "delete", path: "/:id/delete" },
      ],
    });
  }

  return createRouter(routes, {
    defaultRoute: "route0",
  });
}
