import { createSignal, onCleanup } from "solid-js";

import type { RouterSource } from "@real-router/sources";
import type { Accessor, NoFn } from "solid-js";

/**
 * Bridges a `RouterSource<T>` into a Solid accessor (`createSignal` +
 * `onCleanup`).
 *
 * The accessor starts at the snapshot read here. A source of
 * `@real-router/sources` notifies its listener of a snapshot its first
 * subscribe changes (`BaseSource.subscribe`), so no read follows the
 * subscribe. A throw from `getSnapshot()` or `subscribe()` reaches the
 * reactive owner.
 *
 * **Ownership**: calls `onCleanup` — must be called inside a reactive owner
 * (component body or `createRoot`).
 */
export function createSignalFromSource<T>(
  source: Pick<RouterSource<T>, "getSnapshot" | "subscribe">,
): Accessor<T> {
  const read = (): T => source.getSnapshot();
  // `ownedWrite`: a navigation started in a component body commits in it.
  const [value, setValue] = createSignal<T>(read() as NoFn<T>, {
    ownedWrite: true,
  });

  onCleanup(
    source.subscribe(() => {
      setValue(read);
    }),
  );

  return value;
}
