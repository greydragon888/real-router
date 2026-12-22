# React Auth Guards Example

Demonstrates runtime route tree replacement for authentication, role-based access control via `canActivate`, unsaved-changes protection via `canDeactivate`, and the return to the page a signed-out visitor asked for.

## What it covers

- `getRoutesApi(router).replace()` — atomic route tree swap on login/logout (notifies subscribers; `clear()` is a teardown primitive and refuses on a running router, #1612)
- `getDependenciesApi(router).set("abilities", ...)` — injecting role-based abilities into DI
- `canActivate` guard reading abilities from DI via `getDep("abilities")`
- `canDeactivate` guard with `window.confirm` for unsaved changes (Settings page)
- `forwardTo: "dashboard"` — redirects `/` to `/dashboard` when logged in
- Return after sign-in (`returnTo.ts`) — a signed-out visitor who opens an address the public tree does not hold, `/settings?section=profile` say, lands on `/login` with that address, path and query, in `?returnTo`. The public tree has no private routes, so it cannot tell a private page from a missing one. A plugin's `onTransitionSuccess` does the redirect a microtask later, because a hook cannot navigate synchronously. By then a logged-in user keeps the 404, and a navigation that got there first, such as logout's own `home`, wins
- `openReturnTo()` — after the swap, matches `?returnTo` against the private tree and opens that page; the dashboard opens instead when there is no address, the private tree does not hold it, or the role guard refuses it. Matching against the router's own tree keeps the address inside the app, and both navigations replace the history entry, so Back skips the login page
- `allowNotFound: true` — shows 404 to a logged-in user for a URL no route of the private tree matches

A session the API ends under a page that is already open — a 401, then sign-in and the return to that page — is [session-expiry](../session-expiry).

## Structure

```
src/
  main.tsx        ← starts the router, mounts app
  router.ts       ← creates router with public routes, browser plugin + sign-in redirect
  App.tsx         ← swaps route tree on login/logout, dynamic sidebar
  routes.ts       ← publicRoutes (login declares ?returnTo) + privateRoutes with guards
  returnTo.ts     ← sign-in redirect plugin + openReturnTo()
  types.ts        ← AppDependencies (abilities)
  pages/
    Home.tsx / Services.tsx / Contacts.tsx ← public pages
    Login.tsx      ← auth form calling onLogin
    Dashboard.tsx  ← private page with logout
    Settings.tsx   ← canDeactivate demo (unsaved state via store)
    Admin.tsx      ← admin-only page (canActivate guard)
../../../shared/
  abilities.ts   ← defineAbilities(), can()
  api.ts         ← api.login() mock
  store.ts       ← user, settings:unsaved flag
  styles.css
```

## Run

```bash
pnpm install
pnpm dev
```
