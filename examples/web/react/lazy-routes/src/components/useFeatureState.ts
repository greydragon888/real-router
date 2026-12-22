import { useSyncExternalStore } from "react";

import type { FeatureLoader, FeatureState } from "../features";

/** The state of the feature `name`, re-read when the loader reports a change. */
export function useFeatureState(
  loader: FeatureLoader,
  name: string,
): FeatureState {
  return useSyncExternalStore(loader.subscribe, () => loader.state(name));
}
