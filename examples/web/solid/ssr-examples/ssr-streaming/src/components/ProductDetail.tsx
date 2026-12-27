import { useRoute } from "@real-router/solid";
import { Errored, Show, Loading } from "solid-js";

import { trackView } from "../actions/track-view";
import { ProductActions } from "./ProductActions";
import { RelatedItems } from "./RelatedItems";
import { Reviews } from "./Reviews";
import { Stock } from "./Stock";

import type { ProductDetailData } from "../router/loaders";
import type { JSX } from "@solidjs/web";

export function ProductDetail(): JSX.Element {
  const routeState = useRoute();
  const data = (): ProductDetailData | undefined =>
    routeState().route.context.data as ProductDetailData | undefined;

  return (
    <Show
      when={data()}
      fallback={<p data-testid="product-not-found">Product not found.</p>}
      keyed
    >
      {(d) => (
        <article
          data-testid="product-detail"
          data-product-id={d.product.id}
          ref={trackView(() => ({ productId: d.product.id }))}
        >
          <h1 data-testid="product-name">{d.product.name}</h1>
          <p data-testid="product-price">${d.product.price}</p>
          <p data-testid="product-description">{d.product.description}</p>

          <ProductActions />

          <Errored
            fallback={(err) => (
              <p data-testid="reviews-error">
                Reviews unavailable: {(err() as Error).message}
              </p>
            )}
          >
            <Loading
              fallback={<p data-testid="reviews-fallback">Loading reviews…</p>}
            >
              <Reviews productId={d.product.id} />
            </Loading>
          </Errored>

          <Errored
            fallback={
              <p data-testid="related-error">Related items unavailable</p>
            }
          >
            <Loading
              fallback={
                <p data-testid="related-fallback">Loading related items…</p>
              }
            >
              <RelatedItems productId={d.product.id} />
            </Loading>
          </Errored>

          <Stock productId={d.product.id} />
        </article>
      )}
    </Show>
  );
}
