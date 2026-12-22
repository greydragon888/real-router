import type { Options, Route } from "@real-router/core";

/** What a signed-out visitor can open. */
export const publicRoutes: Route[] = [
  { name: "home", path: "/" },
  // `?returnTo`: the address to open after sign-in (session.ts, returnTo.ts).
  { name: "login", path: "/login?returnTo" },
];

/** `page` reaches the products page as a number. */
export const routerOptions: Partial<Options> = {
  defaultRoute: "home",
  allowNotFound: true,
  queryParams: { numberFormat: "auto" },
};
