import { getRoutesApi } from "@real-router/core/api";

import { store } from "../../../../shared/store";
import { privateRoutes } from "./privateRoutes";
import { openReturnTo } from "./returnTo";
import { EXPIRED_KEY, SESSION_KEY } from "./session";

import type { Session } from "../../../../shared/api";
import type { State } from "@real-router/core";
import type { Router } from "@real-router/core/types";

/**
 * Starts the app's side of `session`: the private tree replaces the public
 * one, and the page `?returnTo` names opens — the one the visitor was on when
 * the API ended the previous session, its query included.
 */
export function startSession(router: Router, session: Session): Promise<State> {
  // Read before the swap: the sign-in page leaves with the public tree.
  const returnTo = router.getState()?.search.returnTo;

  store.set(SESSION_KEY, session);
  store.set(EXPIRED_KEY, false);
  // `replace()`, not `clear() + add()`: the router is running, so the swap
  // has to be atomic and has to notify subscribers.
  getRoutesApi(router).replace(privateRoutes);

  return openReturnTo(router, returnTo);
}
