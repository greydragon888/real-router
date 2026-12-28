import { UNKNOWN_ROUTE } from "@real-router/core";

import { readContextHash } from "./internal/readContextHash.js";

import type { RouteNodeSnapshot } from "./types.js";
import type { State } from "@real-router/core";

/**
 * The route a source scoped to `nodeName` shows while the router is on
 * `state`: `state` itself when the node is active — the root `""` always is —
 * otherwise `undefined`.
 */
export function nodeRoute(
  state: State | undefined,
  nodeName: string,
): State | undefined {
  if (nodeName === "") {
    return state;
  }

  const name = state?.name;

  return name !== undefined &&
    (name === nodeName || name.startsWith(`${nodeName}.`))
    ? state
    : undefined;
}

/**
 * Is `next` the not-found page a source already shows, committed again at the
 * same URL? The source keeps the one it shows: every `navigateToNotFound()`
 * commits a new state, and a component that stays mounted under the page may
 * call it on each render (#2946). A reload is shown, as for any page, and so is
 * the announcement of the very state shown: a source that caught up with it
 * takes its `previousRoute` from there.
 */
export function isSameNotFoundPage(
  shown: State | undefined,
  next: State,
): boolean {
  return (
    next !== shown &&
    next.name === UNKNOWN_ROUTE &&
    shown?.name === UNKNOWN_ROUTE &&
    shown.path === next.path &&
    readContextHash(shown) === readContextHash(next) &&
    !next.transition.reload
  );
}

/**
 * Catch-up of a snapshot to a router state it was not computed against.
 *
 * `previousRoute` becomes `undefined`: the route before a navigation the source
 * did not take is not recoverable outside a subscribe payload. Returns
 * `current` itself when that is what it holds.
 */
export function catchUpSnapshot(
  current: RouteNodeSnapshot,
  route: State | undefined,
): RouteNodeSnapshot {
  return route === current.route && current.previousRoute === undefined
    ? current
    : { route, previousRoute: undefined };
}
