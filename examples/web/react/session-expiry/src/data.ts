import { api, SessionExpiredError } from "../../../../shared/api";
import { cache } from "./cache";
import { authorized } from "./session";

import type { ProductQuery, ProductSort } from "../../../../shared/api";
import type { SearchParams, State } from "@real-router/core";
import type { Router } from "@real-router/core/types";

export const SORTS: readonly ProductSort[] = ["name", "price", "date"];

/** The request of the products page: its `?sort` and `?page`, or defaults. */
export function productQuery(search: SearchParams): Required<ProductQuery> {
  const sort = SORTS.find((candidate) => candidate === search.sort) ?? "name";
  const page =
    typeof search.page === "number" &&
    Number.isSafeInteger(search.page) &&
    search.page > 0
      ? search.page
      : 1;

  return { sort, page };
}

/** The cache key of a products page. */
export function productsKey({ sort, page }: Required<ProductQuery>): string {
  return `products?sort=${sort}&page=${String(page)}`;
}

/** The key of the error a failed load of `key` leaves for its page. */
export function errorKey(key: string): string {
  return `${key}:error`;
}

/**
 * The controller of the last load of each key. A newer load of the key aborts
 * it, which does nothing to a load that has finished.
 */
const lastLoads = new Map<string, AbortController>();

/**
 * Loads products page `query` into the cache. A newer load of the same key
 * aborts this one, and so does `signal`. An aborted load writes nothing and
 * does not reject, and neither does a 401: the session is over, and sign-in
 * opens. A failed load leaves its message for the page and rejects.
 */
async function loadProducts(
  router: Router,
  query: Required<ProductQuery>,
  signal?: AbortSignal,
): Promise<void> {
  const key = productsKey(query);

  lastLoads.get(key)?.abort();

  const controller = new AbortController();
  const loadSignal = signal
    ? AbortSignal.any([signal, controller.signal])
    : controller.signal;

  lastLoads.set(key, controller);
  cache.set(errorKey(key), null);

  try {
    cache.set(
      key,
      await authorized(
        router,
        key,
        (requestSignal) => api.getProducts(query, requestSignal),
        loadSignal,
      ),
    );
  } catch (error: unknown) {
    if (loadSignal.aborted || error instanceof SessionExpiredError) {
      return;
    }

    cache.set(
      errorKey(key),
      error instanceof Error ? error.message : String(error),
    );

    throw error;
  }
}

/**
 * Loads what the screen of `state` shows and the cache does not hold yet.
 *
 * `signal` is the hook's: the next commit aborts it, the sign-out a 401
 * starts among them. The hook returns the load, so lifecycle-plugin reports a
 * failed one to the router's logger.
 */
export function loadScreen(
  router: Router,
  state: State,
  signal: AbortSignal,
): Promise<void> | undefined {
  if (state.name !== "products") {
    return undefined;
  }

  const query = productQuery(state.search);

  if (cache.get(productsKey(query)) !== undefined) {
    return undefined;
  }

  return loadProducts(router, query, signal);
}

/**
 * Requests the products page on screen again, outside any navigation: what an
 * app does on a button or a timer. The rows on screen stay until the answer.
 */
export function refreshProducts(router: Router, state: State): void {
  // A failure is in the cache for the page; nothing waits for the load.
  loadProducts(router, productQuery(state.search)).catch(() => undefined);
}
