import { z } from "zod";

import { can } from "../../../../shared/abilities";
import { api } from "../../../../shared/api";
import { store } from "../../../../shared/store";

import type { ProductQuery } from "../../../../shared/api";
import type { AppDependencies } from "./types";
import type {
  GuardFnFactory,
  Params,
  Route,
  SearchParams,
} from "@real-router/core";

const productsListSchema = z.object({
  page: z.number().int().positive().default(1),
  sort: z.enum(["name", "price", "date"]).default("name"),
});

const adminGuard: GuardFnFactory<AppDependencies> = (_router, getDep) => {
  return () => {
    const abilities = getDep("abilities");

    return can(abilities, "manage", "admin");
  };
};

// Always succeeds after 600ms delay — demonstrates progress bar only.
function checkoutGuardFn(
  _toState: unknown,
  _fromState: unknown,
  signal?: AbortSignal,
): Promise<boolean> {
  return new Promise<boolean>((resolve, reject) => {
    const approved = true;
    const timer = setTimeout(() => {
      resolve(approved);
    }, 600);

    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    });
  });
}

const checkoutGuard: GuardFnFactory = () => checkoutGuardFn;

// A boolean, not a promise: a Back onto a URL no route matches ends in
// navigateToNotFound(), which cannot wait and reads a promise as a refusal.
function settingsDeactivateGuardFn(): boolean {
  const hasUnsaved =
    (store.get("settings:unsaved") as boolean | undefined) ?? false;

  if (!hasUnsaved) {
    return true;
  }

  return globalThis.confirm("You have unsaved changes. Leave anyway?");
}

const settingsDeactivateGuard: GuardFnFactory = () => settingsDeactivateGuardFn;

/**
 * The list's `?page` and `?sort`, as `productsListSchema` reads them; its
 * defaults when they do not parse.
 */
export function productsQuery(search: SearchParams): Required<ProductQuery> {
  const parsed = productsListSchema.safeParse(search);

  return parsed.success ? parsed.data : productsListSchema.parse({});
}

/** The store keys: the route hooks load under them, and the pages read them. */
export function productsKey({ page, sort }: Required<ProductQuery>): string {
  return `products?page=${page}&sort=${sort}`;
}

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

export const publicRoutes: Route[] = [
  { name: "home", path: "/?lang" },
  { name: "login", path: "/login?lang" },
];

export const privateRoutes: Route<AppDependencies>[] = [
  { name: "home", path: "/?lang", forwardTo: "dashboard" },
  { name: "dashboard", path: "/dashboard?lang" },
  {
    name: "products",
    path: "/products?page&sort&lang",
    defaultSearch: { page: 1, sort: "name" },
    searchSchema: productsListSchema,
    // Runs on a change of `?page` or `?sort` too: the commit aborts the load
    // of the page before.
    preload:
      () =>
      ({ search }) => {
        const query = productsQuery(search);

        return preload(productsKey(query), () => api.getProducts(query));
      },
    onNavigate: () => (toState, _fromState, signal) => {
      const query = productsQuery(toState.search);

      return load(
        productsKey(query),
        () => api.getProducts(query, signal),
        signal,
      );
    },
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
  {
    name: "users",
    path: "/users?lang",
    children: [{ name: "profile", path: "/:id" }],
  },
  {
    name: "settings",
    path: "/settings?lang",
    canDeactivate: settingsDeactivateGuard,
  },
  {
    name: "admin",
    path: "/admin?lang",
    canActivate: adminGuard,
  },
  {
    name: "checkout",
    path: "/checkout?lang",
    canActivate: checkoutGuard,
  },
];
