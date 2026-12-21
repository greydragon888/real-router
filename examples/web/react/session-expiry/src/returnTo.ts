import { UNKNOWN_ROUTE } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";

import { currentSession } from "./session";

import type { PluginFactory, State } from "@real-router/core";
import type { Router } from "@real-router/core/types";

/**
 * Sends a signed-out visitor who opens an address the public tree does not
 * hold to sign in, with that address — path and query — in `?returnTo`: a
 * private page typed in, or reloaded, since the session lives in the page's
 * memory. The public tree has no private routes, so it cannot tell a private
 * page from a missing one: after sign-in, the private tree decides.
 */
export const signInRedirectPluginFactory: PluginFactory = (router) => ({
  onTransitionSuccess(toState) {
    if (toState.name !== UNKNOWN_ROUTE) {
      return;
    }

    // A hook cannot navigate synchronously, so the redirect waits a microtask.
    // It yields to a signed-in user, whose 404 stays, and to a navigation that
    // got there first, such as the one that follows each tree swap.
    queueMicrotask(() => {
      if (currentSession() || router.getState() !== toState) {
        return;
      }

      router
        .navigate("login", {}, { returnTo: toState.path }, { replace: true })
        .catch(() => {
          // A navigation started meanwhile cancels the redirect.
        });
    });
  },
});

/**
 * Opens the page `returnTo` names, once the private tree is in place. The
 * address is matched against the router's own tree, so it cannot lead out of
 * the app; with no address, or one the private tree does not hold, the
 * products open. Either replaces the sign-in page's history entry.
 */
export function openReturnTo(
  router: Router,
  returnTo: unknown,
): Promise<State> {
  const target =
    typeof returnTo === "string"
      ? getPluginApi(router).matchPath(returnTo)
      : undefined;

  if (target) {
    return router.navigate(target.name, target.params, target.search, {
      replace: true,
    });
  }

  return router.navigate("products", {}, undefined, { replace: true });
}
