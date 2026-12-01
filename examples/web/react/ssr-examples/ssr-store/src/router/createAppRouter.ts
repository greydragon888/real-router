import { createRouter } from "@real-router/core";
import { lifecyclePluginFactory } from "@real-router/lifecycle-plugin";

import { routes } from "./routes";

import type { AppDependencies } from "../types";
import type { Router } from "@real-router/core";

/**
 * The router factory both entries import. `lifecycle-plugin` is registered
 * here and nowhere else: the server's request router is a clone of the base
 * router built by this factory, and a clone carries the plugins of its base.
 *
 * The server's base router gets `api` alone; each request's scope adds that
 * request's `store`. The client's router gets both.
 */
export function createAppRouter(
  dependencies: Partial<AppDependencies>,
): Router<AppDependencies> {
  const router = createRouter<AppDependencies>(
    routes,
    { defaultRoute: "home", allowNotFound: true },
    dependencies as AppDependencies,
  );

  router.usePlugin(lifecyclePluginFactory());

  return router;
}
