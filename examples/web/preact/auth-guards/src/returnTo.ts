import { errorCodes, RouterError, UNKNOWN_ROUTE } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";

import { store } from "../../../../shared/store";

import type { AppDependencies } from "./types";
import type { PluginFactory, Router, State } from "@real-router/core";

/**
 * Sends a signed-out visitor who lands on an address the public tree does not
 * hold to sign in, with that address — path and query — in `?returnTo`. The
 * public tree has no private routes, so it cannot tell a private page from a
 * missing one: after sign-in, the private tree decides.
 */
export const signInRedirectPluginFactory: PluginFactory<AppDependencies> = (
  router,
) => ({
  onTransitionSuccess(toState) {
    if (toState.name !== UNKNOWN_ROUTE) {
      return;
    }

    // A hook cannot navigate synchronously, so the redirect waits a microtask.
    // It yields to a signed-in user, whose 404 stays, and to a navigation that
    // got there first — sign-out's own `home` after its tree swap among them.
    queueMicrotask(() => {
      if (store.get("user") || router.getState() !== toState) {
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
 * the app. With no address, one the private tree does not hold, or one a
 * guard refuses, it opens the dashboard. Either replaces the login page's
 * history entry.
 */
export async function openReturnTo(
  router: Router<AppDependencies>,
  returnTo: unknown,
): Promise<State> {
  const target =
    typeof returnTo === "string"
      ? getPluginApi(router).matchPath(returnTo)
      : undefined;

  if (target) {
    try {
      return await router.navigate(target.name, target.params, target.search, {
        replace: true,
      });
    } catch (error) {
      if (
        !(error instanceof RouterError) ||
        error.code !== errorCodes.CANNOT_ACTIVATE
      ) {
        throw error;
      }
    }
  }

  return router.navigate("dashboard", {}, undefined, { replace: true });
}
