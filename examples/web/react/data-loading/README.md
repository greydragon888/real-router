# React Data Loading Example

Demonstrates route-driven data loading with the lifecycle and preload plugins: a route's `onEnter` hook fetches its data into a shared store, its `onLeave` aborts a fetch still in flight, and its `preload` fetches ahead when a link to the route is hovered or touched.

## What it covers

- `onEnter` / `onLeave` on `products` and `products.detail` (`@real-router/lifecycle-plugin`) — the fetch, and its abort when the route is left
- `preload` on the same routes (`@real-router/preload-plugin`) — the data fetched ahead of the click
- A local `loadData(routeName, fetcher)` helper in `routes.ts` that writes the loading, error and data keys of a route into the store
- Shared store (`useSyncExternalStore`) for loading/error/data states
- Spinner while loading, error display on failure, data on success

## Structure

```
src/
  main.tsx        ← router with the browser, lifecycle and preload plugins
  App.tsx         ← RouteView.Self for products, RouteView.Match for products.detail
  routes.ts       ← routes with onEnter / onLeave / preload, and the loadData helper
  pages/
    Home.tsx         ← landing page
    ProductList.tsx  ← reads from store via useSyncExternalStore
    ProductDetail.tsx ← reads product detail from store
../../../shared/
  store.ts  ← microstore (loading/error/data keys per route)
  api.ts    ← mock API with 300ms delay
  styles.css
```

## Run

```bash
pnpm install
pnpm dev
```
