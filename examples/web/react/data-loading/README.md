# React Data Loading Example

Demonstrates route-driven data loading with the lifecycle and preload plugins: a route's `onNavigate` hook fetches its data into a shared store on the hook's `signal`, and its `preload` fetches ahead when a link to the route is hovered or touched, so the click shows the data without asking again.

## What it covers

- `onNavigate` on `products` and `products.detail` (`@real-router/lifecycle-plugin`) — the fetch, on the `signal` the plugin hands the hook; the next navigation that commits aborts it, and one the guards refuse does not
- `preload` on the same routes (`@real-router/preload-plugin`) — the data fetched ahead of the click
- Local `load` and `preload` helpers in `routes.ts`: each skips a key the store already holds, and `load` waits for a preload still in flight instead of fetching again. Nothing refreshes a key once loaded: the data is fetched once per page load
- Store keys per resource — `products`, `product:<id>` — and `<key>:error` for a failed load; `ProductDetail` reads its key from the route's `:id`
- Shared store (`useSyncExternalStore`): a key not in the store yet reads as loading
- Spinner while loading, error display on failure, data on success

## Structure

```
src/
  main.tsx        ← router with the browser, lifecycle and preload plugins
  App.tsx         ← RouteView.Self for products, RouteView.Match for products.detail
  routes.ts       ← routes with onNavigate / preload, the load and preload helpers, the store keys
  pages/
    Home.tsx         ← landing page
    ProductList.tsx  ← reads from store via useSyncExternalStore
    ProductDetail.tsx ← reads product detail from store
../../../shared/
  store.ts  ← microstore (data and error keys per resource)
  api.ts    ← mock API with 300ms delay
  styles.css
```

## Run

```bash
pnpm install
pnpm dev
```
