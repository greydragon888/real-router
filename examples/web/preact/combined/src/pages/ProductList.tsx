import { Link, useNavigator, useRoute } from "@real-router/preact";
import { useSyncExternalStore } from "preact/compat";

import { PRODUCTS_PAGE_SIZE } from "../../../../../shared/api";
import { store } from "../../../../../shared/store";
import { errorKey, productsKey, productsQuery } from "../routes";

import type { Product } from "../../../../../shared/api";
import type { JSX } from "preact";

export function ProductList(): JSX.Element {
  const { route } = useRoute();
  const navigator = useNavigator();
  const query = productsQuery(route.search);
  const key = productsKey(query);
  const products = useSyncExternalStore(
    store.subscribe,
    () => store.get(key) as Product[] | undefined,
  );
  const error = useSyncExternalStore(
    store.subscribe,
    () => store.get(errorKey(key)) as string | null | undefined,
  );

  // The URL names the page: the route's hook loads it, and `?lang` stays.
  const show = (search: { page?: number; sort?: string }): void => {
    void navigator.navigate("products", {}, { ...route.search, ...search });
  };

  let content: JSX.Element;

  if (error) {
    content = <p>Error: {error}</p>;
  } else if (products === undefined) {
    content = (
      <div>
        <span className="spinner" />
        <span style={{ marginLeft: "12px" }}>Loading products…</span>
      </div>
    );
  } else if (products.length === 0) {
    content = <p>No products on this page.</p>;
  } else {
    content = (
      <>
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
      </>
    );
  }

  return (
    <div>
      <h1>Products</h1>
      <div
        style={{
          display: "flex",
          gap: "12px",
          alignItems: "flex-end",
          marginBottom: "16px",
        }}
      >
        <div className="form-group">
          <label htmlFor="sort-select">Sort by</label>
          <select
            id="sort-select"
            value={query.sort}
            onChange={(event) => {
              show({
                sort: (event.target as HTMLSelectElement).value,
                page: 1,
              });
            }}
          >
            <option value="name">Name</option>
            <option value="price">Price</option>
            <option value="date">Newest</option>
          </select>
        </div>
        <button
          disabled={query.page <= 1}
          onClick={() => {
            show({ page: query.page - 1 });
          }}
        >
          ← Previous
        </button>
        <span>
          Page <strong>{query.page}</strong>
        </span>
        <button
          disabled={
            products === undefined || products.length < PRODUCTS_PAGE_SIZE
          }
          onClick={() => {
            show({ page: query.page + 1 });
          }}
        >
          Next →
        </button>
      </div>
      {content}
    </div>
  );
}
