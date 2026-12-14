import { UNKNOWN_ROUTE } from "@real-router/core";

import type { Router, State } from "@real-router/core";

/**
 * What a commit does while the address is held (#3234):
 *
 * - `"hold"` — the commit is the first since the hold, or one of the state
 *   that commit made; it writes no URL.
 * - `"end"` — the commit moves the router to another state. It writes as any
 *   commit does, and the hold is over.
 * - `undefined` — nothing is held.
 */
export type AddressHoldVerdict = "hold" | "end" | undefined;

export interface AddressHold {
  /**
   * The `holdAddress` router extension: holds the router's next commit, and
   * each later commit of that state, until the function it returns runs or
   * the router commits another state.
   */
  readonly holdAddress: () => () => void;

  /** The verdict a commit of `toState` would get now; changes nothing. */
  readonly peek: (toState: State) => AddressHoldVerdict;

  /** Asked by `onTransitionSuccess` before it writes the history entry. */
  readonly verdict: (toState: State) => AddressHoldVerdict;
}

/** A hold one `holdAddress()` call made. */
interface Hold {
  state: State | undefined;
}

/**
 * Holds the address bar while `hydrateRouter` shows the server's state at an
 * address that shows another (`@real-router/ssr-utils`, #3234): the page the
 * server rendered is committed without writing its URL, and
 * `completeHydration()` moves the router to the address after the first
 * render.
 *
 * Two states are the same state when they name the same route with the same
 * params and query; two not-found states, when their paths are equal too.
 * `onRelease` runs when a hold ends by its release rather than by a commit
 * of another state.
 */
export function createAddressHold(
  router: Router,
  onRelease?: () => void,
): AddressHold {
  let current: Hold | undefined;

  const sameState = (toState: State, held: State): boolean =>
    held.name === UNKNOWN_ROUTE
      ? toState.name === UNKNOWN_ROUTE && toState.path === held.path
      : router.areStatesEqual(toState, held, false);

  return {
    holdAddress: () => {
      const hold: Hold = { state: undefined };

      current = hold;

      return () => {
        if (current === hold) {
          current = undefined;
          onRelease?.();
        }
      };
    },
    peek: (toState) => {
      if (current === undefined) {
        return;
      }

      return current.state === undefined || sameState(toState, current.state)
        ? "hold"
        : "end";
    },
    verdict: (toState) => {
      if (current === undefined) {
        return;
      }

      if (current.state === undefined || sameState(toState, current.state)) {
        current.state = toState;

        return "hold";
      }

      current = undefined;

      return "end";
    },
  };
}
