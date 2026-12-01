import { createContext, use, useMemo, useSyncExternalStore } from "react";

import type { Store } from "../../../../../shared/store";
import type { JSX, ReactNode } from "react";

interface StoreContextValue {
  store: Store;
  serverSnapshot: Record<string, unknown>;
}

const StoreContext = createContext<StoreContextValue | null>(null);

/**
 * Hands the pages the store of this render — on the server the request's own,
 * in the browser the one made from the server's snapshot — and that snapshot.
 */
export function StoreProvider({
  store,
  serverSnapshot,
  children,
}: {
  store: Store;
  /** The data the server rendered the page with. */
  serverSnapshot: Record<string, unknown>;
  children: ReactNode;
}): JSX.Element {
  const value = useMemo(
    () => ({ store, serverSnapshot }),
    [store, serverSnapshot],
  );

  return <StoreContext value={value}>{children}</StoreContext>;
}

/**
 * Reads `key` from the store, and renders again when the store changes.
 * Hydration reads it from the server's snapshot instead, so a load that lands
 * before hydration does not change what hydration renders.
 */
export function useStoreValue(key: string): unknown {
  const context = use(StoreContext);

  if (!context) {
    throw new Error("useStoreValue must be used within a StoreProvider");
  }

  const { store, serverSnapshot } = context;

  return useSyncExternalStore(
    store.subscribe,
    () => store.get(key),
    () => serverSnapshot[key],
  );
}
