import { getRoutesApi } from "@real-router/core/api";

import { api, SessionExpiredError } from "../../../../shared/api";
import { store } from "../../../../shared/store";
import { cache } from "./cache";
import { publicRoutes } from "./publicRoutes";
import { finishRequest, startRequest } from "./requests";

import type { Session } from "../../../../shared/api";
import type { Router } from "@real-router/core/types";

/** The session the app signed in with, or `null`. */
export const SESSION_KEY = "session";

/** `true` while the sign-in page is open because the API ended the session. */
export const EXPIRED_KEY = "session:expired";

export function currentSession(): Session | null {
  return (store.get(SESSION_KEY) as Session | null | undefined) ?? null;
}

/**
 * Ends the session on the app's side: drops it and the data it loaded, and
 * puts the public tree in place. The page on screen leaves with the private
 * tree, so a navigation follows.
 */
function endSession(router: Router): void {
  store.set(SESSION_KEY, null);
  cache.clear();
  getRoutesApi(router).replace(publicRoutes);
}

/** Signs out: the API ends the session, and home opens. */
export async function signOut(router: Router): Promise<void> {
  const session = currentSession();

  if (session) {
    api.endSession(session.token);
  }

  endSession(router);
  await router.navigate("home");
}

/**
 * What a 401 does. Only a 401 of the current session counts: every request
 * the ended session had in flight answers one, and on a slow network a
 * request of an earlier session can answer one after the next sign-in. The
 * first one ends the session and opens sign-in with the page on screen — path
 * and query — in `?returnTo`, in place of the page's history entry.
 */
function sessionExpired(router: Router, token: string): void {
  if (currentSession()?.token !== token) {
    return;
  }

  const returnTo = router.getState()?.path;

  endSession(router);
  store.set(EXPIRED_KEY, true);
  router.navigate("login", {}, { returnTo }, { replace: true }).catch(() => {
    // A navigation started meanwhile cancels this one.
  });
}

/**
 * Sends `send` with the current session's token, under `label` in the
 * requests log. The one place that reads a 401: it ends the session, and the
 * request rejects with `SessionExpiredError`. Without a session nothing is
 * sent.
 */
export async function authorized<T>(
  router: Router,
  label: string,
  send: (signal?: AbortSignal) => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  const session = currentSession();

  if (session === null) {
    throw new SessionExpiredError();
  }

  const id = startRequest(label);

  try {
    const answer = await api.authorized(session.token, send(signal));

    finishRequest(id, "done");

    return answer;
  } catch (error: unknown) {
    if (error instanceof SessionExpiredError) {
      finishRequest(id, "401");
      sessionExpired(router, session.token);
    } else {
      finishRequest(id, signal?.aborted ? "aborted" : "failed");
    }

    throw error;
  }
}
