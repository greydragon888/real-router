import { createRouter } from "@real-router/core";
import { lifecyclePluginFactory } from "@real-router/lifecycle-plugin";

import { publicRoutes, routerOptions } from "./publicRoutes";
import { signInRedirectPluginFactory } from "./returnTo";

import type { Router } from "@real-router/core";

/**
 * The router a visitor starts with: signed out, on the public tree. main.tsx
 * adds the browser plugin; the tests run it without one.
 */
export function createAppRouter(): Router {
  const router = createRouter(publicRoutes, routerOptions);

  router.usePlugin(lifecyclePluginFactory(), signInRedirectPluginFactory);

  return router;
}
