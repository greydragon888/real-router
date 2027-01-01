// packages/validation-plugin/src/validators/dependencies.ts

import { raiser } from "@real-router/core/utils";

import { computeThresholds } from "../helpers";
import { getTypeDescription } from "../type-guards";

import type { RouterLogger } from "@real-router/core";

const atCloneRouter = raiser("cloneRouter");
const atGetDependency = raiser("router", "getDependency");
const atSetDependency = raiser("router", "setDependency");
const atSetDependencies = raiser("router", "setDependencies");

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

export function validateDependencyExists(
  value: unknown,
  dependencyName: PropertyKey,
): asserts value is NonNullable<unknown> {
  if (value === undefined) {
    throw atGetDependency.ref`dependency "${dependencyName}" not found`;
  }
}

/**
 * The limit at `set`: a NEW key at the limit is refused.
 * {@link reportDependencyCount} is the same count's report half.
 */
export function validateDependencyLimit(
  currentCount: number,
  maxDependencies: number,
): void {
  if (isAtLimit(currentCount, maxDependencies)) {
    throw atSetDependency.range`Dependency limit exceeded (${maxDependencies}). Current: ${currentCount}.`;
  }
}

/**
 * The limit at `setAll`, asked about each key the call adds before core stores
 * the first of them: `count` is what the record would hold by then.
 *
 * ⚠ `count` is not what the record holds, so the message asks `readHeld` for
 * that. How many keys the call adds in all it cannot say: core stops asking at
 * the refusal.
 */
export function validateDependenciesLimit(
  count: number,
  maxDependencies: number,
  readHeld: () => number,
): void {
  if (isAtLimit(count, maxDependencies)) {
    const held = readHeld();

    throw atSetDependencies.range`Dependency limit exceeded (${maxDependencies}). Current: ${held}, this batch adds at least ${count - held + 1}.`;
  }
}

/** Whether a record of `count` keys takes no more; a limit of `0` is none. */
function isAtLimit(count: number, maxDependencies: number): boolean {
  return maxDependencies !== 0 && count >= maxDependencies;
}

/**
 * The advisory thresholds of the same count, logged as the record grows.
 *
 * ⚠ It never meets a count at the limit: core asks the count position first,
 * and {@link validateDependencyLimit} or {@link validateDependenciesLimit}
 * refuses there.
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
    `Attempted to remove non-existent dependency: "${String(name)}"`,
  );
}
