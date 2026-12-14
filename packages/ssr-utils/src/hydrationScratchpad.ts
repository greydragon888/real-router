import type { Router, SerializedRouterState } from "@real-router/core/types";

/**
 * What `hydrateRouter` deposited, keyed by the router it hydrates (#2361).
 *
 * ⚑ Module-private, and written only through `depositHydrationState`, which
 * the package entry does not export — an application cannot pre-populate the
 * scratchpad to skip a loader outside hydration.
 */
const scratchpad = new WeakMap<Router, SerializedRouterState | null>();

/**
 * The payload `hydrateRouter` deposited for `router` while the `start()` it
 * triggers runs, and while the navigation of `completeHydration()` runs
 * (#3234); `null` outside them.
 *
 * Read it from a `start` interceptor, and for that navigation from a leave
 * listener that also reads its mark: a navigation a listener starts while the
 * start runs reads the payload too. A later `start()` reads `null`. SSR loader
 * plugins read it to skip the post-hydration loader run (#596).
 */
export function getHydrationState(
  router: Router,
): SerializedRouterState | null {
  return scratchpad.get(router) ?? null;
}

/**
 * Deposits `state` for `router` and returns what puts the previous value back.
 * `hydrateRouter` and `completeHydration()` call what it returns in `finally`,
 * so a nested call restores the outer payload instead of clearing it.
 */
export function depositHydrationState(
  router: Router,
  state: SerializedRouterState,
): () => void {
  const previous = getHydrationState(router);

  scratchpad.set(router, state);

  return () => {
    scratchpad.set(router, previous);
  };
}
