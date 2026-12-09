import { z } from "zod";

import { can } from "../../../../shared/abilities";
import { api } from "../../../../shared/api";
import { store } from "../../../../shared/store";

import type { AppDependencies } from "./types";
import type { GuardFnFactory, Params, Route } from "@real-router/core";
import type { PreloadTarget } from "@real-router/preload-plugin";

const productsListSchema = z.object({
  page: z.number().int().positive().default(1),
  sort: z.enum(["name", "price", "date"]).default("name"),
});

function loadRoute(routeName: string, fetcher: () => Promise<unknown>): void {
  store.set(`${routeName}:loading`, true);
  store.set(`${routeName}:error`, null);

  void (async () => {
    try {
      store.set(routeName, await fetcher());
      store.set(`${routeName}:loading`, false);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);

      store.set(`${routeName}:error`, message);
      store.set(`${routeName}:loading`, false);
    }
  })();
}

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

async function preloadProducts(): Promise<void> {
  const data = await api.getProducts();

  store.set("products", data);
}

function fetchProducts(): Promise<unknown> {
  return api.getProducts();
}

function onEnterProducts(): void {
  loadRoute("products", fetchProducts);
}

// Two-channel preload target (RFC-4 M2 / #1548): path in `params`, query in
// `search`. `id` is declared as a path param (`/:id`), so it lives in
// `target.params`.
async function preloadProductDetail(target: PreloadTarget): Promise<void> {
  const data = await api.getProduct(getParamId(target.params));

  store.set("products.detail", data);
}

function getParamId(params: Params): string {
  return typeof params.id === "string" ? params.id : "";
}

function onEnterProductDetail(toState: { params: Params }): void {
  const id = getParamId(toState.params);

  loadRoute("products.detail", () => api.getProduct(id));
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
    preload: () => preloadProducts,
    onEnter: () => onEnterProducts,
    children: [
      {
        name: "detail",
        path: "/:id",
        preload: () => preloadProductDetail,
        onEnter: () => onEnterProductDetail,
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
