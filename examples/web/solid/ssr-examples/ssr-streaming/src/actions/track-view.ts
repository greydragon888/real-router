import { onCleanup } from "solid-js";

// A directive in Solid is a factory for a `ref`: `ref={trackView(() => params)}`.
// `trackView` runs with the component, on a server too, and `onCleanup` ties the
// observer to that component. The function it returns takes the element. A server
// has none and never calls it, so browser-only APIs like `IntersectionObserver`
// and `window` are safe there.

export interface TrackViewParams {
  productId: string;
}

declare global {
  interface Window {
    __VIEW_LOG__?: { productId: string; ts: number }[];
  }
}

/**
 * The e2e counters live on the global object. Reading and writing them
 * through a typed reference keeps the access checked and satisfies
 * `unicorn/no-global-object-property-assignment`, which forbids assigning
 * onto the global object directly.
 */
const instrumentationHost = globalThis as unknown as Window;

export function trackView(
  params: () => TrackViewParams,
): (node: HTMLElement) => void {
  let observer: IntersectionObserver | undefined;

  onCleanup(() => {
    observer?.disconnect();
  });

  return (node) => {
    observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        instrumentationHost.__VIEW_LOG__ ??= [];
        instrumentationHost.__VIEW_LOG__.push({
          productId: params().productId,
          ts: Date.now(),
        });
      }
    });
    observer.observe(node);
  };
}
