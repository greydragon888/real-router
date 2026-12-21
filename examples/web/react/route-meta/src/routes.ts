import { projectName } from "./projects";

import type { AppDependencies } from "./permissions";
import type { Options, Route } from "@real-router/core";

// Each route says what its page is called, what its breadcrumb reads and what
// it requires. A parent's requirement covers its children: `admin.audit`
// requires nothing of its own and opens for whoever may open `admin`.
export const routes: Route<AppDependencies>[] = [
  { name: "home", path: "/", title: "Home" },
  {
    name: "projects",
    path: "/projects",
    title: "Projects",
    breadcrumb: "Projects",
    children: [
      {
        name: "project",
        path: "/:id",
        title: (state) => projectName(state.params),
        breadcrumb: (state) => projectName(state.params),
        children: [
          {
            name: "settings",
            path: "/settings",
            title: (state) => `${projectName(state.params)} settings`,
            breadcrumb: "Settings",
            requiredPermissions: ["projects:edit"],
          },
        ],
      },
    ],
  },
  {
    name: "reports",
    path: "/reports",
    title: "Reports",
    breadcrumb: "Reports",
    requiredPermissions: ["reports:read"],
  },
  {
    name: "admin",
    path: "/admin",
    title: "Admin",
    breadcrumb: "Admin",
    requiredPermissions: ["admin:access"],
    children: [
      {
        name: "users",
        path: "/users",
        title: "Users",
        breadcrumb: "Users",
        requiredPermissions: ["users:manage"],
      },
      {
        name: "audit",
        path: "/audit",
        title: "Audit log",
        breadcrumb: "Audit log",
      },
    ],
  },
];

export const routerOptions: Partial<Options> = {
  defaultRoute: "home",
  allowNotFound: true,
};
