// packages/core/src/namespaces/RouterLifecycleNamespace/constants.ts

import { errorCodes } from "../../constants";
import { RouterError, lockSharedError } from "../../RouterError";

// =============================================================================
// Cached Errors (Performance Optimization)
// =============================================================================
// Pre-create error instances to avoid object allocation on hot paths.
// Error creation involves: new object, stack trace capture (~500ns-2μs).
// Cached errors skip this overhead entirely.
//
// Trade-off: every consumer shares one instance, so one stack trace — captured
// here, unless a tool that writes into the error rewrites it for all of them
// (#2775). This is acceptable because:
// 1. These errors indicate user misconfiguration, not internal bugs
// 2. Error code and message are sufficient for debugging
// 3. Performance gain (~80% for error paths) outweighs stack trace loss
// =============================================================================

/**
 * Cached error for a `start()` the router does not take — `Router.#runStart`
 * decides.
 */
export const CACHED_ALREADY_STARTED_ERROR = new RouterError(
  errorCodes.ROUTER_ALREADY_STARTED,
);
// One instance per copy of core, handed to every `.catch()` on `start()`, so its
// own fields are locked for the reason `NavigationNamespace/constants.ts` gives
// its three, and it stays extensible for the same tools (#2775).
lockSharedError(CACHED_ALREADY_STARTED_ERROR);
