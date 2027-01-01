/**
 * Batch route validation utilities.
 *
 * `validateRoute` judges one route of a batch and the routes nested in it.
 * `@real-router/validation-plugin` calls it through `@real-router/core/validation`
 * on an `addRoute` and a `replaceRoutes` batch; core's own registration does not
 * call it. Core calls the other exports: `validateRouteType` from `guards.ts`,
 * and `assertRouteCodecIsFunction` and `isAsyncFunction` from `routesStore.ts`.
 * The plugin reaches `isAsyncFunction` through the same subpath.
 */

import { raiser } from "../../RouterError";
import {
  assertNoDottedRouteName,
  assertRouteNameMatchesPattern,
  assertRouteNameNotEmpty,
  assertRouteNameNotWhitespaceOnly,
  assertRouteNameWithinLength,
} from "./route-name";
import { validateRoutePath } from "./routes";

import type { RouteDefinition } from "../types";

/**
 * Intrinsics captured at module load: `getOwnPropertyDescriptor`, `objectKeys`, `getPrototypeOf`.
 *
 * ⚑ A guard is only as strong as the intrinsic it reads WHEN IT RUNS, and an
 * application can re-point any of these AFTER boot — which is what this closes.
 * Measured on the uncaptured form: one naive `Object.hasOwn` polyfill walked
 * straight through five sibling readers while the single captured guard held.
 *
 * ⚠ The limit of what capture buys — and the shim order that defeats it — is
 * stated once, in `guards.ts`. Not restated here (#2091).
 */
const getOwnPropertyDescriptor = Object.getOwnPropertyDescriptor;
const objectKeys = Object.keys;
const getPrototypeOf = Object.getPrototypeOf;

/**
 * Gets a human-readable description of a value's type.
 * Used for error messages to provide helpful debugging information.
 */
function getTypeDescription(value: unknown): string {
  // Handle null explicitly (typeof null === "object")
  if (value === null) {
    return "null";
  }

  if (typeof value === "object") {
    // Read `constructor`/`.name` defensively: an adversarial own `constructor`
    // (null, a string, a number, …) is not a real constructor and must not crash
    // here nor yield a non-string (#903); a THROWING accessor — a `constructor`
    // getter, a function constructor with a throwing `.name` getter, or a Proxy
    // that throws on [[Get]] — must not crash either (#1052); and a `name` that
    // is not a string describes nothing, because the description lands in a
    // message. All of them fall back to "object". (The engine cannot depend on
    // validation-plugin, which keeps its own copy with an `array[N]` branch.)
    try {
      const ctor: unknown = (value as { constructor?: unknown }).constructor;

      if (typeof ctor === "function") {
        const name: unknown = ctor.name;

        // Return constructor name for class instances; an anonymous class has
        // an empty one.
        if (typeof name === "string" && name !== "" && name !== "Object") {
          return name;
        }
      }
    } catch {
      // Throwing constructor/.name getter or Proxy [[Get]] → fall through (#1052).
    }

    // Plain object
    return "object";
  }

  // Primitive types (string, number, boolean, undefined, etc.)
  return typeof value;
}

/**
 * Checks if an object has getters or setters.
 * Used to detect potentially malicious route objects that could mutate during processing.
 *
 * @param obj - Object to check
 * @returns true if object has getters or setters
 */
function hasGettersOrSetters(obj: Record<string, unknown>): boolean {
  for (const key of objectKeys(obj)) {
    const descriptor = getOwnPropertyDescriptor(obj, key);

    if (descriptor && (descriptor.get || descriptor.set)) {
      return true;
    }
  }

  return false;
}

/**
 * Validates that route is a plain object without getters/setters.
 * Prevents malicious objects that could mutate during processing.
 *
 * ⚑ Every question here is about the OBJECT — its type, its prototype, its
 * descriptors — never about a value it carries, and that is what decides WHERE
 * it may run (#1911). A snapshot answers all three the same way whatever the
 * caller handed over, because a spread produces a plain, accessor-free object.
 * So this has to see the CALLER's value, which is why `guardRouteStructure`
 * calls it above `snapshotRouteBatch` on every registration door.
 *
 * @param route - Route to validate
 * @param methodName - Calling method for error context
 * @throws {TypeError} If route is not a plain object
 */
export function validateRouteType(
  route: unknown,
  methodName: string,
): asserts route is Record<string, unknown> {
  if (!route || typeof route !== "object") {
    const at = raiser("router", methodName);

    throw at.type`Route must be an object, got ${getTypeDescription(route)}`;
  }

  // Check for plain object (prototype must be Object.prototype or null)
  const proto: object | null = getPrototypeOf(route) as object | null;

  if (proto !== Object.prototype && proto !== null) {
    const at = raiser("router", methodName);

    throw at.type`Route must be a plain object, got ${getTypeDescription(route)}`;
  }

  // Check for getters/setters (could cause mutations during processing)
  if (hasGettersOrSetters(route as Record<string, unknown>)) {
    const at = raiser("router", methodName);

    throw at.type`Route must not have getters or setters`;
  }
}

/**
 * Refuses a route codec — `encodeParams` / `decodeParams` — that is not a
 * function.
 *
 * Both layers call it, and each decides which values count as absent:
 * {@link validateRoute} passes every value but `undefined`, bare-core
 * registration (`namespaces/RoutesNamespace/routesStore.ts`) only a truthy one,
 * because core drops a falsy structural field (#1797). The message has one
 * owner, as in `./route-name` (#2035).
 */
export function assertRouteCodecIsFunction(
  field: "decodeParams" | "encodeParams",
  codec: unknown,
  routeName: string,
  methodName: string | undefined,
): void {
  if (typeof codec !== "function") {
    const at = raiser("router", methodName);

    throw at.type`Route "${routeName}" ${field} must be a function`;
  }
}

/**
 * Reads a callback's source without calling its own `toString`, which is
 * application code; captured at module load, it skips a replacement of
 * `Function.prototype.toString` made after (#3111, #3113).
 */
const functionToString = Function.prototype.toString;

/**
 * Whether a route callback is async: a native `async` function, or one a
 * compiler transpiled to the `__awaiter` helper. The caller has checked that
 * `fn` is a function.
 *
 * Core refuses an async `forwardTo` by it, and `@real-router/validation-plugin`
 * asks it of the codecs, `forwardTo` and the guard factories through
 * `@real-router/core/validation` (#2398).
 */
// eslint-disable-next-line @typescript-eslint/no-unsafe-function-type -- reads `constructor.name`
export function isAsyncFunction(fn: Function): boolean {
  return (
    (fn as { constructor: { name: string } }).constructor.name ===
      "AsyncFunction" || functionToString.call(fn).includes("__awaiter")
  );
}

/** {@link assertRouteCodecIsFunction} on a codec the definition provides. */
function validateCodec(
  field: "decodeParams" | "encodeParams",
  codec: unknown,
  fullName: string,
  methodName: string,
): void {
  if (codec !== undefined) {
    assertRouteCodecIsFunction(field, codec, fullName, methodName);
  }
}

/**
 * Validates that route name is a valid string matching the expected format.
 *
 * Route name rules:
 * - Must be a string
 * - Cannot be empty or whitespace-only
 * - Cannot contain dots (use children array or { parent } option instead)
 * - Must match [a-zA-Z_][a-zA-Z0-9_-]*
 *
 * ⚠ The string check stays inline rather than joining `./route-name`: core
 * carries two wordings for it — this one reports `getTypeDescription`, and
 * `assertNoInternalRouteName` reports bare `typeof` to mirror the plugin — so
 * sharing one predicate would change a message rather than move it.
 *
 * @param route - Route configuration
 * @param methodName - Calling method for error context
 * @throws {TypeError} If name is missing, not a string, or invalid format
 */
function validateRouteName(
  route: Record<string, unknown>,
  methodName: string,
): asserts route is Record<string, unknown> & { name: string } {
  if (typeof route.name !== "string") {
    const at = raiser("router", methodName);

    throw at.type`Route name must be a string, got ${getTypeDescription(route.name)}`;
  }

  const name = route.name;

  assertRouteNameNotEmpty(name, methodName);
  assertRouteNameNotWhitespaceOnly(name, methodName);
  assertRouteNameWithinLength(name, methodName);

  // System routes bypass the spelling rules (e.g., @@router/UNKNOWN_ROUTE).
  if (name.startsWith("@@")) {
    return;
  }

  assertNoDottedRouteName(name, methodName);
  assertRouteNameMatchesPattern(name, methodName);
}

/**
 * Judges one route definition by itself — the object, its name, its path and its
 * codecs — and each route nested in it.
 *
 * ⚠ What the route meets in its batch or in the table is not asked here:
 * registration refuses a name or a URL taken twice.
 *
 * @param route - Route to validate
 * @param methodName - Calling method for error context
 * @param parentName - Full name of the route this one is nested in, for messages
 * @throws {TypeError} If the definition is invalid
 */
export function validateRoute(
  route: unknown,
  methodName: string,
  parentName = "",
): asserts route is RouteDefinition {
  validateRouteType(route, methodName);

  const routeDef = route;

  // Validate that name is a non-empty string
  validateRouteName(routeDef, methodName);

  // Validate path structure
  validateRoutePath(routeDef.path, routeDef.name, methodName);

  const routeName = routeDef.name;
  const fullName = parentName ? `${parentName}.${routeName}` : routeName;

  // Validate optional function properties, naming the route in full as core does
  validateCodec("encodeParams", routeDef.encodeParams, fullName, methodName);
  validateCodec("decodeParams", routeDef.decodeParams, fullName, methodName);

  // Validate children recursively
  if (routeDef.children !== undefined) {
    if (!Array.isArray(routeDef.children)) {
      const at = raiser("router", methodName);

      throw at.type`Route "${routeName}" children must be an array, got ${getTypeDescription(routeDef.children)}`;
    }

    for (const child of routeDef.children) {
      validateRoute(child, methodName, fullName);
    }
  }
}
