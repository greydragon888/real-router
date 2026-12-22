/** What a route can require of the user. */
export type Permission =
  "projects:edit" | "reports:read" | "admin:access" | "users:manage";

export type Role = "viewer" | "editor" | "auditor" | "admin";

export const roles: readonly Role[] = ["viewer", "editor", "auditor", "admin"];

/** The role the app starts with; it lives in the page's memory. */
export const INITIAL_ROLE: Role = "viewer";

/** What each role holds. The auditor opens the admin area, not its users. */
export const rolePermissions: Readonly<Record<Role, readonly Permission[]>> = {
  viewer: [],
  editor: ["projects:edit", "reports:read"],
  auditor: ["reports:read", "admin:access"],
  admin: ["projects:edit", "reports:read", "admin:access", "users:manage"],
};
