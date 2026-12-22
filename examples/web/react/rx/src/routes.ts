import { api } from "../../../../shared/api";

import type { GuardFnFactory, Options, Route } from "@real-router/core";

/** Who the app runs as: Carol, a viewer. */
export const CURRENT_USER_ID = "3";

// The API answers in 300 ms, so the navigation is pending meanwhile, and a
// click elsewhere cancels it.
const canOpenReports: GuardFnFactory = () => (_toState, _fromState, signal) =>
  api.checkPermission(CURRENT_USER_ID, signal);

// Asks the API who the user is: a viewer is refused.
const canOpenAdmin: GuardFnFactory =
  () => async (_toState, _fromState, signal) => {
    const user = await api.getUser(CURRENT_USER_ID, signal);

    return user?.role === "admin";
  };

export const routes: Route[] = [
  { name: "home", path: "/" },
  { name: "users", path: "/users?q" },
  { name: "user", path: "/users/:id?tab" },
  { name: "reports", path: "/reports", canActivate: canOpenReports },
  { name: "admin", path: "/admin", canActivate: canOpenAdmin },
];

export const routerOptions: Partial<Options> = {
  defaultRoute: "home",
  allowNotFound: true,
};
