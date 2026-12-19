import { api } from "../../../../shared/api";
import { store } from "../../../../shared/store";

import type { Params, PluginFactory, State } from "@real-router/core";

/** The `:id` of an order route, or `""` when it is not a string. */
export function orderId(params: Params): string {
  return typeof params.id === "string" ? params.id : "";
}

/** The store keys: the plugin loads under them, and the pages read them. */
export const ORDERS_KEY = "orders";

export function orderKey(id: string): string {
  return `order:${id}`;
}

export function paymentsKey(id: string): string {
  return `payments:${id}`;
}

/** The key of the error a failed load of `key` leaves for its page. */
export function errorKey(key: string): string {
  return `${key}:error`;
}

/** What a route segment loads for a state, and under which store key. */
export interface SegmentData {
  key: (state: State) => string;
  load: (state: State, signal: AbortSignal) => Promise<unknown>;
}

/** The data of each level, by segment name. */
export const segmentData: Readonly<Record<string, SegmentData>> = {
  orders: {
    key: () => ORDERS_KEY,
    load: (_state, signal) => api.getOrders(signal),
  },
  "orders.order": {
    key: (state) => orderKey(orderId(state.params)),
    load: (state, signal) => api.getOrder(orderId(state.params), signal),
  },
  "orders.order.payments": {
    key: (state) => paymentsKey(orderId(state.params)),
    load: (state, signal) => api.getPayments(orderId(state.params), signal),
  },
};

/** The requests sent, newest first. */
export const REQUESTS_KEY = "requests";

const REQUESTS_KEPT = 6;

export type RequestStatus = "loading" | "done" | "aborted" | "failed";

export interface DataRequest {
  id: number;
  key: string;
  status: RequestStatus;
}

let lastRequestId = 0;

function requests(): DataRequest[] {
  return (store.get(REQUESTS_KEY) as DataRequest[] | undefined) ?? [];
}

function startRequest(key: string): number {
  lastRequestId += 1;

  const request: DataRequest = { id: lastRequestId, key, status: "loading" };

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
 * Loads `key` unless the store holds it. An aborted load leaves no error, and
 * a failed one leaves its message for the page; neither rejects, since
 * nothing waits for the load.
 */
async function loadInto(
  key: string,
  load: () => Promise<unknown>,
  signal: AbortSignal,
): Promise<void> {
  if (store.get(key) !== undefined) {
    return;
  }

  store.set(errorKey(key), null);

  const id = startRequest(key);

  try {
    // `null` keeps a missing order in the store: `undefined` reads as not
    // loaded yet.
    store.set(key, (await load()) ?? null);
    finishRequest(id, "done");
  } catch (error: unknown) {
    if (signal.aborted) {
      finishRequest(id, "aborted");

      return;
    }

    store.set(
      errorKey(key),
      error instanceof Error ? error.message : String(error),
    );
    finishRequest(id, "failed");
  }
}

/**
 * Loads the data of every segment a navigation activates, once it commits.
 *
 * A navigation activates the segments that change: a deep link all of them,
 * another order the order and its tab, another tab only the tab. A segment
 * the navigation keeps is not loaded again. Each load runs on a signal of its
 * segment, which aborts when a later commit deactivates the segment — leaving
 * it, or entering it again with other params — and when the router stops.
 */
export function segmentDataPluginFactory(
  data: Readonly<Record<string, SegmentData>>,
): PluginFactory {
  return () => {
    const controllers = new Map<string, AbortController>();

    const abort = (segment: string): void => {
      controllers.get(segment)?.abort();
      controllers.delete(segment);
    };

    const abortAll = (): void => {
      for (const controller of controllers.values()) {
        controller.abort();
      }

      controllers.clear();
    };

    return {
      onTransitionSuccess(toState) {
        const { activated, deactivated } = toState.transition.segments;

        // A segment entered again with other params is in both lists: its
        // load is aborted here and started again below.
        for (const segment of deactivated) {
          abort(segment);
        }

        for (const segment of activated) {
          const segmentLoad = data[segment] as SegmentData | undefined;

          if (segmentLoad === undefined) {
            continue;
          }

          const controller = new AbortController();

          controllers.set(segment, controller);
          void loadInto(
            segmentLoad.key(toState),
            () => segmentLoad.load(toState, controller.signal),
            controller.signal,
          );
        }
      },
      onStop: abortAll,
      teardown: abortAll,
    };
  };
}
