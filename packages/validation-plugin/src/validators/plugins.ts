// packages/validation-plugin/src/validators/plugins.ts

import { raiser } from "@real-router/core/utils";

import { computeThresholds, CORE_LIMIT_DEFAULTS } from "../helpers";

import type { RouterLogger } from "@real-router/core";

const atUsePlugin = raiser("router", "usePlugin");

/**
 * Intrinsics captured at module load (#1971).
 *
 * ⚑ These DECIDE — each answers "what is on this object" for a value this module
 * did not build, so read off the live global they are the weakest point of every
 * check built on them. `guards.ts` states the doctrine and its measurement: one
 * naive `Object.hasOwn` polyfill walked straight through five sibling readers
 * while the single captured guard held.
 *
 * ⚠ Capture narrows the window from "any time after boot" to "before this module
 * loads". It does not close it — a shim evaluated ahead of core still wins
 * (#1798), which is the doctrine's own caveat and travels with it.
 */
const hasOwn = Object.hasOwn;

const LOGGER_CTX = "router.usePlugin";

const PLUGIN_EVENTS_MAP: Record<string, true> = {
  onStart: true,
  onStop: true,
  onTransitionStart: true,
  onTransitionLeaveApprove: true,
  onTransitionSuccess: true,
  onTransitionError: true,
  onTransitionCancel: true,
};

export function validatePluginLimit(
  currentCount: number,
  newCount: number,
  maxPlugins: number = CORE_LIMIT_DEFAULTS.maxPlugins,
): void {
  if (maxPlugins === 0) {
    return;
  }

  const totalCount = currentCount + newCount;

  if (totalCount > maxPlugins) {
    throw atUsePlugin.range`Plugin limit exceeded (${maxPlugins}). Current: ${currentCount}, Attempting to add: ${newCount}. This indicates an architectural problem. Consider consolidating plugins.`;
  }
}

export function validateCountThresholds(
  count: number,
  maxPlugins: number,
  logger: RouterLogger,
): void {
  if (maxPlugins === 0) {
    return;
  }

  const { warn, error } = computeThresholds(maxPlugins);

  if (count >= error) {
    logger.error(
      LOGGER_CTX,
      `${count} plugins registered! This is excessive. Hard limit at ${maxPlugins}.`,
    );
  } else if (count >= warn) {
    logger.warn(
      LOGGER_CTX,
      `${count} plugins registered. Consider if all are necessary.`,
    );
  }
}

export function validatePluginKeys(plugin: unknown): void {
  let unknownKey: string | undefined;

  // `for…in` asks the object a factory returned for its keys and prototype
  // chain. A `Proxy` trap that throws there is refused, with what it threw as
  // `cause` (#3240).
  try {
    unknownKey = firstUnknownKey(plugin as Record<string, unknown>);
  } catch (error: unknown) {
    throw atUsePlugin.type({ cause: error })`the plugin object cannot be read`;
  }

  if (unknownKey !== undefined) {
    throw atUsePlugin.type`Unknown property '${unknownKey}'. Plugin must only contain event handlers and optional teardown.`;
  }
}

function firstUnknownKey(plugin: Record<string, unknown>): string | undefined {
  for (const key in plugin) {
    if (!(key === "teardown" || hasOwn(PLUGIN_EVENTS_MAP, key))) {
      return key;
    }
  }

  return undefined;
}

export function warnBatchDuplicates(logger: RouterLogger): void {
  logger.warn(
    LOGGER_CTX,
    "Duplicate factory in batch, will be registered once",
  );
}

export function warnPluginMethodType(
  methodName: string,
  logger: RouterLogger,
): void {
  logger.warn(
    LOGGER_CTX,
    `Property '${methodName}' is not a function, skipping`,
  );
}

export function warnPluginAfterStart(
  methodName: string,
  logger: RouterLogger,
): void {
  if (methodName === "onStart") {
    logger.warn(
      LOGGER_CTX,
      "Router already started, onStart will not be called",
    );
  }
}
