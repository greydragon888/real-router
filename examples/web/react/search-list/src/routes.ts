import { loadProducts, productsQuery, productsSearchSchema } from "./products";

import type { Options, Route } from "@real-router/core";

export const routes: Route[] = [
  { name: "home", path: "/" },
  {
    name: "products",
    path: "/products?q&page&sort",
    defaultSearch: { page: 1, sort: "name" },
    searchSchema: productsSearchSchema,
    // Runs on every navigation that commits on the list, a change of the
    // query alone included: the query is the request.
    onNavigate: () => (toState, _fromState, signal) =>
      loadProducts(productsQuery(toState.search), signal),
  },
];

/** `page` reaches the schema as a number. */
export const routerOptions: Partial<Options> = {
  defaultRoute: "home",
  allowNotFound: true,
  queryParams: { numberFormat: "auto" },
};
