import { loadScreen } from "./data";

import type { Options, Route } from "@real-router/core";

// The list stays beside the open user, so both routes show it: each one's
// hook loads what its screen shows, and the store skips what it holds.
export const routes: Route[] = [
  { name: "home", path: "/" },
  {
    name: "users",
    path: "/users",
    onNavigate: () => (toState, _fromState, signal) =>
      loadScreen(toState, signal),
    children: [
      {
        name: "user",
        path: "/:id",
        onNavigate: () => (toState, _fromState, signal) =>
          loadScreen(toState, signal),
      },
    ],
  },
];

export const routerOptions: Partial<Options> = {
  defaultRoute: "home",
  allowNotFound: true,
};
