# React Combined Example

An app with a public and a private area, where the features of the other examples work together: a route tree that login swaps, guards that read the user's abilities through DI, an async guard behind a progress bar, a leave guard for unsaved changes, a lazy page kept alive, nested routes with breadcrumbs, a product list loaded by its `?page` and `?sort`, and a `?lang` that every navigation keeps.

Sign in as `alice@example.com` (admin), `bob@example.com` (editor) or `carol@example.com` (viewer), with any password.

## What it covers

- **Route tree swap.** The router starts with the public routes, `home` and `login`. Login swaps them for the private ones with `getRoutesApi(router).replace(privateRoutes)` and sets the `abilities` dependency through `getDependenciesApi(router)`; logout swaps them back. With `allowNotFound: true` a private URL opened while signed out renders the 404 page. In the private tree `home` forwards to `dashboard` (`forwardTo`).
- **`canActivate` with DI.** `admin`'s guard factory reads `abilities` through `getDep` and admits the admin role only. [route-meta](../route-meta) keeps such a rule on the route instead, in a `requiredPermissions` field that one guard per route reads.
- **Async guard.** `checkout`'s `canActivate` resolves after 600 ms and rejects when its `signal` aborts, as it does when another navigation starts. `useRouterTransition()` shows the progress bar meanwhile.
- **`canDeactivate`.** `settings` asks `confirm()` before leaving while its display-name field is not empty, a flag `Settings` keeps in the store. The guard answers a boolean, not a promise: a Back onto a URL no route matches ends in `navigateToNotFound()`, which cannot wait for one.
- **Lazy page kept alive.** `dashboard` is a `React.lazy` component under `RouteView.Match keepAlive` with a fallback. Its button toggles `?lang` with `reload: true`.
- **Nested routes.** `users` and `users.profile` render through a nested `RouteView`, with breadcrumbs from `useRouteUtils().getChain()`.
- **A list loaded by its search params.** `products` declares `?page&sort`, validates them with a zod `searchSchema` and fills them from `defaultSearch`. Its `onNavigate` hook (`@real-router/lifecycle-plugin`) loads the page and the order they name into the shared store, under a key per page and order, on the `signal` the plugin hands the hook; a change of `?page` or `?sort` aborts the load of the page before. Its `preload` (`@real-router/preload-plugin`) fetches the same key when a link to the route is hovered or touched, and the load does not fetch what the store already holds or a preload is still fetching. `products.detail` loads `product:<id>` the same way. The list has a sort select and Previous / Next, keeps `?lang` when it navigates, and says when a page past the end is empty.
- **Persistent `?lang`.** `persistentParamsPluginFactory({ lang: "en" })` carries `?lang` into every navigation.
- **Validation in development.** `import.meta.env.DEV && validationPlugin()` registers `@real-router/validation-plugin` under `pnpm dev`, and `vite build` leaves its code out of the bundle. It checks the routes when it registers and every tree `replace()` swaps in, so a `forwardTo` or a `defaultRoute` that names no route throws, and it refuses a navigation call whose params the URL cannot hold, such as `navigate("users.profile", { id: NaN })`.
- **Plugins in `router.ts`:** validation in development, browser, persistent params, search schema in `development` mode (it logs a rejected value and restores the default), logger (transitions in the console), lifecycle and preload. `queryParams: { numberFormat: "auto" }` makes `?page` a number.
- **Error states.** A failed load shows its error on the list and the detail page, a wrong email shows a toast on the login page, and an unknown URL renders `RouteView.NotFound`.
- `RouterProvider announceNavigation` announces each new page to screen readers. A new order or page of the list changes the query alone, and the focus stays on the `<select>` or the button.

## Tests

- `tests/router.test.ts` — the router without a DOM: guards, the route tree swap, the data hooks with preload and abort, `AbortSignal` cancellation, Back and Forward over `memory-plugin`, both route trees under `validation-plugin`
- `tests/components.test.tsx` — the pages through Testing Library
- `e2e/combined.spec.ts` — Playwright against the built app

The [Testing](https://github.com/greydragon888/real-router/wiki/Testing) page of the wiki walks through these patterns.

## Structure

```
src/
  main.tsx        ← starts the router, RouterProvider with announceNavigation
  router.ts       ← createRouter with the public routes and the seven plugins, validation in development only
  routes.ts       ← public and private routes, the guards, the data hooks, the store keys
  App.tsx         ← login / logout, the route tree swap, the top-level RouteView
  types.ts        ← AppDependencies: the abilities the guards read
  root-augment.guard.ts ← type-level check that the plugins' route fields stay typed
  components/
    ProgressBar.tsx  ← shown while a transition is pending
  pages/
    Home.tsx, Login.tsx, Dashboard.tsx (lazy), Settings.tsx, Admin.tsx, Checkout.tsx
    ProductList.tsx  ← the list of the page and order in the URL, sort and pagination
    ProductDetail.tsx
    UsersLayout.tsx  ← nested RouteView and breadcrumbs
../shared/Layout.tsx  ← header and sidebar
../../../shared/
  abilities.ts  ← roles → abilities, can()
  api.ts        ← mock API with a 300 ms delay
  store.ts      ← microstore
  styles.css
```

## Run

```bash
pnpm install
pnpm dev
pnpm test:unit
pnpm build && pnpm test:e2e
```
