import type { State } from "@real-router/core";

/**
 * Context handed to a route-enter handler for a navigation the gate lets
 * through. `previousRoute` is **non-nullable** — the gate is the sole bridge
 * from the nullable route snapshot (`{ route?, previousRoute? }`) to this
 * non-nullable contract (#1218).
 */
export interface RouteEnterContext {
  /** The route that was just activated. */
  route: State;
  /** The route that was active immediately before this navigation. */
  previousRoute: State;
}

/**
 * Decision closure returned by {@link createRouteEnterGate}.
 *
 * Given the already-unwrapped route snapshot (adapters own the reactive
 * unwrap) and the per-call `skipSameRoute` flag, returns the
 * {@link RouteEnterContext} to dispatch — or `null` to skip. Stateful: it
 * holds the state it handled last for the dedupe arm.
 */
export type RouteEnterGate = (
  route: State | undefined,
  previousRoute: State | undefined,
  skipSameRoute: boolean,
) => RouteEnterContext | null;

/**
 * Builds the framework-agnostic route-enter guard gate shared by every
 * adapter's `useRouteEnter` / `injectRouteEnter` (#1435). Each adapter owns
 * only the reactive effect wiring + snapshot unwrap + dispatch; this closure
 * owns the canonical guard superset and the dedupe state.
 *
 * Guard order (behavior-neutral superset of all six adapters):
 *
 *   1. `!route` — no committed route yet (svelte SSR / pre-start; a no-op for
 *      the other adapters, whose `route` is defined by the time they call in).
 *   2. skip-initial — `!route.transition.from`: the first commit from
 *      `router.start()` is not an "entry".
 *   3. same-route skip — `route.transition.from === route.name` (query-only /
 *      sort-filter navigations), gated by the per-call `skipSameRoute`.
 *   4. dedupe — one transition dispatches at most once. React StrictMode runs
 *      the effect twice over one state, and a page that stays through
 *      `routes.replace()` comes back as a new state with the `transition` it
 *      had: nobody entered it again (#2946).
 *   5. `!previousRoute` — the sole guard for the non-nullable
 *      `RouteEnterContext.previousRoute` contract (#1218: reachable via a
 *      Provider mounted after a navigation / an `<Activity>` catch-up, where
 *      the source snapshot carries `previousRoute: undefined`). The state is
 *      handled all the same, unless it comes again with a `previousRoute`: a
 *      source that caught up with it ahead of its announcement tells it twice.
 *
 * **`skipSameRoute` is a per-call argument, not a factory option** — React
 * holds the returned closure in a `useRef` so its dedupe state survives
 * StrictMode effect re-runs; a factory option would force a fresh gate (and
 * reset that state) on an options flip. Threading it per-call lets the same
 * gate honor the flip without losing it.
 *
 * The gate **returns** the context and does not dispatch — dispatch stays
 * adapter-side (React/Preact via a latest-handler ref, others via a
 * capture-at-init handler). Framework pre-gates (e.g. Vue's `<KeepAlive>`
 * `isDeactivated`, #1221) compose *before* this gate and stay adapter-side.
 */
export function createRouteEnterGate(): RouteEnterGate {
  let lastHandledRoute: State | null = null;
  // `lastHandledRoute` while no `previousRoute` has come with it.
  let unanswered: State | null = null;

  return (route, previousRoute, skipSameRoute) => {
    if (!route) {
      return null;
    }

    // `?.` on a field the type declares required, because core's commit door
    // commits a foreign State's ABSENT `transition` rather than fabricating one
    // (#1792 / #1976) — measured, the flat read threw here. Absent means "no
    // origin known", the answer this gate already gives a first navigation.
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- the required field is genuinely absent on a foreign committed State
    if (!route.transition?.from) {
      return null;
    }

    if (skipSameRoute && route.transition.from === route.name) {
      return null;
    }

    if (
      lastHandledRoute?.transition === route.transition &&
      route !== unanswered
    ) {
      return null;
    }

    lastHandledRoute = route;
    unanswered = previousRoute ? null : route;

    return previousRoute ? { route, previousRoute } : null;
  };
}
