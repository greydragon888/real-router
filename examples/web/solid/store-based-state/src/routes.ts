import type { Route } from "@real-router/core";

export const routes: Route[] = [
  { name: "home", path: "/" },
  {
    name: "users",
    path: "/users",
    forwardTo: "users.profile",
    // The menu link and `/users` name no user, so they open the default one.
    children: [{ name: "profile", path: "/:id", defaultParams: { id: "42" } }],
  },
];
