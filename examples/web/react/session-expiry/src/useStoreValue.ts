import { useSyncExternalStore } from "react";

import type { Store } from "../../../../shared/store";

/** The value under `key` in `source`, re-read when the store changes. */
export function useStoreValue(source: Store, key: string): unknown {
  return useSyncExternalStore(source.subscribe, () => source.get(key));
}
