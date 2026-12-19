import { Link, useRoute } from "@real-router/preact";
import { useSyncExternalStore } from "preact/compat";

import { store } from "../../../../../shared/store";
import { errorKey, productId, productKey } from "../routes";

import type { Product } from "../../../../../shared/api";
import type { JSX } from "preact";

export function ProductDetail(): JSX.Element {
  const { route } = useRoute();
  const key = productKey(productId(route.params));
  const product = useSyncExternalStore(
    store.subscribe,
    () => store.get(key) as Product | null | undefined,
  );
  const error = useSyncExternalStore(
    store.subscribe,
    () => store.get(errorKey(key)) as string | null | undefined,
  );

  if (error) {
    return (
      <div>
        <h1>Product</h1>
        <p>Error: {error}</p>
        <Link routeName="products">← Back to Products</Link>
      </div>
    );
  }

  if (product === undefined) {
    return (
      <div>
        <h1>Product</h1>
        <span className="spinner" />
        <span style={{ marginLeft: "12px" }}>Loading product…</span>
      </div>
    );
  }

  if (product === null) {
    return (
      <div>
        <h1>Product</h1>
        <p>Product not found.</p>
        <Link routeName="products">← Back to Products</Link>
      </div>
    );
  }

  return (
    <div>
      <h1>{product.name}</h1>
      <div className="card">
        <p>
          <strong>Price:</strong> ${product.price}
        </p>
        <p>
          <strong>Description:</strong> {product.description}
        </p>
        <p>
          <strong>ID:</strong> {product.id}
        </p>
      </div>
      <Link routeName="products">← Back to Products</Link>
    </div>
  );
}
