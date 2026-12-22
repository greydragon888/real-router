import { createRouter, errorCodes, RouterError } from "@real-router/core";

import {
  appDependencies,
  blockedRoute,
  missingPermissions,
  permissionsPluginFactory,
} from "./permissions";
import { INITIAL_ROLE, rolePermissions } from "./roles";
import { routerOptions, routes } from "./routes";

import type { AppDependencies } from "./permissions";
import type { Permission, Role } from "./roles";
// The class is what createRouter returns and what start(path?) is declared on;
// the interface is what the plugins and the hooks hand out.
import type { Router as RouterInstance, State } from "@real-router/core";
import type { Router } from "@real-router/core/types";

/**
 * Why the app is not where the user asked to be: the address it was opened
 * with needs more than the role holds, or a role switch took a permission the
 * page on screen needs.
 */
export interface AccessNotice {
  kind: "start" | "lost";
  missing: readonly Permission[];
  /** The state the app went to; the notice shows while it is on screen. */
  state: State;
}

/**
 * The router of a user with `role`, its routes guarded by their
 * `requiredPermissions`. main.tsx adds the browser plugin and the title
 * plugin; the tests run it without them.
 */
export function createAppRouter(
  role: Role = INITIAL_ROLE,
): RouterInstance<AppDependencies> {
  const router = createRouter(routes, routerOptions, {
    permissions: rolePermissions[role],
  });

  router.usePlugin(permissionsPluginFactory);

  return router;
}

/**
 * Starts the router on `path`, or on the browser's address. An address the
 * role may not open refuses the start, and the app starts on Home instead.
 */
export async function startApp(
  router: RouterInstance,
  path?: string,
): Promise<AccessNotice | undefined> {
  try {
    await router.start(path);

    return undefined;
  } catch (error) {
    if (
      !(error instanceof RouterError) ||
      error.code !== errorCodes.CANNOT_ACTIVATE ||
      error.segment === undefined
    ) {
      throw error;
    }

    const missing = missingPermissions(
      router,
      error.segment,
      appDependencies(router).get("permissions"),
    );
    const state = await router.start(router.buildPath("home"));

    return { kind: "start", missing, state };
  }
}

/**
 * Gives the user `role`. When the page on screen, or a route above it, needs
 * a permission the role lacks, the app leaves for Home in place of the page's
 * history entry: the guards ran when the page was entered and do not run again.
 */
export async function switchRole(
  router: Router,
  role: Role,
): Promise<AccessNotice | undefined> {
  const permissions = rolePermissions[role];

  appDependencies(router).set("permissions", permissions);

  const current = router.getState();
  const blocked =
    current === undefined
      ? undefined
      : blockedRoute(router, current.name, permissions);

  if (blocked === undefined) {
    return undefined;
  }

  const state = await router.navigate({ name: "home" }, { replace: true });

  return { kind: "lost", missing: blocked.missing, state };
}
