import { onCleanup } from "solid-js";
import { createStore, reconcile } from "solid-js/store";

import type { RouterSource } from "@real-router/sources";

/**
 * Bridges a `RouterSource<T>` into a Solid store (`createStore` + `reconcile`).
 *
 * Unlike `createSignalFromSource` (whole-value replacement via `===`), this
 * bridge uses `reconcile` on every emit so **unchanged nested paths retain
 * their object identity**. Components that read only `state.route.name` will
 * not re-run when `state.route.params` changes — granular reactivity without
 * manual memoisation.
 *
 * **Ownership**: calls `onCleanup` — must be called inside a reactive owner
 * (component body or `createRoot`). Same contract as `createSignalFromSource`.
 *
 * The store starts at the snapshot read here. A source of
 * `@real-router/sources` notifies its listener of a snapshot its first
 * subscribe changes (`BaseSource.subscribe`), so no read follows the
 * subscribe.
 */
export function createStoreFromSource<T extends object>(
  source: RouterSource<T>,
): T {
  const initialSnapshot = source.getSnapshot();
  const [state, setState] = createStore<T>({ ...initialSnapshot });

  // The snapshot the store last took. A store mounted while its source is
  // notifying — a component shown on that source's change — is called with the
  // snapshot it was built from: `BaseSource` also calls a listener added during
  // the notification. `reconcile` would write nothing for it; the reference
  // check skips the walk.
  let lastSnapshot: T = initialSnapshot;

  const unsubscribe = source.subscribe(() => {
    const nextSnapshot = source.getSnapshot();

    if (nextSnapshot === lastSnapshot) {
      return;
    }

    lastSnapshot = nextSnapshot;
    setState(reconcile(nextSnapshot));
  });

  onCleanup(unsubscribe);

  return state;
}
