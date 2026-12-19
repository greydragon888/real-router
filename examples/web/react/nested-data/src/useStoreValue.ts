import { useSyncExternalStore } from "react";

import { store } from "../../../../shared/store";

/** The value under `key`, re-read when the store changes. */
export function useStoreValue(key: string): unknown {
  return useSyncExternalStore(store.subscribe, () => store.get(key));
}
