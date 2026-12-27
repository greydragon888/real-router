import { markSafeError } from "@solidjs/web";
import { createMemo, For, Show } from "solid-js";

import type { JSX } from "@solidjs/web";

interface Review {
  id: string;
  author: string;
  rating: number;
  text: string;
}

const REVIEWS_BY_PRODUCT: Record<string, Review[]> = {
  "1": [
    { id: "r1", author: "Alice", rating: 5, text: "Best keyboard I've owned." },
    { id: "r2", author: "Bob", rating: 4, text: "Great feel, slightly loud." },
  ],
  "2": [{ id: "r3", author: "Carol", rating: 5, text: "Wrist pain gone." }],
  "3": [
    { id: "r4", author: "Dave", rating: 5, text: "Colors are gorgeous." },
    { id: "r5", author: "Eve", rating: 4, text: "Stand wobbles a bit." },
  ],
};

const SERVER_REVIEWS_DELAY_MS = 600;

// Error containment for product id "4". Hydration takes the outcome of the server
// from the page (unlike Vue's `<Suspense>` + `async setup()`, which re-runs the
// fetcher), so the rejection of the server is what the streamed HTML and the
// hydrated page show. In a production build Solid sends the browser a generic
// error in place of the real one; `markSafeError` lets this message through.
function fetchReviews(productId: string): Promise<Review[]> {
  if (productId === "4") {
    return Promise.reject(
      markSafeError(new Error("Reviews service unavailable")),
    );
  }

  const reviews = REVIEWS_BY_PRODUCT[productId] ?? [];

  if (typeof globalThis.window === "undefined") {
    return new Promise((resolve) =>
      setTimeout(() => {
        resolve(reviews);
      }, SERVER_REVIEWS_DELAY_MS),
    );
  }

  return Promise.resolve(reviews);
}

export function Reviews(props: { productId: string }): JSX.Element {
  const reviews = createMemo(() => fetchReviews(props.productId));

  return (
    <Show when={reviews()} keyed>
      {(list) => (
        <Show
          when={list.length > 0}
          fallback={<p data-testid="reviews-empty">No reviews yet.</p>}
        >
          <section data-testid="reviews-section">
            <h2>Reviews ({list.length})</h2>
            <ul>
              <For each={list}>
                {(review) => (
                  <li data-review-id={review.id}>
                    <strong>{review.author}</strong> — {review.rating}/5
                    <p>{review.text}</p>
                  </li>
                )}
              </For>
            </ul>
          </section>
        </Show>
      )}
    </Show>
  );
}
