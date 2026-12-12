// packages/validation-plugin/src/validators/dependencies.ts

import { raiser } from "@real-router/core/utils";

import { computeThresholds } from "../helpers";
import { getTypeDescription } from "../type-guards";

import type { RouterLogger } from "@real-router/core";

const atCloneRouter = raiser("cloneRouter");
const atGetDependency = raiser("router", "getDependency");
const atSetDependency = raiser("router", "setDependency");

/**
 * Captured at module load, mirroring `core/src/guards.ts`. A validator is only
 * as strong as the intrinsic it reads WHEN IT RUNS.
 */
const objectKeys = Object.keys;
const getOwnPropertyDescriptor = Object.getOwnPropertyDescriptor;
const getPrototypeOf = Object.getPrototypeOf;
const ObjectCtor = Object;

/**
 * ⚑ The MIRROR of core's `guardDependencyShape` (`core/src/guards.ts`), and it
 * has to stay one.
 *
 * This plugin's whole contract is `plugin ⊇ core`: it may diagnose more, never
 * refuse what core accepts. Core moved this predicate from `deps.constructor` to
 * the PROTOTYPE's `constructor` (#1858) and began admitting a null prototype;
 * while these two copies still read the instance, an application running the
 * plugin got a false reject on exactly the shapes core had just widened —
 * `setDependencies` and `cloneRouter`'s override bag both threw on a bag
 * carrying a `constructor` key, which is the #1858 defect on a different door.
 *
 * ⚠ The walk is `objectKeys`, not `for…in`, for the same reason core's is
 * (#1799): `for…in` visits inherited names that `getOwnPropertyDescriptor`
 * answers `undefined` for, so the loop iterated exactly the names it could not
 * judge — and on a Proxy the two disagree about ownership outright.
 */
function isPlainBag(value: unknown): value is Record<string, unknown> {
  // ⚑ Mirrors core's `Array.isArray` term (#2282), and has to: the read below
  // goes through a `Proxy`'s `getPrototypeOf` trap, so without it this copy
  // ACCEPTS an array that core refuses — which is the mirror parting, in the
  // direction the contract above forbids least loudly and a consumer notices
  // last.
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }

  const proto = getPrototypeOf(value) as { constructor?: unknown } | null;

  return proto === null || proto.constructor === ObjectCtor;
}

export function validateDependencyName(
  name: unknown,
  methodName: string,
): asserts name is string {
  if (typeof name !== "string") {
    const at = raiser("router", methodName);

    throw at.type`dependency name must be a string, got ${typeof name}`;
  }
}

export function validateSetDependencyArgs(
  name: unknown,
): asserts name is string {
  if (typeof name !== "string") {
    throw atSetDependency.type`dependency name must be a string, got ${typeof name}`;
  }
}

interface BagAnswer {
  readonly plain: boolean;
  readonly getterKey: string | undefined;
}

/**
 * The two questions both dependency doors ask of the caller's bag: is it a
 * plain object, and which own key, if any, is a getter. Asking reads the bag —
 * its prototype, its keys, each key's descriptor — and a read that throws
 * leaves here, for the door to refuse with what it threw as `cause` (#3240).
 */
function inspectBag(bag: unknown): BagAnswer {
  if (!isPlainBag(bag)) {
    return { plain: false, getterKey: undefined };
  }

  for (const key of objectKeys(bag)) {
    if (getOwnPropertyDescriptor(bag, key)?.get) {
      return { plain: true, getterKey: key };
    }
  }

  return { plain: true, getterKey: undefined };
}

export function validateDependenciesObject(
  deps: unknown,
  methodName: string,
): asserts deps is Record<string, unknown> {
  let answer: BagAnswer;

  try {
    answer = inspectBag(deps);
  } catch (error: unknown) {
    const at = raiser("router", methodName);

    throw at.type({ cause: error })`dependencies cannot be read`;
  }

  if (!answer.plain) {
    const at = raiser("router", methodName);

    throw at.type`Invalid argument: expected plain object, received ${getTypeDescription(deps)}`;
  }

  if (answer.getterKey !== undefined) {
    const at = raiser("router", methodName);

    throw at.type`Getters not allowed: "${answer.getterKey}"`;
  }
}

/**
 * The batch form of the limit, run BEFORE the ingest pass (#2253).
 *
 * ⚑ {@link validateDependencyLimit} asks about the store as it stands, and the
 * ingest loop asks it once per NEW key — so the key that trips the limit
 * arrives after its predecessors are already stored, and a caught `RangeError`
 * describes a call that moved the store. This one answers the same question for
 * the whole batch, from the pre-flight position, so the refusal is atomic.
 *
 * ⚠ Only keys the store does not already hold count: an overwrite leaves the
 * total unchanged, which is the rule the ingest loop follows by checking on its
 * new-key branch alone. A batch of pure overwrites is therefore legal at the
 * limit — `held + 0 > max` is false there, so nothing short-circuits on
 * `added === 0`. Such a short-circuit would be equivalent rather than
 * protective: a store ALREADY over the limit never reaches this function,
 * because `validateLimitsConsistency` refuses the registration that would
 * install it.
 *
 * ⚠ It does NOT carry the advisory thresholds. Those fire as the store grows and
 * belong to the per-key call the loop keeps making; a projection cannot say
 * which of them a batch would cross without replaying it.
 *
 * The shape is `RouteLifecycleNamespace.preflightHandlerLimit`'s, which moved the
 * handler limit out of a post-commit tear for the same reason.
 */
export function validateDependencyBatchLimit(
  deps: Record<string, unknown>,
  heldKeys: readonly string[],
  maxDependencies: number,
  methodName: string,
): void {
  if (maxDependencies === 0) {
    return;
  }

  // ⚑ The size and the membership test come from the SAME list (#1815 /
  // #2064) — `PluginApi.getDependencyKeys()`, one `Object.keys` of core's
  // record — so they cannot disagree on a key the count refuses to see.
  const held = new Set(heldKeys);
  let added = 0;

  for (const key of objectKeys(deps)) {
    if (!held.has(key)) {
      added += 1;
    }
  }

  const currentCount = heldKeys.length;

  if (currentCount + added > maxDependencies) {
    const at = raiser("router", methodName);

    throw at.range`Dependency limit exceeded (${maxDependencies}). Current: ${currentCount}, this batch adds ${added}.`;
  }
}

export function validateDependencyExists(
  value: unknown,
  dependencyName: PropertyKey,
): asserts value is NonNullable<unknown> {
  if (value === undefined) {
    throw atGetDependency.ref`dependency "${dependencyName}" not found`;
  }
}

/**
 * The per-key limit: a NEW key at the limit is refused. Registered at the count
 * positions; {@link reportDependencyCount} is the same count's report half.
 */
export function validateDependencyLimit(
  currentCount: number,
  maxDependencies: number,
  methodName: string,
): void {
  if (maxDependencies === 0) {
    return;
  }

  if (currentCount >= maxDependencies) {
    const at = raiser("router", methodName);

    throw at.range`Dependency limit exceeded (${maxDependencies}). Current: ${currentCount}.`;
  }
}

/**
 * The advisory thresholds of the same count, logged as the record grows.
 *
 * ⚠ It never meets a count at the limit: core asks the count position first,
 * and {@link validateDependencyLimit} refuses there.
 */
export function reportDependencyCount(
  currentCount: number,
  maxDependencies: number,
  methodName: string,
  logger: RouterLogger,
): void {
  if (maxDependencies === 0) {
    return;
  }

  const { warn, error } = computeThresholds(maxDependencies);

  if (currentCount === error) {
    logger.error(
      `router.${methodName}`,
      `${currentCount} dependencies registered! This indicates architectural problems. Hard limit at ${maxDependencies}.`,
    );
  } else if (currentCount === warn) {
    logger.warn(
      `router.${methodName}`,
      `${currentCount} dependencies registered. Consider if all are necessary.`,
    );
  }
}

export function validateCloneArgs(dependencies: unknown): void {
  if (dependencies === undefined) {
    return;
  }

  let answer: BagAnswer;

  try {
    answer = inspectBag(dependencies);
  } catch (error: unknown) {
    throw atCloneRouter.type({ cause: error })`dependencies cannot be read`;
  }

  if (!answer.plain) {
    throw atCloneRouter.type`Invalid dependencies: expected plain object or undefined, received ${typeof dependencies}`;
  }

  if (answer.getterKey !== undefined) {
    throw atCloneRouter.type`Getters not allowed in dependencies: "${answer.getterKey}"`;
  }
}

export function warnOverwrite(
  name: string,
  methodName: string,
  logger: RouterLogger,
): void {
  logger.warn(
    `router.${methodName}`,
    "Router dependency already exists and is being overwritten:",
    name,
  );
}

export function warnBatchOverwrite(
  keys: readonly string[],
  methodName: string,
  logger: RouterLogger,
): void {
  logger.warn(`router.${methodName}`, "Overwritten:", keys.join(", "));
}

export function warnRemoveNonExistent(
  name: unknown,
  logger: RouterLogger,
): void {
  logger.warn(
    "router.removeDependency",
    `Attempted to remove non-existent dependency: "${typeof name === "string" ? name : String(name)}"`,
  );
}
