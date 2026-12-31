import { NavigatorKey, PageKey, RouteKey, RouterKey } from "./context";
import { pushDirectiveRouter } from "./directives/vLink";
import { setupRouteProvision } from "./setupRouteProvision";

import type { Router } from "@real-router/core";
import type { Plugin } from "vue";

export function createRouterPlugin(router: Router): Plugin<[]> {
  return {
    install(app): void {
      const releaseDirective = pushDirectiveRouter(router);

      const { navigator, route, previousRoute, page, unsubscribe } =
        setupRouteProvision(router);

      app.onUnmount(() => {
        releaseDirective();
        unsubscribe();
      });

      app.provide(RouterKey, router);
      app.provide(NavigatorKey, navigator);
      app.provide(RouteKey, { navigator, route, previousRoute });
      app.provide(PageKey, page);
    },
  };
}
