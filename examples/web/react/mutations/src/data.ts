import { api } from "../../../../shared/api";
import { store } from "../../../../shared/store";

import type { SaveUserResult, UserInput } from "../../../../shared/api";
import type { Params, Router, State } from "@real-router/core";

/** The `:id` of a user route, or `""` when it is not a string. */
export function userId(params: Params): string {
  return typeof params.id === "string" ? params.id : "";
}

/** The store keys: the loads write them, and the pages read them. */
export const USERS_KEY = "users";

export function userKey(id: string): string {
  return `user:${id}`;
}

/** The key of the error a failed load of `key` leaves for its page. */
export function errorKey(key: string): string {
  return `${key}:error`;
}

/** A piece of data a screen shows: its store key and how to load it. */
interface ScreenData {
  key: string;
  load: (signal: AbortSignal) => Promise<unknown>;
}

const usersData: ScreenData = {
  key: USERS_KEY,
  load: (signal) => api.getUsers(signal),
};

/** What the screen of `state` shows: the list, and the user that is open. */
function screenData(state: State): ScreenData[] {
  if (state.name === "users") {
    return [usersData];
  }

  if (state.name === "users.user") {
    const id = userId(state.params);

    return [
      usersData,
      { key: userKey(id), load: (signal) => api.getUser(id, signal) },
    ];
  }

  return [];
}

/** The requests sent, newest first. */
export const REQUESTS_KEY = "requests";

const REQUESTS_KEPT = 8;

export type RequestStatus =
  "pending" | "done" | "aborted" | "failed" | "refused";

export interface DataRequest {
  id: number;
  label: string;
  status: RequestStatus;
}

let lastRequestId = 0;

function requests(): DataRequest[] {
  return (store.get(REQUESTS_KEY) as DataRequest[] | undefined) ?? [];
}

function startRequest(label: string): number {
  lastRequestId += 1;

  const request: DataRequest = { id: lastRequestId, label, status: "pending" };

  // A new array each time: the pages read the list through
  // useSyncExternalStore, which compares snapshots by reference.
  store.set(REQUESTS_KEY, [request, ...requests()].slice(0, REQUESTS_KEPT));

  return request.id;
}

function finishRequest(id: number, status: RequestStatus): void {
  store.set(
    REQUESTS_KEY,
    requests().map((request) =>
      request.id === id ? { ...request, status } : request,
    ),
  );
}

/**
 * The controller of the last load of each key. A newer load of the key aborts
 * it, which does nothing to a load that has finished.
 */
const lastLoads = new Map<string, AbortController>();

/**
 * Loads `data` into the store. A newer load of the same key aborts this one,
 * and so does `signal`. An aborted load writes nothing and does not reject; a
 * failed one leaves its message for the page and rejects.
 */
async function loadInto(
  { key, load }: ScreenData,
  signal?: AbortSignal,
): Promise<void> {
  lastLoads.get(key)?.abort();

  const controller = new AbortController();
  const loadSignal = signal
    ? AbortSignal.any([signal, controller.signal])
    : controller.signal;

  lastLoads.set(key, controller);
  store.set(errorKey(key), null);

  const id = startRequest(key);

  try {
    // `null` keeps a missing user in the store: `undefined` reads as not
    // loaded yet.
    store.set(key, (await load(loadSignal)) ?? null);
    finishRequest(id, "done");
  } catch (error: unknown) {
    if (loadSignal.aborted) {
      finishRequest(id, "aborted");

      return;
    }

    store.set(
      errorKey(key),
      error instanceof Error ? error.message : String(error),
    );
    finishRequest(id, "failed");

    throw error;
  }
}

/**
 * Loads what the screen of `state` shows and the store does not hold yet.
 *
 * `signal` is the hook's: it aborts when the next navigation commits. The
 * hook returns the load, so lifecycle-plugin reports a failed one to the
 * router's logger.
 */
export function loadScreen(
  state: State,
  signal: AbortSignal,
): Promise<unknown> | undefined {
  const missing = screenData(state).filter(
    ({ key }) => store.get(key) === undefined,
  );

  if (missing.length === 0) {
    return undefined;
  }

  return Promise.all(missing.map((data) => loadInto(data, signal)));
}

/**
 * Refreshes the keys a save makes stale. The screen on show when the save
 * answers requests each of its stale keys again, keeping the old value on the
 * screen until the new one arrives, and aborting a load of the key still in
 * flight, which read the data before the save. A stale key the screen does
 * not show leaves the store, so the screen that shows it next loads it.
 */
function refresh(router: Router, staleKeys: readonly string[]): void {
  const state = router.getState();
  const shown = state ? screenData(state) : [];

  for (const key of staleKeys) {
    const data = shown.find((candidate) => candidate.key === key);

    if (data === undefined) {
      store.set(key, undefined);
    } else {
      // A failure is in the store for the page; nothing waits for the load.
      loadInto(data).catch(() => undefined);
    }
  }
}

/**
 * Saves user `id`. The save is not a navigation: the router takes no part, a
 * navigation does not abort it, and the URL stays as it is. Once the API saves
 * the user, the list and the user are stale and refresh; a refused save
 * answers its field errors and changes nothing.
 */
export async function saveUser(
  router: Router,
  id: string,
  input: UserInput,
): Promise<SaveUserResult> {
  const requestId = startRequest(`save ${userKey(id)}`);
  let result: SaveUserResult;

  try {
    result = await api.updateUser(id, input);
  } catch (error: unknown) {
    finishRequest(requestId, "failed");

    throw error;
  }

  finishRequest(requestId, result.ok ? "done" : "refused");

  if (result.ok) {
    refresh(router, [USERS_KEY, userKey(id)]);
  }

  return result;
}
