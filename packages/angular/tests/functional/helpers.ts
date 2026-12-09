import { vi } from "vitest";

import type { Router } from "@real-router/core";

/**
 * Counts the live router subscriptions: `router.subscribe` adds one, and the
 * first call of the unsubscribe it returned takes it away.
 */
export function countLiveSubscriptions(router: Router): () => number {
  const subscribe = router.subscribe;
  let live = 0;

  vi.spyOn(router, "subscribe").mockImplementation((listener) => {
    const unsubscribe = subscribe(listener);
    let active = true;

    live++;

    return () => {
      if (active) {
        active = false;
        live--;
      }

      unsubscribe();
    };
  });

  return () => live;
}
