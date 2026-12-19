import { api } from "../../../../shared/api";
import { store } from "../../../../shared/store";

import type { Params, Route } from "@real-router/core";

/** The store keys: the route hooks load under them, and the pages read them. */
export const PRODUCTS_KEY = "products";

export function productKey(id: string): string {
  return `product:${id}`;
}

/** The key of the error a failed load of `key` leaves for its page. */
export function errorKey(key: string): string {
  return `${key}:error`;
}

/** The `:id` of `products.detail`, or `""` when it is not a string. */
export function productId(params: Params): string {
  return typeof params.id === "string" ? params.id : "";
}

/** The preloads in flight, by key. */
const preloads = new Map<string, Promise<void>>();

function save(key: string, value: unknown): void {
  // `null` keeps a missing product in the store: `undefined` reads as not
  // loaded yet.
  store.set(key, value ?? null);
}

/**
 * Fetches `key` ahead of the click, unless the store holds it or a preload of
 * it is in flight. preload-plugin discards what this returns.
 */
function preload(
  key: string,
  fetchValue: () => Promise<unknown>,
): Promise<void> {
  if (store.get(key) !== undefined) {
    return Promise.resolve();
  }

  let work = preloads.get(key);

  if (work === undefined) {
    work = fetchValue()
      .then((value) => {
        save(key, value);
      })
      .finally(() => {
        preloads.delete(key);
      });
    preloads.set(key, work);
  }

  return work;
}

/**
 * Loads `key` for the page that reads it, unless the store holds it already —
 * a preload or an earlier visit fetched it. A preload still in flight is
 * waited for, not sent again. A page reads `undefined` as loading.
 *
 * `signal` is the hook's: it aborts when the next navigation commits, and an
 * aborted load leaves no error. The hook returns the load, so lifecycle-plugin
 * reports a failed one to the router's logger and leaves out its own abort.
 */
function load(
  key: string,
  fetchValue: () => Promise<unknown>,
  signal: AbortSignal,
): Promise<void> | undefined {
  if (store.get(key) !== undefined) {
    return undefined;
  }

  store.set(errorKey(key), null);

  const work =
    preloads.get(key) ??
    fetchValue().then((value) => {
      save(key, value);
    });

  return work.catch((error: unknown) => {
    if (!signal.aborted) {
      store.set(
        errorKey(key),
        error instanceof Error ? error.message : String(error),
      );
    }

    throw error;
  });
}

export const routes: Route[] = [
  { name: "home", path: "/" },
  {
    name: "products",
    path: "/products",
    preload: () => () => preload(PRODUCTS_KEY, () => api.getProducts()),
    onNavigate: () => (_toState, _fromState, signal) =>
      load(PRODUCTS_KEY, () => api.getProducts({}, signal), signal),
    children: [
      {
        name: "detail",
        path: "/:id",
        // Two-channel preload target (RFC-4 M2 / #1548): `id` is a path
        // param, so it lives in `params`, not in `search`.
        preload:
          () =>
          ({ params }) => {
            const id = productId(params);

            return preload(productKey(id), () => api.getProduct(id));
          },
        onNavigate: () => (toState, _fromState, signal) => {
          const id = productId(toState.params);

          return load(productKey(id), () => api.getProduct(id, signal), signal);
        },
      },
    ],
  },
];
