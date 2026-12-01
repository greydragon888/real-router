import { Link } from "@real-router/react";

import { productKey } from "../router/keys";
import { useStoreValue } from "../StoreProvider";

import type { Product } from "../types";
import type { JSX } from "react";

export function ProductPage({ id }: { id: string }): JSX.Element {
  const product = useStoreValue(productKey(id)) as Product | null | undefined;

  return (
    <section>
      {product === undefined && (
        <p data-testid="product-loading">Loading product…</p>
      )}
      {product === null && <p>No product with id {id}.</p>}
      {product && (
        <article data-testid="product">
          <h1>{product.name}</h1>
          <p>${product.price}</p>
        </article>
      )}
      <Link routeName="products">← All products</Link>
    </section>
  );
}
