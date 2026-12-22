import { Link, useRoute, useRouter } from "@real-router/react";

import { PRODUCTS_PAGE_SIZE } from "../../../../../shared/api";
import { cache } from "../cache";
import {
  errorKey,
  productQuery,
  productsKey,
  refreshProducts,
  SORTS,
} from "../data";
import { useStoreValue } from "../useStoreValue";
import { Loading } from "./Loading";

import type { Product } from "../../../../../shared/api";
import type { JSX } from "react";

function ProductList({
  products,
}: Readonly<{ products: Product[] }>): JSX.Element {
  return (
    <ul aria-label="Products" style={{ listStyle: "none", padding: 0 }}>
      {products.map((product) => (
        <li key={product.id} className="card">
          <strong>{product.name}</strong> — ${product.price}
          <div style={{ color: "#888" }}>{product.description}</div>
        </li>
      ))}
    </ul>
  );
}

export function Products(): JSX.Element {
  const router = useRouter();
  const { route } = useRoute();
  const query = productQuery(route.search);
  const key = productsKey(query);
  const products = useStoreValue(cache, key) as Product[] | undefined;
  const error = useStoreValue(cache, errorKey(key)) as
    string | null | undefined;

  return (
    <div>
      <h1>Products</h1>
      <nav aria-label="Sort" style={{ marginBottom: "12px" }}>
        Sort by:{" "}
        {SORTS.map((sort) =>
          sort === query.sort ? (
            <strong key={sort} aria-current="true" style={{ margin: "0 6px" }}>
              {sort}
            </strong>
          ) : (
            <Link
              key={sort}
              routeName="products"
              routeSearch={{ sort, page: 1 }}
              style={{ margin: "0 6px" }}
            >
              {sort}
            </Link>
          ),
        )}
      </nav>
      {error && <p>Error: {error}</p>}
      {!error && products === undefined && <Loading what="products" />}
      {!error && products !== undefined && <ProductList products={products} />}
      <nav
        aria-label="Pages"
        style={{ display: "flex", gap: "12px", alignItems: "center" }}
      >
        {query.page > 1 && (
          <Link
            routeName="products"
            routeSearch={{ ...query, page: query.page - 1 }}
          >
            Previous
          </Link>
        )}
        <span>Page {query.page}</span>
        {products?.length === PRODUCTS_PAGE_SIZE && (
          <Link
            routeName="products"
            routeSearch={{ ...query, page: query.page + 1 }}
          >
            Next
          </Link>
        )}
        <button
          type="button"
          onClick={() => {
            refreshProducts(router, route);
          }}
        >
          Refresh
        </button>
      </nav>
    </div>
  );
}
