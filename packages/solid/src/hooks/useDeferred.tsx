import { useRoute } from "./useRoute";

import type { Accessor } from "solid-js";

interface DeferredContext {
  ssrDataDeferred?: Record<string, Promise<unknown>>;
}

const NEVER_PROMISE = new Promise<never>(() => {
  // Never resolves: a key that the loader has not declared keeps the fallback
  // of its `<Loading>` on the page.
});

/**
 * Read a deferred promise published by `defer({ deferred: { <key>: Promise } })`
 * inside an SSR data loader.
 *
 * Returns a Solid `Accessor<Promise<T>>` so the value tracks the active route
 * — re-reading on navigation picks up the new state's deferred map. `<Await
 * name="key">{(value) => …}</Await>` reads it, and so does a memo of the app:
 * `createMemo(useDeferred("key"))`.
 *
 * The promise of a missing key never settles, so a key that the loader and the
 * component spell differently shows as a fallback that stays.
 */
export function useDeferred<T = unknown>(key: string): Accessor<Promise<T>> {
  const routeAccessor = useRoute();

  return () => {
    const context = routeAccessor().route.context as DeferredContext;
    const deferred = context.ssrDataDeferred;

    return (deferred?.[key] ?? NEVER_PROMISE) as Promise<T>;
  };
}
