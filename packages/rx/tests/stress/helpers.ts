import { createRouter } from "@real-router/core";

import { RxObservable } from "../../src/RxObservable";

import type { Observer } from "../../src/types";
import type { Router } from "@real-router/core";

export function createControllableSource<T>(): {
  observable: RxObservable<T>;
  emit: (value: T) => void;
  complete: () => void;
  error: (err: unknown) => void;
  /** Subscriptions the source still holds: a teardown that never ran leaves its observer here. */
  observerCount: () => number;
} {
  const observers: Observer<T>[] = [];

  const observable = new RxObservable<T>((observer) => {
    observers.push(observer);

    return () => {
      const idx = observers.indexOf(observer);

      if (idx !== -1) {
        observers.splice(idx, 1);
      }
    };
  });

  // Broadcast over a snapshot: a terminal complete()/error() now runs each
  // subscription's teardown synchronously (which splices `observers`), so
  // iterating the live array would skip observers. Mirrors RxJS Subject, which
  // copies its observer list before emitting for this exact reason.
  return {
    observable,
    observerCount: () => observers.length,
    emit: (value: T) => {
      const snapshot = [...observers];

      for (const obs of snapshot) {
        obs.next?.(value);
      }
    },
    complete: () => {
      const snapshot = [...observers];

      for (const obs of snapshot) {
        obs.complete?.();
      }
    },
    error: (err: unknown) => {
      const snapshot = [...observers];

      for (const obs of snapshot) {
        obs.error?.(err);
      }
    },
  };
}

export function createStressRouter(
  routeCount = 10,
  limits?: NonNullable<Parameters<typeof createRouter>[1]>["limits"],
): {
  router: Router;
  routes: string[];
} {
  const routes = Array.from({ length: routeCount }, (_, i) => ({
    name: `route${i}`,
    path: `/route${i}`,
  }));

  const router = createRouter(
    routes,
    limits === undefined
      ? { defaultRoute: "route0" }
      : { defaultRoute: "route0", limits },
  );

  return { router, routes: routes.map((r) => r.name) };
}

export function emitBurst<T>(emit: (value: T) => void, values: T[]): void {
  for (const value of values) {
    emit(value);
  }
}

export async function emitAsync<T>(
  emit: (value: T) => void,
  values: T[],
  delayMs: number,
): Promise<void> {
  for (const value of values) {
    emit(value);
    await new Promise((resolve) => {
      setTimeout(resolve, delayMs);
    });
  }
}
