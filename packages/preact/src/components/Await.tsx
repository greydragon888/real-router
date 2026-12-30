import { use } from "preact/compat";

import { useDeferred } from "../hooks/useDeferred";

import type { ComponentChildren } from "preact";

export interface AwaitProps<T> {
  /** Deferred key declared in the loader's `defer({ deferred: { <name>: ... } })`. */
  readonly name: string;
  /** Render the resolved value. Suspends while pending; throws inside the
   * nearest Error Boundary on rejection. */
  readonly children: (value: T) => ComponentChildren;
}

/**
 * Reads `useDeferred(name)` with `use()` of `preact/compat` and hands the
 * resolved value to the render-prop. Wrap in `<Streamed>` (or `<Suspense>` from
 * `preact/compat`).
 *
 * ```tsx
 * <Streamed fallback={<Spinner />}>
 *   <Await<Review[]> name="reviews">
 *     {(reviews) => <ReviewList items={reviews} />}
 *   </Await>
 * </Streamed>
 * ```
 */
export function Await<T = unknown>({
  name,
  children,
}: AwaitProps<T>): ComponentChildren {
  const value = use(useDeferred<T>(name));

  return children(value);
}
