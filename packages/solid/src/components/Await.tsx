import { createMemo, untrack } from "solid-js";

import { useDeferred } from "../hooks/useDeferred";

import type { JSX } from "@solidjs/web";

export interface AwaitProps<T> {
  /** Deferred key declared in the loader's `defer({ deferred: { <name>: ... } })`. */
  readonly name: string;
  /** Render the resolved value. The `<Loading>` around shows its fallback while
   * it is pending; a rejection goes to the nearest `<Errored>`. */
  readonly children: (value: T) => JSX.Element;
}

/**
 * Reads `useDeferred(name)` and hands the resolved value to the render-prop. A
 * falsy value (`0`, `false`, `null`, `""`) reaches it as any other.
 *
 * ```tsx
 * <Streamed fallback={<Spinner />}>
 *   <Await<Review[]> name="reviews">
 *     {(reviews) => <ReviewList items={reviews} />}
 *   </Await>
 * </Streamed>
 * ```
 */
export function Await<T = unknown>(props: AwaitProps<T>): JSX.Element {
  const value = createMemo(useDeferred<T>(untrack(() => props.name)));

  return (() => props.children(value())) as unknown as JSX.Element;
}
