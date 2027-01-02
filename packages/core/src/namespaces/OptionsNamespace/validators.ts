// packages/core/src/namespaces/OptionsNamespace/validators.ts

/**
 * Refusals about the options that hold on every router, with
 * `@real-router/validation-plugin` installed or not.
 */

import { raiser } from "../../RouterError";

import type { RoutesNamespace } from "../RoutesNamespace";

/** One binding per door this module refuses behind (#2487). */
const atRouter = raiser("router");

export function validateOptionsIsObject(
  options: unknown,
): asserts options is Record<string, unknown> {
  if (!options || typeof options !== "object" || Array.isArray(options)) {
    throw atRouter.type`options must be a plain object`;
  }
}

/**
 * Refuses a string `defaultRoute` that names no route of the table declared
 * beside it (#3516).
 *
 * ⚑ Where it is declared: otherwise the failure waits for
 * `navigateToDefault()`, and core logs nothing for a call nobody awaits.
 *
 * ⚠ A callback is not judged here. `navigateToDefault()` asks it on every call,
 * so its answer may name a route the table gets later.
 */
export function assertDefaultRouteExists(
  defaultRoute: unknown,
  routes: Pick<RoutesNamespace, "hasRoute">,
): void {
  if (
    typeof defaultRoute === "string" &&
    defaultRoute !== "" &&
    !routes.hasRoute(defaultRoute)
  ) {
    throw atRouter.plain`defaultRoute "${defaultRoute}" does not exist — declare the route, or pass a callback if it is added later`;
  }
}
