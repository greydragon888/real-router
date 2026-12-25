import { errorCodes, RouterError } from "@real-router/core";
import {
  distinctUntilChanged,
  events$,
  filter,
  map,
  state$,
  takeUntil,
} from "@real-router/rx";

import { store } from "../../../../shared/store";
import { idOf } from "./params";

import type { Router, State } from "@real-router/core";
import type { RouterEvent, RxObservable } from "@real-router/rx";

/** Whether a navigation is pending: it started, and its guards still run. */
export const PENDING_KEY = "navigation:pending";

/** The last refused navigation, until the next one starts. */
export const REFUSAL_KEY = "navigation:refusal";

/** The router's events, newest first. */
export const EVENTS_KEY = "navigation:events";

const EVENTS_KEPT = 8;

export interface Refusal {
  path: string;
  /** The code of the router's refusal; the name of an error a guard threw. */
  code: string;
}

export interface LoggedEvent {
  id: number;
  type: RouterEvent["type"];
  /** The path the event is about, and an error's code or name. */
  detail: string;
}

/** Emits when the router stops: every stream of the app ends there. */
export function stopped$(router: Router): RxObservable<RouterEvent> {
  return events$(router).pipe(filter((event) => event.type === "ROUTER_STOP"));
}

const TITLES: Record<string, ((route: State) => string) | undefined> = {
  home: () => "Home",
  users: () => "Users",
  user: (route) => `User #${idOf(route)}`,
  reports: () => "Reports",
  admin: () => "Admin",
};

/** The tab's title on `route`. */
export function titleOf(route: State): string {
  const page = TITLES[route.name]?.(route) ?? "Page not found";

  return `${page} — Rx Streams`;
}

const SETTLED = new Set<RouterEvent["type"]>([
  "TRANSITION_SUCCESS",
  "TRANSITION_ERROR",
  "TRANSITION_CANCEL",
]);

// What a guard throws — its request failed, say — arrives as it was thrown,
// with no `code`.
function codeOf(error: Error): string {
  return error instanceof RouterError ? error.code : error.name;
}

function detailOf(event: RouterEvent): string {
  switch (event.type) {
    case "ROUTER_START":
    case "ROUTER_STOP": {
      return "";
    }
    case "TRANSITION_ERROR": {
      return `${event.toState?.path ?? ""} ${codeOf(event.error)}`.trim();
    }
    default: {
      return event.toState.path;
    }
  }
}

function logged(): LoggedEvent[] {
  return (store.get(EVENTS_KEY) as LoggedEvent[] | undefined) ?? [];
}

let lastEventId = 0;

/**
 * Feeds the store and the tab's title from the router's streams, with the
 * package's own operators. Connect before `start()`, so the start is seen
 * too. Each stream ends when the router stops.
 */
export function connectStreams(
  router: Router,
  doc: Pick<Document, "title">,
): void {
  const stop$ = stopped$(router);

  // Pending from a navigation's start until it succeeds, fails or is
  // cancelled. A navigation that overtakes another cancels it first, then
  // starts: the flag drops and rises again in the same tick.
  events$(router)
    .pipe(
      filter(
        (event) => event.type === "TRANSITION_START" || SETTLED.has(event.type),
      ),
      map((event) => event.type === "TRANSITION_START"),
      takeUntil(stop$),
    )
    .subscribe((pending) => {
      store.set(PENDING_KEY, pending);
    });

  // The last refusal, until the next navigation starts. Navigating to the
  // page on screen fails too, with SAME_STATES, and is no refusal.
  events$(router)
    .pipe(
      filter(
        (event) =>
          event.type === "TRANSITION_START" ||
          (event.type === "TRANSITION_ERROR" &&
            codeOf(event.error) !== errorCodes.SAME_STATES),
      ),
      map((event): Refusal | null =>
        event.type === "TRANSITION_ERROR"
          ? { path: event.toState?.path ?? "", code: codeOf(event.error) }
          : null,
      ),
      takeUntil(stop$),
    )
    .subscribe((refusal) => {
      store.set(REFUSAL_KEY, refusal);
    });

  events$(router)
    .pipe(
      map((event) => ({ type: event.type, detail: detailOf(event) })),
      takeUntil(stop$),
    )
    .subscribe((event) => {
      lastEventId += 1;
      // A new array each time: the log is read through
      // useSyncExternalStore, which compares snapshots by reference.
      store.set(
        EVENTS_KEY,
        [{ id: lastEventId, ...event }, ...logged()].slice(0, EVENTS_KEPT),
      );
    });

  // A change of the query alone keeps the title, and the tab is not
  // written again.
  state$(router)
    .pipe(
      map(({ route }) => titleOf(route)),
      distinctUntilChanged(),
      takeUntil(stop$),
    )
    .subscribe((title) => {
      doc.title = title;
    });
}
