import { observable } from "@real-router/rx";
import {
  distinctUntilChanged,
  EMPTY,
  from,
  map,
  Observable,
  switchMap,
  takeUntil,
} from "rxjs";

import { api } from "../../../../shared/api";
import { store } from "../../../../shared/store";
import { idOf, queryOf } from "./params";
import { stopped$ } from "./streams";

import type { User } from "../../../../shared/api";
import type { Router, State } from "@real-router/core";

/** What a request left in the store: its data, or why it failed. */
export type Loaded<T> =
  { status: "done"; value: T } | { status: "failed"; error: string };

/** The requests sent, newest first. */
export const REQUESTS_KEY = "requests";

const REQUESTS_KEPT = 5;

export type RequestStatus = "loading" | "done" | "aborted" | "failed";

export interface DataRequest {
  id: number;
  key: string;
  status: RequestStatus;
}

/** What a page needs: the store key it reads, and the request that fills it. */
interface Needed {
  key: string;
  send: (signal: AbortSignal) => Promise<unknown>;
}

export function usersKey(q: string): string {
  return `users?q=${q}`;
}

export function userKey(id: string): string {
  return `users/${id}`;
}

/** The users whose name or role holds `q`, case ignored. */
async function searchUsers(q: string, signal: AbortSignal): Promise<User[]> {
  const text = q.toLowerCase();
  const users = await api.getUsers(signal);

  return users.filter(
    (user) =>
      user.name.toLowerCase().includes(text) ||
      user.role.toLowerCase().includes(text),
  );
}

function neededBy(route: State): Needed | undefined {
  if (route.name === "users") {
    const q = queryOf(route);

    return { key: usersKey(q), send: (signal) => searchUsers(q, signal) };
  }

  if (route.name === "user") {
    const id = idOf(route);

    return { key: userKey(id), send: (signal) => api.getUser(id, signal) };
  }

  return undefined;
}

function requests(): DataRequest[] {
  return (store.get(REQUESTS_KEY) as DataRequest[] | undefined) ?? [];
}

let lastRequestId = 0;

function startRequest(key: string): number {
  lastRequestId += 1;

  const request: DataRequest = { id: lastRequestId, key, status: "loading" };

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
 * A request as an observable: it is sent on subscribe and aborted on an
 * unsubscribe that comes first — what `switchMap` does to the request of a
 * page the user has left.
 *
 * A failure is a value, not an error: an error would end the chain, and no
 * later navigation would load anything.
 */
function load({
  key,
  send,
}: Needed): Observable<{ key: string; loaded: Loaded<unknown> }> {
  return new Observable((subscriber) => {
    const controller = new AbortController();
    const id = startRequest(key);

    send(controller.signal).then(
      (value) => {
        finishRequest(id, "done");
        subscriber.next({ key, loaded: { status: "done", value } });
        subscriber.complete();
      },
      (error: unknown) => {
        if (controller.signal.aborted) {
          finishRequest(id, "aborted");

          return;
        }

        finishRequest(id, "failed");
        subscriber.next({
          key,
          loaded: {
            status: "failed",
            error: error instanceof Error ? error.message : String(error),
          },
        });
        subscriber.complete();
      },
    );

    return () => {
      controller.abort();
    };
  });
}

/**
 * Loads what the page on screen needs, through RxJS: `observable(router)`
 * hands the router's state to `from()`.
 *
 * A navigation that keeps the key — another tab of the same user — sends
 * nothing. A new key aborts the request in flight, and so does leaving for a
 * page that needs none. The store keeps what each key loaded, so a page seen
 * before shows it while it loads again. The chain ends when the router stops.
 */
export function connectData(router: Router): void {
  from(observable(router))
    .pipe(
      map(({ route }) => neededBy(route)),
      distinctUntilChanged((previous, next) => previous?.key === next?.key),
      switchMap((needed) => (needed ? load(needed) : EMPTY)),
      takeUntil(from(stopped$(router))),
    )
    .subscribe(({ key, loaded }) => {
      store.set(key, loaded);
    });
}
