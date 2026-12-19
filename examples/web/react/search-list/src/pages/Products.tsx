import { Link, useNavigator, useRoute } from "@real-router/react";
import { useSyncExternalStore } from "react";

import { PRODUCTS_PAGE_SIZE } from "../../../../../shared/api";
import { store } from "../../../../../shared/store";
import { SearchInput } from "../components/SearchInput";
import {
  errorKey,
  productsKey,
  productsQuery,
  REQUESTS_KEY,
  SHOWN_KEY,
} from "../products";

import type { Product } from "../../../../../shared/api";
import type { ProductsRequest } from "../products";
import type { JSX } from "react";

function useStoreValue(key: string | undefined): unknown {
  return useSyncExternalStore(store.subscribe, () =>
    key === undefined ? undefined : store.get(key),
  );
}

export function Products(): JSX.Element {
  const { route } = useRoute();
  const navigator = useNavigator();

  // The URL is the query: the route's hook loads what it names.
  const query = productsQuery(route.search);
  const key = productsKey(query);

  // The list on the screen is the last one loaded, which may be the previous
  // query's until this one arrives.
  const shownKey = useStoreValue(SHOWN_KEY) as string | undefined;
  const products = useStoreValue(shownKey) as Product[] | undefined;
  const error = useStoreValue(errorKey(key)) as string | null | undefined;
  const requests =
    (useStoreValue(REQUESTS_KEY) as ProductsRequest[] | undefined) ?? [];
  const pending = shownKey !== key && !error;
  const hasNext = !pending && products?.length === PRODUCTS_PAGE_SIZE;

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
    content = <p>No products match.</p>;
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
          flexWrap: "wrap",
          marginBottom: "16px",
        }}
      >
        <SearchInput q={query.q ?? ""} />
        <div className="form-group">
          <label htmlFor="sort-select">Sort by</label>
          <select
            id="sort-select"
            value={query.sort}
            onChange={(event) => {
              void navigator.navigate(
                "products",
                {},
                { ...route.search, sort: event.target.value, page: 1 },
              );
            }}
          >
            <option value="name">Name</option>
            <option value="price">Price</option>
            <option value="date">Newest</option>
          </select>
        </div>
      </div>

      <nav
        aria-label="Pages"
        style={{
          display: "flex",
          gap: "12px",
          alignItems: "center",
          marginBottom: "16px",
        }}
      >
        {query.page > 1 ? (
          <Link
            routeName="products"
            routeSearch={{ ...route.search, page: query.page - 1 }}
          >
            ← Previous
          </Link>
        ) : (
          <span style={{ color: "#888" }}>← Previous</span>
        )}
        <span>
          Page <strong>{query.page}</strong>
        </span>
        {hasNext ? (
          <Link
            routeName="products"
            routeSearch={{ ...route.search, page: query.page + 1 }}
          >
            Next →
          </Link>
        ) : (
          <span style={{ color: "#888" }}>Next →</span>
        )}
        {pending && products !== undefined && (
          <span className="spinner" aria-label="Updating" />
        )}
      </nav>

      <section
        aria-label="Results"
        aria-busy={pending}
        style={{ opacity: pending ? 0.5 : 1 }}
      >
        {content}
      </section>

      <div className="card" style={{ marginTop: "24px" }}>
        <h3>Requests</h3>
        {requests.length === 0 ? (
          <p style={{ marginTop: "8px", color: "#888" }}>None yet.</p>
        ) : (
          <ul
            aria-label="Requests"
            style={{ paddingLeft: "20px", marginTop: "8px" }}
          >
            {requests.map((request) => (
              <li key={request.id} data-status={request.status}>
                <code>{request.key}</code> — {request.status}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
