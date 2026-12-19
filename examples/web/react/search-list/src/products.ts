import { z } from "zod";

import { api } from "../../../../shared/api";
import { store } from "../../../../shared/store";

import type { SearchParams } from "@real-router/core";

/** What the `products` route accepts in its query; the plugin applies it. */
export const productsSearchSchema = z.object({
  q: z.string().optional(),
  page: z.number().int().positive().default(1),
  sort: z.enum(["name", "price", "date"]).default("name"),
});

export type ProductsQuery = z.infer<typeof productsSearchSchema>;

/** The list's query, as the schema reads it; its defaults when it does not parse. */
export function productsQuery(search: SearchParams): ProductsQuery {
  const parsed = productsSearchSchema.safeParse(search);

  return parsed.success ? parsed.data : productsSearchSchema.parse({});
}

/** The store key a query's products load under. */
export function productsKey({ q, page, sort }: ProductsQuery): string {
  const query = new URLSearchParams({ q: q ?? "", page: String(page), sort });

  return `products?${query.toString()}`;
}

/** The key of the error a failed load of `key` leaves for its page. */
export function errorKey(key: string): string {
  return `${key}:error`;
}

/**
 * The key of the list on the screen: the last load that finished while its
 * navigation was current. The page shows that list, dimmed, until the load of
 * its own query finishes.
 */
export const SHOWN_KEY = "products:shown";

/** The requests sent, newest first. */
export const REQUESTS_KEY = "products:requests";

const REQUESTS_KEPT = 5;

export type RequestStatus = "loading" | "done" | "aborted" | "failed";

export interface ProductsRequest {
  id: number;
  key: string;
  status: RequestStatus;
}

let lastRequestId = 0;

function requests(): ProductsRequest[] {
  return (store.get(REQUESTS_KEY) as ProductsRequest[] | undefined) ?? [];
}

function startRequest(key: string): number {
  lastRequestId += 1;

  const request: ProductsRequest = {
    id: lastRequestId,
    key,
    status: "loading",
  };

  // A new array each time: the page reads the list through
  // useSyncExternalStore, which compares snapshots by reference.
  store.set(REQUESTS_KEY, [request, ...requests()].slice(0, REQUESTS_KEPT));

  return request.id;
}

function finishRequest(id: number, status: RequestStatus): void {
  store.set(
    REQUESTS_KEY,
    requests().map((request) =>
      request.id === id ? { ...request, status } : request,
    ),
  );
}

/**
 * Loads the products `query` names, unless the store holds them already.
 *
 * `signal` is the hook's: it aborts when the next navigation commits, so a
 * new query, a new page or leaving the list aborts the request still in
 * flight. An aborted load moves neither the list on the screen nor the error.
 * The hook returns the load, so lifecycle-plugin reports a failed one to the
 * router's logger and leaves out its own abort.
 */
export function loadProducts(
  query: ProductsQuery,
  signal: AbortSignal,
): Promise<void> | undefined {
  const key = productsKey(query);

  if (store.get(key) !== undefined) {
    store.set(SHOWN_KEY, key);

    return undefined;
  }

  store.set(errorKey(key), null);

  const id = startRequest(key);

  return api.getProducts(query, signal).then(
    (products) => {
      store.set(key, products);
      finishRequest(id, "done");

      if (!signal.aborted) {
        store.set(SHOWN_KEY, key);
      }
    },
    (error: unknown) => {
      if (signal.aborted) {
        finishRequest(id, "aborted");
      } else {
        store.set(
          errorKey(key),
          error instanceof Error ? error.message : String(error),
        );
        finishRequest(id, "failed");
      }

      throw error;
    },
  );
}
