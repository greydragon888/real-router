import { NavigatorKey, RouteKey, RouterKey } from "./context";
import { pushDirectiveRouter } from "./directives/vLink";
import { setupRouteProvision } from "./setupRouteProvision";

import type { Router } from "@real-router/core";
import type { App, Plugin } from "vue";

/** Vue has `app.onUnmount` since 3.5, and the package supports 3.3 and 3.4. */
type AnyApp = Omit<App, "onUnmount"> & Partial<Pick<App, "onUnmount">>;

export function createRouterPlugin(router: Router): Plugin<[]> {
  return {
    install(app: AnyApp): void {
      const releaseDirective = pushDirectiveRouter(router);

      const { navigator, route, previousRoute, unsubscribe } =
        setupRouteProvision(router);

      const cleanup = (): void => {
        releaseDirective();
        unsubscribe();
      };

      if (app.onUnmount) {
        app.onUnmount(cleanup);
      } else {
        const { unmount } = app;

        app.unmount = () => {
          // Vue ignores an unmount before the mount.
          if (app._container) {
            cleanup();
          }

          unmount();
        };
      }

      app.provide(RouterKey, router);
      app.provide(NavigatorKey, navigator);
      app.provide(RouteKey, { navigator, route, previousRoute });
    },
  };
}
