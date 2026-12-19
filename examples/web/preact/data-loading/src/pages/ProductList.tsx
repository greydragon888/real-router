import { Link } from "@real-router/preact";
import { useSyncExternalStore } from "preact/compat";

import { store } from "../../../../../shared/store";
import { errorKey, PRODUCTS_KEY } from "../routes";

import type { Product } from "../../../../../shared/api";
import type { JSX } from "preact";

export function ProductList(): JSX.Element {
  const products = useSyncExternalStore(
    store.subscribe,
    () => store.get(PRODUCTS_KEY) as Product[] | undefined,
  );
  const error = useSyncExternalStore(
    store.subscribe,
    () => store.get(errorKey(PRODUCTS_KEY)) as string | null | undefined,
  );

  if (error) {
    return (
      <div>
        <h1>Products</h1>
        <p>Error: {error}</p>
      </div>
    );
  }

  if (products === undefined) {
    return (
      <div>
        <h1>Products</h1>
        <span className="spinner" />
        <span style={{ marginLeft: "12px" }}>Loading products…</span>
      </div>
    );
  }

  return (
    <div>
      <h1>Products</h1>
      <p>
        Data loaded by the route's <code>onNavigate</code> hook, or fetched
        ahead by its <code>preload</code> when you hover the link.
      </p>
      {products.map((product) => (
        <div key={product.id} className="card">
          <strong>{product.name}</strong>
          <span style={{ marginLeft: "8px", color: "#888" }}>
            ${product.price}
          </span>
          <p>{product.description}</p>
          <Link routeName="products.detail" routeParams={{ id: product.id }}>
            View Details →
          </Link>
        </div>
      ))}
    </div>
  );
}
