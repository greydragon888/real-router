import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";

import { FeatureLoader } from "./features";
import { featuresPluginFactory } from "./featuresPlugin";
import { routerOptions, routes } from "./routes";

import type { Feature } from "./features";
import type { Router as RouterInstance } from "@real-router/core";
import type { Router } from "@real-router/core/types";

/** Each feature's module is a chunk of its own, loaded on first use. */
export const appFeatures: readonly Feature[] = [
  {
    name: "reports",
    label: "Reports",
    load: () => import("./features/reports/reportsFeature"),
  },
  {
    name: "billing",
    label: "Billing",
    load: () => import("./features/billing/billingFeature"),
  },
];

/**
 * The shell's router and the loader of its features. main.tsx adds the
 * browser plugin after the features plugin; the tests run it without one.
 */
export function createAppRouter(features: readonly Feature[] = appFeatures): {
  router: RouterInstance;
  loader: FeatureLoader;
} {
  const router = createRouter(routes, routerOptions);
  const loader = new FeatureLoader(router, features);

  router.usePlugin(featuresPluginFactory(loader));

  return { router, loader };
}

/**
 * Loads the feature `name` and opens `path`, an address under it, again in
 * place of its history entry — the 404 of a feature whose module failed to
 * load offers it. A user who has gone elsewhere meanwhile stays there.
 */
export async function retryAddress(
  router: Router,
  loader: FeatureLoader,
  name: string,
  path: string,
): Promise<void> {
  await loader.load(name);

  const state = getPluginApi(router).matchPath(path);

  if (state === undefined || router.getState()?.path !== path) {
    return;
  }

  // The address is the 404's: a navigation to the path on screen takes
  // `reload: true`, or the router refuses it as the same state.
  await router.navigate(
    { name: state.name, params: state.params, search: state.search },
    { replace: true, reload: true },
  );
}
