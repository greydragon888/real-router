import { loadScreen } from "./data";

import type { Route } from "@real-router/core";

/** What a signed-in user can open: the public tree's place while signed in. */
export const privateRoutes: Route[] = [
  { name: "home", path: "/", forwardTo: "products" },
  {
    name: "products",
    path: "/products?sort&page",
    // Runs on every navigation that commits on the list, a change of the
    // query alone included: the query is the request.
    onNavigate: (router) => (toState, _fromState, signal) =>
      loadScreen(router, toState, signal),
  },
];
