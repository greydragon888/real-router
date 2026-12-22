import { useSyncExternalStore } from "react";

import { store } from "../../../../shared/store";

/** What the shared store holds under `key`, kept current. */
export function useStoreValue(key: string): unknown {
  return useSyncExternalStore(store.subscribe, () => store.get(key));
}
