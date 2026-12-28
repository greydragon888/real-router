import { createSubscriber } from "svelte/reactivity";

import type { RouterSource } from "@real-router/sources";

export function createReactiveSource<T>(source: RouterSource<T>): {
  readonly current: T;
} {
  const subscribe = createSubscriber((update) => {
    return source.subscribe(() => {
      update();
    });
  });

  return {
    get current(): T {
      // Read ahead of the subscription. A source that nobody listened to catches up
      // with its router as it is read. Subscribed to first, it would tell this reader
      // of it, and Svelte would run the blocks once more: a page that sends the
      // visitor on as it opens would go before it has mounted.
      const snapshot = source.getSnapshot();

      subscribe();

      return snapshot;
    },
  };
}
