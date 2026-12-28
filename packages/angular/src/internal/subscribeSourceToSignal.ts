import { untracked } from "@angular/core";

import type { RouterSource } from "@real-router/sources";

/**
 * Applies a `RouterSource<T>`'s snapshot through `onSnapshot` now and on every
 * emission, and returns the unsubscribe: the per-effect-run pattern of
 * `RealLink` and `RealLinkActive`, which pass the result to `onCleanup(...)`
 * of their constructor `effect()`. The source is not destroyed:
 * `createActiveSource` hands back a cached source, shared by the links that
 * ask the same question, or a lazy one, whose router subscription ends with
 * its last listener.
 *
 * @example
 * ```ts
 * effect((onCleanup) => {
 *   const source = createActiveRouteSource(router, routeName(), params());
 *   onCleanup(
 *     subscribeSourceToSignal(source, (snap) => {
 *       this.isActive.set(snap);
 *       this.updateDom();
 *     }),
 *   );
 * });
 * ```
 */
export function subscribeSourceToSignal<T>(
  source: RouterSource<T>,
  onSnapshot: (snapshot: T) => void,
): () => void {
  onSnapshot(source.getSnapshot());

  return source.subscribe(() => {
    untracked(() => {
      onSnapshot(source.getSnapshot());
    });
  });
}
