import type { Options, Route } from "@real-router/core";

/**
 * The shell's routes. A feature's mount route is declared here, so the menu
 * links to it before its module has loaded; the module brings the routes
 * under it.
 */
export const routes: Route[] = [
  { name: "home", path: "/" },
  { name: "reports", path: "/reports" },
  { name: "billing", path: "/billing" },
];

export const routerOptions: Partial<Options> = {
  defaultRoute: "home",
  // An address no route matches lands on the 404, the router's UNKNOWN_ROUTE
  // state, which keeps the address.
  allowNotFound: true,
};
