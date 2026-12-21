import { errorCodes, RouterError } from "@real-router/core";
import { getLifecycleApi, getPluginApi } from "@real-router/core/api";

import type { FeatureLoader } from "./features";
import type { PluginFactory } from "@real-router/core";

/**
 * Loads a feature's module before the router needs its routes:
 *
 * - **An address under a feature** that no route matches yet — a deep link or
 *   a reload — loads the feature at `start()`, before the router matches it.
 * - **A navigation into a feature** waits on its mount route's activate guard
 *   until the module has loaded, so the page on screen stays until then.
 *
 * Neither refuses: a module that failed to load is the loader's state, and the
 * page says so. Register it before a URL plugin: `start` interceptors run
 * last-registered first, and the URL plugin's hands this one the address.
 */
export function featuresPluginFactory(loader: FeatureLoader): PluginFactory {
  return (router) => {
    const api = getPluginApi(router);
    const lifecycle = getLifecycleApi(router);

    const removeInterceptor = api.addInterceptor(
      "start",
      async (next, path) => {
        const feature =
          path === undefined || api.matchPath(path) !== undefined
            ? undefined
            : loader.owning(path);

        if (feature !== undefined) {
          // A failed load leaves the address unmatched: the start lands on
          // the 404, and the page offers to load the feature again.
          await loader.load(feature.name).catch(() => undefined);
        }

        return next(path);
      },
    );

    for (const { name } of loader.features) {
      lifecycle.addActivateGuard(
        name,
        () => () =>
          loader.state(name).status === "loaded" ||
          loader.load(name).then(
            () => true,
            () => true,
          ),
      );
    }

    return {
      teardown: () => {
        removeInterceptor();

        try {
          for (const { name } of loader.features) {
            lifecycle.removeActivateGuard(name);
          }
        } catch (error) {
          // dispose() refuses the lifecycle API before it tears the plugins
          // down, and it drops the guards itself.
          if (
            !(error instanceof RouterError) ||
            error.code !== errorCodes.ROUTER_DISPOSED
          ) {
            throw error;
          }
        }
      },
    };
  };
}
