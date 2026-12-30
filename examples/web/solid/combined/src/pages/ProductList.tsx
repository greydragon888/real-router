import { Link, useNavigator, useRoute } from "@real-router/solid";
import { createSignal, For, Match, onCleanup, Switch } from "solid-js";

import { PRODUCTS_PAGE_SIZE } from "../../../../../shared/api";
import { store } from "../../../../../shared/store";
import { errorKey, productsKey, productsQuery } from "../routes";

import type { Product } from "../../../../../shared/api";
import type { JSX } from "@solidjs/web";

export function ProductList(): JSX.Element {
  const routeState = useRoute();
  const navigator = useNavigator();
  // Bumped on every store change, so the reads below run again; the key
  // follows the route's `?page` and `?sort`.
  const [revision, setRevision] = createSignal(0);

  onCleanup(
    store.subscribe(() => {
      setRevision((value) => value + 1);
    }),
  );

  const query = () => productsQuery(routeState().route.search);
  const key = () => productsKey(query());
  const products = () => {
    revision();

    return store.get(key()) as Product[] | undefined;
  };
  const error = () => {
    revision();

    return store.get(errorKey(key())) as string | null | undefined;
  };

  // The URL names the page: the route's hook loads it, and `?lang` stays.
  const show = (search: { page?: number; sort?: string }): void => {
    void navigator.navigate(
      "products",
      {},
      { ...routeState().route.search, ...search },
    );
  };

  // `aria-disabled` and not `disabled`: a button that gets disabled loses the
  // focus, and a new query of the page gives it to nothing else.
  const isFirstPage = () => query().page <= 1;
  const isLastPage = () => (products()?.length ?? 0) < PRODUCTS_PAGE_SIZE;

  return (
    <div>
      <h1>Products</h1>
      <div
        style={{
          display: "flex",
          gap: "12px",
          "align-items": "flex-end",
          "margin-bottom": "16px",
        }}
      >
        <div class="form-group">
          <label for="sort-select">Sort by</label>
          <select
            id="sort-select"
            value={query().sort}
            onChange={(event) => {
              show({ sort: event.currentTarget.value, page: 1 });
            }}
          >
            <option value="name">Name</option>
            <option value="price">Price</option>
            <option value="date">Newest</option>
          </select>
        </div>
        <button
          aria-disabled={isFirstPage() ? "true" : "false"}
          style={{ opacity: isFirstPage() ? 0.5 : 1 }}
          onClick={() => {
            if (!isFirstPage()) {
              show({ page: query().page - 1 });
            }
          }}
        >
          ← Previous
        </button>
        <span role="status">
          Page <strong>{query().page}</strong>
        </span>
        <button
          aria-disabled={isLastPage() ? "true" : "false"}
          style={{ opacity: isLastPage() ? 0.5 : 1 }}
          onClick={() => {
            if (!isLastPage()) {
              show({ page: query().page + 1 });
            }
          }}
        >
          Next →
        </button>
      </div>
      <Switch>
        <Match when={error()}>
          <p>Error: {error()}</p>
        </Match>
        <Match when={products() === undefined}>
          <div>
            <span class="spinner" />
            <span style={{ "margin-left": "12px" }}>Loading products…</span>
          </div>
        </Match>
        <Match when={products()?.length === 0}>
          <p>No products on this page.</p>
        </Match>
        <Match when={products()}>
          {(list) => (
            <For each={list()}>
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
          )}
        </Match>
      </Switch>
    </div>
  );
}
