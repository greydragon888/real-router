# React Route Meta Example

Routes that carry fields of their own: a page title, a breadcrumb label and the permissions a route requires. The code reads them with `getPluginApi(router).getRouteConfig(name)`, so the heading, the tab's title, the breadcrumbs, the menu and the access rules are kept on the routes rather than in switches over route names.

## What it covers

- **Typed fields.** `meta.ts` adds `title`, `breadcrumb` and `requiredPermissions` to the `Route` interface by module augmentation, and to `RouteConfigUpdate`, so `getRoutesApi(router).update()` takes them too. A title or a label is a string or a function of the state: a project's page is named after the project its `:id` names.
- **One read.** `routeMeta(router, name)` reads a route's fields with `getRouteConfig`. A route's chain, `projects` › `projects.project` › `projects.project.settings`, is the prefixes of its dotted name.
- **The heading and the tab's title** come from the nearest `title` up the chain: a route without one shows its parent's. A plugin writes the tab's title on every committed state, and the 404 has a title of its own.
- **Breadcrumbs.** A crumb for each route on the chain that has a `breadcrumb`. Each crumb links to its route with the page's params, and a route drops the params it does not declare.
- **One guard per route that requires something.** `permissionsPluginFactory` adds a guard with `getLifecycleApi(router).addActivateGuard()` to every route that declares `requiredPermissions`. It reads the field and the user's permissions when it runs, so an `update()` of the field takes effect on the next navigation. A guard runs when its route is entered, so a parent's requirement covers the routes under it: `admin.audit` requires nothing of its own and opens for whoever may open `admin`. A route added later is guarded as well: the plugin guards the routes again on every `subscribeChanges` event.
- **A route's own `canActivate` still runs.** A guard added through the lifecycle API takes the place of the route's own, so the plugin's guard runs that one as well.
- **The menu and the links say what they need.** `router.canNavigateTo()` asks the same guards. A closed link says which permissions its routes need and stays a link: the guard, not the note, keeps the user out. Following one shows the refusal through `RouterErrorBoundary`, read from the refused route's `requiredPermissions` (`error.segment`).
- **A role switch.** The role selector sets the router's `permissions` dependency. When the page on screen, or a route above it, needs a permission the new role lacks, the app leaves for Home in place of the page's history entry. The guards ran when the page was entered, and a navigation to the same page with `reload: true` runs none of them again.
- **An address the role may not open.** Opened by hand, the address refuses `start()`. The app starts on Home instead and says what the address needs. The role lives in the page's memory, so a reload starts as a viewer.

## Tests

- `tests/router.test.ts` — the router without a DOM: the fields `getRouteConfig` hands back, titles and the title plugin, the guards (a parent's requirement, a route added later, an updated field, a route's own `canActivate`, the plugin removed), the menu's notes, a refused start, a role switch
- `e2e/route-meta.spec.ts` — Playwright against the built app: the menu, titles and breadcrumbs, a refused link, the admin area as an auditor, a role switch and Back, a refused address, a 404

## Structure

```
src/
  main.tsx          ← the app's router with the browser and title plugins, startApp()
  router.ts         ← createAppRouter, startApp: a refused address starts on Home, switchRole
  routes.ts         ← the routes and their title, breadcrumb and requiredPermissions
  meta.ts           ← the Route augmentation, routeMeta(), routeChain(), pageTitle()
  permissions.ts    ← permissionsPluginFactory: a guard per route; blockedRoute(), lockNote()
  title.ts          ← the plugin that writes the tab's title
  roles.ts          ← roles and the permissions each holds
  projects.ts       ← the projects a project route's :id names
  App.tsx           ← the menu, the role card, the notices, the heading, RouteView
  components/
    Breadcrumbs.tsx ← a crumb per route with a breadcrumb
    GuardedLink.tsx ← a link and what it needs
    RoleCard.tsx    ← the role selector
    AccessAlert.tsx ← a notice the user can dismiss
  pages/            ← Home, Projects, Project, ProjectSettings, Reports, Admin, Users, Audit
../shared/Layout.tsx ← header and sidebar
../../../shared/styles.css
```

## Run

```bash
pnpm install
pnpm dev
pnpm test:unit
pnpm build && pnpm test:e2e
```
