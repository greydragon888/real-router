import {
  createActiveNameSelector,
  createRouteSource,
} from "@real-router/sources";
import { batch, createSignal, getListener, onCleanup } from "solid-js";

import { createSignalFromSource } from "./createSignalFromSource";

import type { Router } from "@real-router/core";
import type { RouteSnapshot } from "@real-router/sources";
import type { Accessor } from "solid-js";

interface Reader {
  readonly track: () => void;
  readonly invalidate: () => void;
  readonly unsubscribe: () => void;
  readers: number;
}

/**
 * The route signal and the `routeSelector` of one `RouterProvider` (#2947).
 *
 * `routeSelector(name)` answers `isActive(name)` of the shared
 * {@link createActiveNameSelector}, whose docblock says when that answer is
 * cached and when core is asked. `""` answers `false`, as core does, without
 * asking anything. A read inside a tracking scope holds the name on the
 * selector; a read outside one holds nothing.
 *
 * The selector's notification only marks a held name. The marked names reach
 * their readers in the Solid batch that writes the route signal, or, on an
 * emission the route source does not pass on, in the batch of a router
 * listener subscribed after it. A computation that batch re-runs therefore
 * sees the route signal and every answer already written: a subtree shown on
 * an answer mounts after the route signal is, and link classes are written
 * before the user effects the batch re-runs.
 *
 * ⚠ The selector is held on the root name `""`, whose answer asks core
 * nothing, from before the route source subscribes until cleanup, so its
 * router listener runs ahead of the route source's. The hold's listener is
 * created per call: the selector keeps one entry per listener function.
 *
 * ⚠ A provider created during an emission, before the selector's listener has
 * run in it, receives that emission's marks only on the next one: its own
 * listeners are not in the list core calls for the emission under way.
 *
 * ⚠ With no ErrorBoundary above it, a computation that throws in the batch
 * makes Solid drop the rest of the batch, and the writes of later emissions
 * never queue the dropped computations again.
 *
 * ⚠ A name is released one microtask after its last reader's cleanup, and only
 * if no read came back: a computation re-runs as cleanup-then-read, and
 * releasing at once would unsubscribe and subscribe the name again on every
 * re-run, asking core again for a name nobody else holds.
 */
export function createRouteSelector(router: Router): {
  routeSignal: Accessor<RouteSnapshot>;
  routeSelector: (routeName: string) => boolean;
} {
  const selector = createActiveNameSelector(router);
  const readersByName = new Map<string, Reader>();
  const marked = new Set<Reader>();

  onCleanup(selector.subscribe("", () => {}));
  onCleanup(() => {
    for (const entry of readersByName.values()) {
      entry.unsubscribe();
    }
  });

  const deliver = (): void => {
    for (const entry of marked) {
      entry.invalidate();
    }

    marked.clear();
  };

  const routeSource = createRouteSource(router);
  const routeSignal = createSignalFromSource({
    getSnapshot: () => routeSource.getSnapshot(),
    subscribe: (listener) =>
      routeSource.subscribe(() => {
        batch(() => {
          listener();
          deliver();
        });
      }),
  });

  onCleanup(
    router.subscribe(() => {
      // Core only logs a listener's throw. Rethrown, it reaches the global
      // handlers, as a throw from the route source's batch does.
      try {
        batch(deliver);
      } catch (error) {
        queueMicrotask(() => {
          throw error;
        });
      }
    }),
  );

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

    if (getListener() !== null) {
      let entry = readersByName.get(routeName);

      if (entry === undefined) {
        const [track, invalidate] = createSignal(undefined, { equals: false });
        const created: Reader = {
          track,
          invalidate,
          unsubscribe: selector.subscribe(routeName, () => {
            marked.add(created);
          }),
          readers: 0,
        };

        entry = created;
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
