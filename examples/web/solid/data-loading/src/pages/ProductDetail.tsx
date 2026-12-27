import { Link, useRoute } from "@real-router/solid";
import { createSignal, onCleanup, Show } from "solid-js";

import { store } from "../../../../../shared/store";
import { errorKey, productId, productKey } from "../routes";

import type { Product } from "../../../../../shared/api";
import type { JSX } from "@solidjs/web";

export function ProductDetail(): JSX.Element {
  const routeState = useRoute();
  // Bumped on every store change, so the reads below run again; the key
  // follows the route's `:id`.
  const [revision, setRevision] = createSignal(0);

  onCleanup(
    store.subscribe(() => {
      setRevision((value) => value + 1);
    }),
  );

  const key = () => productKey(productId(routeState().route.params));
  const product = () => {
    revision();

    return store.get(key()) as Product | null | undefined;
  };
  const error = () => {
    revision();

    return store.get(errorKey(key())) as string | null | undefined;
  };

  return (
    <Show
      when={!error()}
      fallback={
        <div>
          <h1>Product</h1>
          <p>Error: {error()}</p>
          <Link routeName="products">← Back to Products</Link>
        </div>
      }
    >
      <Show
        when={product() !== undefined}
        fallback={
          <div>
            <h1>Product</h1>
            <span class="spinner" />
            <span style={{ "margin-left": "12px" }}>Loading product…</span>
          </div>
        }
      >
        <Show
          when={product()}
          fallback={
            <div>
              <h1>Product</h1>
              <p>Product not found.</p>
              <Link routeName="products">← Back to Products</Link>
            </div>
          }
        >
          {(p) => (
            <div>
              <h1>{p().name}</h1>
              <div class="card">
                <p>
                  <strong>Price:</strong> ${p().price}
                </p>
                <p>
                  <strong>Description:</strong> {p().description}
                </p>
                <p>
                  <strong>ID:</strong> {p().id}
                </p>
              </div>
              <Link routeName="products">← Back to Products</Link>
            </div>
          )}
        </Show>
      </Show>
    </Show>
  );
}
