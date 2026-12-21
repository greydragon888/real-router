import { errorCodes, RouterError } from "@real-router/core";
import {
  getDependenciesApi,
  getLifecycleApi,
  getPluginApi,
  getRoutesApi,
} from "@real-router/core/api";

import { routeChain, routeMeta } from "./meta";

import type { Permission } from "./roles";
import type {
  DependenciesApi,
  GuardFnFactory,
  Params,
  PluginFactory,
  RouteTree,
} from "@real-router/core";
import type { Router } from "@real-router/core/types";

export interface AppDependencies {
  /** What the current user holds; guards read it when they run. */
  permissions: readonly Permission[];
}

export function appDependencies(
  router: Router,
): DependenciesApi<AppDependencies> {
  // useRouter() types a router without its dependencies; this app's has them.
  return getDependenciesApi(router as Router<AppDependencies>);
}

/** What the route `name` itself requires and `held` lacks. */
export function missingPermissions(
  router: Router,
  name: string,
  held: readonly Permission[],
): Permission[] {
  return (routeMeta(router, name).requiredPermissions ?? []).filter(
    (permission) => !held.includes(permission),
  );
}

/**
 * The outermost route of `name`'s chain that `held` may not open, and what it
 * lacks; `undefined` when the user may open every one.
 */
export function blockedRoute(
  router: Router,
  name: string,
  held: readonly Permission[],
): { name: string; missing: Permission[] } | undefined {
  for (const route of routeChain(name)) {
    const missing = missingPermissions(router, route, held);

    if (missing.length > 0) {
      return { name: route, missing };
    }
  }

  return undefined;
}

/**
 * Why a link is closed to the user, said in the UI: what the routes on its
 * way lack; `undefined` when the guards let the user open it.
 */
export function lockNote(
  router: Router,
  name: string,
  params?: Params,
): string | undefined {
  if (router.canNavigateTo(name, params)) {
    return undefined;
  }

  const held = appDependencies(router).get("permissions");
  const missing = new Set(
    routeChain(name).flatMap((route) =>
      missingPermissions(router, route, held),
    ),
  );

  return missing.size === 0 ? "closed" : `needs ${[...missing].join(", ")}`;
}

function routeNames(node: RouteTree): string[] {
  return [...node.children.values()].flatMap((child) => [
    child.fullName,
    ...routeNames(child),
  ]);
}

/**
 * Guards every route that declares `requiredPermissions`. The guard reads the
 * field when it runs, so the rule lives on the route, and a parent's guard
 * covers the routes under it: a guard runs when its route is entered.
 */
export const permissionsPluginFactory: PluginFactory<AppDependencies> = (
  router,
) => {
  const lifecycle = getLifecycleApi(router);
  const routesApi = getRoutesApi(router);
  let guarded: string[] = [];

  const guard =
    (
      name: string,
      own: GuardFnFactory<AppDependencies> | undefined,
    ): GuardFnFactory<AppDependencies> =>
    (guardRouter, getDependency) => {
      // A guard added through the lifecycle API takes the place of the
      // route's own canActivate, so this one runs that one as well.
      const ownGuard = own?.(guardRouter, getDependency);

      return (toState, fromState, signal) =>
        missingPermissions(router, name, getDependency("permissions"))
          .length === 0 &&
        (ownGuard === undefined || ownGuard(toState, fromState, signal));
    };

  const guardRoutes = (): void => {
    // get() reports the guard in force: the route's own shows through only
    // while this plugin's is away.
    for (const name of guarded) {
      lifecycle.removeActivateGuard(name);
    }

    guarded = routeNames(getPluginApi(router).getTree()).filter(
      (name) => routeMeta(router, name).requiredPermissions !== undefined,
    );

    for (const name of guarded) {
      lifecycle.addActivateGuard(
        name,
        guard(name, routesApi.get(name)?.canActivate),
      );
    }
  };

  guardRoutes();

  // add, remove, replace and clear announce themselves; a removed route's
  // guard leaves with it.
  const unsubscribe = routesApi.subscribeChanges(guardRoutes);

  return {
    teardown() {
      unsubscribe();

      try {
        for (const name of guarded) {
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
