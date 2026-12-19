import { Link } from "@real-router/solid";
import { createEffect, createSignal, For, onCleanup, Show } from "solid-js";

import { store } from "../../../../../shared/store";
import { errorKey, PRODUCTS_KEY } from "../routes";

import type { Product } from "../../../../../shared/api";
import type { JSX } from "solid-js";

export function ProductList(): JSX.Element {
  const [products, setProducts] = createSignal<Product[] | undefined>(
    store.get(PRODUCTS_KEY) as Product[] | undefined,
  );
  const [error, setError] = createSignal<string | null | undefined>(
    store.get(errorKey(PRODUCTS_KEY)) as string | null | undefined,
  );

  createEffect(() => {
    const unsub = store.subscribe(() => {
      setProducts(store.get(PRODUCTS_KEY) as Product[] | undefined);
      setError(store.get(errorKey(PRODUCTS_KEY)) as string | null | undefined);
    });

    onCleanup(unsub);
  });

  return (
    <Show
      when={!error()}
      fallback={
        <div>
          <h1>Products</h1>
          <p>Error: {error()}</p>
        </div>
      }
    >
      <Show
        when={products()}
        fallback={
          <div>
            <h1>Products</h1>
            <span class="spinner" />
            <span style={{ "margin-left": "12px" }}>Loading products…</span>
          </div>
        }
      >
        {(prods) => (
          <div>
            <h1>Products</h1>
            <p>
              Data loaded by the route's <code>onNavigate</code> hook, or
              fetched ahead by its <code>preload</code> when you hover the link.
            </p>
            <For each={prods()}>
              {(product) => (
                <div class="card">
                  <strong>{product.name}</strong>
                  <span style={{ "margin-left": "8px", color: "#888" }}>
                    ${product.price}
                  </span>
                  <p>{product.description}</p>
                  <Link
                    routeName="products.detail"
                    routeParams={{ id: product.id }}
                  >
                    View Details →
                  </Link>
                </div>
              )}
            </For>
          </div>
        )}
      </Show>
    </Show>
  );
}
