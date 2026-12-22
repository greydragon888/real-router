import { signal, type Signal, inject, DestroyRef } from "@angular/core";

import type { RouterSource } from "@real-router/sources";

/** Must be called within an injection context (constructor, field initializer, runInInjectionContext). */
export function sourceToSignal<T>(source: RouterSource<T>): Signal<T> {
  const sig = signal<T>(source.getSnapshot());
  const destroyRef = inject(DestroyRef);

  const unsubscribe = source.subscribe(() => {
    sig.set(source.getSnapshot());
  });

  // Unsubscribing is the whole teardown: every caller passes a source that is
  // cached, shared by the other consumers, or lazy, whose router subscription
  // ends with its last listener.
  destroyRef.onDestroy(unsubscribe);

  return sig.asReadonly();
}
