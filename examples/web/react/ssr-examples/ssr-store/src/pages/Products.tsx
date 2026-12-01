import { Link } from "@real-router/react";

import { PRODUCTS_KEY } from "../router/keys";
import { useStoreValue } from "../StoreProvider";

import type { Product } from "../types";
import type { JSX } from "react";

export function Products(): JSX.Element {
  const products = useStoreValue(PRODUCTS_KEY) as
    readonly Product[] | undefined;

  return (
    <section>
      <h1>Products</h1>
      {products === undefined ? (
        <p data-testid="products-loading">Loading products…</p>
      ) : (
        <ul data-testid="products">
          {products.map((product) => (
            <li key={product.id}>
              <Link routeName="product" routeParams={{ id: product.id }}>
                {product.name}
              </Link>{" "}
              — ${product.price}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
