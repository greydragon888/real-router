import {
  createActiveNameSelector,
  createRouteSource,
} from "@real-router/sources";
import { createSignal, getObserver, onCleanup } from "solid-js";

import { createSignalFromSource } from "./createSignalFromSource";

import type { Router } from "@real-router/core";
import type { RouteSnapshot } from "@real-router/sources";
import type { Accessor } from "solid-js";

interface Reader {
  readonly track: () => void;
  readonly unsubscribe: () => void;
  readers: number;
}

/**
 * The route signal and the `routeSelector` of one `RouterProvider` (#2947).
 *
 * `routeSelector(name)` answers `isActive(name)` of the shared
 * {@link createActiveNameSelector}. A read inside a tracking scope holds the
 * name on the selector; a read outside one holds nothing.
 *
 * The route signal and the changed names are written during one emission of the
 * router, and Solid runs their readers in the flush after it: a computation
 * sees every one of them written.
 *
 * A name is released one microtask after its last reader's cleanup, and only
 * if no read came back: a computation re-runs as cleanup-then-read.
 */
export function createRouteSelector(router: Router): {
  routeSignal: Accessor<RouteSnapshot>;
  routeSelector: (routeName: string) => boolean;
} {
  const selector = createActiveNameSelector(router);
  const readersByName = new Map<string, Reader>();

  onCleanup(() => {
    for (const entry of readersByName.values()) {
      entry.unsubscribe();
    }
  });

  const routeSignal = createSignalFromSource(createRouteSource(router));

  const releaseIfUnread = (routeName: string, entry: Reader): void => {
    if (entry.readers === 0 && readersByName.get(routeName) === entry) {
      readersByName.delete(routeName);
      entry.unsubscribe();
    }
  };

  const routeSelector = (routeName: string): boolean => {
    if (routeName === "") {
      return false;
    }

    if (getObserver() !== null) {
      let entry = readersByName.get(routeName);

      if (entry === undefined) {
        const [track, invalidate] = createSignal(undefined, {
          equals: false,
          ownedWrite: true,
        });

        entry = {
          track,
          unsubscribe: selector.subscribe(routeName, () => {
            invalidate();
          }),
          readers: 0,
        };
        readersByName.set(routeName, entry);
      }

      const reader = entry;

      reader.readers++;
      onCleanup(() => {
        reader.readers--;
        queueMicrotask(() => {
          releaseIfUnread(routeName, reader);
        });
      });

      reader.track();
    }

    return selector.isActive(routeName);
  };

  return { routeSignal, routeSelector };
}
