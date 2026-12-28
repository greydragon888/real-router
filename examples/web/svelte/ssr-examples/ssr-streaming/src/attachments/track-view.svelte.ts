import type { Attachment } from "svelte/attachments";

// An attachment is a function that takes the element. Svelte calls it on the
// client only, so browser-only APIs like `IntersectionObserver` and `window`
// are safe in it.
//
// `trackView` gets its parameters as a function. The attachment itself reads
// none of them, so a new product id does not set the observer up again: the
// observer reads the id when the article comes into view, and a child effect
// reads each new one.
//
// An application would tell its analytics. Here the e2e tests read two lists
// on `window`: `__VIEW_LOG__` has the views, and `__VIEW_UPDATE_LOG__` has the
// ids that the effect has read, the first one included.

declare global {
  interface Window {
    __VIEW_LOG__?: { productId: string; ts: number }[];
    __VIEW_UPDATE_LOG__?: { productId: string; ts: number }[];
  }

  var __VIEW_LOG__: { productId: string; ts: number }[] | undefined;

  var __VIEW_UPDATE_LOG__: { productId: string; ts: number }[] | undefined;
}

/**
 * The e2e counters live on the global object. Reading them through a typed
 * reference keeps the access checked — a bare `globalThis.__X__` is `any`,
 * and assigning onto the global object directly is what
 * `unicorn/no-global-object-property-assignment` forbids.
 */
const viewLogHost = globalThis as unknown as Window;

export interface TrackViewParams {
  productId: string;
}

export function trackView(
  params: () => TrackViewParams,
): Attachment<HTMLElement> {
  return (node) => {
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        viewLogHost.__VIEW_LOG__ ??= [];
        viewLogHost.__VIEW_LOG__.push({
          productId: params().productId,
          ts: Date.now(),
        });
      }
    });

    observer.observe(node);

    $effect(() => {
      const { productId } = params();

      viewLogHost.__VIEW_UPDATE_LOG__ ??= [];
      viewLogHost.__VIEW_UPDATE_LOG__.push({ productId, ts: Date.now() });
    });

    return () => {
      observer.disconnect();
    };
  };
}
