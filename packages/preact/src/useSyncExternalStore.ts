import { useEffect, useState } from "preact/hooks";

/**
 * Polyfill for React's useSyncExternalStore.
 *
 * Preact does not provide a native useSyncExternalStore.
 * This implementation uses useState + useEffect to subscribe
 * to external stores.
 *
 * Race condition handling: the value may change between
 * `useState(getSnapshot)` (render) and `useEffect` (commit).
 * We synchronize by calling `setValue(getSnapshot())` before
 * subscribing in the effect.
 *
 * Preact's state setter skips the re-render when the snapshot is
 * the reference it already holds.
 *
 * SSR: there is no server-snapshot argument. `preact-render-to-string`
 * runs `useState(getSnapshot)` on the server and commits no effects,
 * and Real-Router's sources return the same value on server and client
 * for the same `router`, so the first render already reads it.
 *
 * Stable-reference contract: `subscribe` and `getSnapshot` are deps of
 * the subscription effect. If a consumer passes inline closures, every
 * render triggers `unsubscribe → subscribe` plus a fresh `sync()` pass
 * — a silent O(N) reconnect that the Preact polyfill cannot bail out
 * of (React's native impl uses an internal sub-store keyed by identity;
 * we cannot replicate that without losing the latest-snapshot guarantee).
 * All Real-Router hooks pass router-keyed cached factories from
 * `@real-router/sources`, which produce stable refs per `(router, args…)`
 * — keep that pattern for every external use.
 */
export function useSyncExternalStore<T>(
  subscribe: (onStoreChange: () => void) => () => void,
  getSnapshot: () => T,
): T {
  const [value, setValue] = useState(getSnapshot);

  useEffect(() => {
    const sync = (): void => {
      setValue(getSnapshot());
    };

    sync();

    return subscribe(sync);
  }, [subscribe, getSnapshot]);

  return value;
}
