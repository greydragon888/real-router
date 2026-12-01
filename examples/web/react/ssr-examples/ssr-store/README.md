# Store-backed SSR (React)

The data lives in a store, and the router only says when to load it. Each route that shows data loads it in its `onNavigate` hook, through [`@real-router/lifecycle-plugin`](../../../../../packages/lifecycle-plugin), into the store the router hands it as a dependency. The server waits for its store and renders; the browser puts the server's snapshot into its store and hydrates. No SSR loader plugin is involved.

## How it works

**One router factory, one `lifecycle-plugin`.** `src/router/createAppRouter.ts` registers `lifecycle-plugin`, and both entries build their router with it. The server's request router is a clone of the base router this factory builds, and a clone carries the plugins of its base, so the server entry registers nothing on `scope.router`.

**The hooks are the same on both sides.** `src/router/routes.ts` loads in `onNavigate`, into `getDependency("store")`, from `getDependency("api")`. What differs is what each entry passes: the server reads the catalog in process (`src/catalog.ts`), the browser calls the server's JSON API (`src/client-api.ts`, served by `server/api.ts`). `load()` in `src/router/load.ts` skips a key the store already holds, and the hook returns the load, so `lifecycle-plugin` reports a failed one to the router's logger.

**The server** (`src/entry-server.tsx`), per request:

1. `createStore()` from the examples' shared microstore (`examples/shared/store.ts`) — a store of the request's own;
2. `createRequestScope(request, baseRouter, { store })` from `@real-router/ssr-utils`;
3. `scope.router.start(url)` — the route's hook starts its load into the store;
4. `withTimeout(state.name, STORE_BUDGET_MS, () => store.settled())` — `withTimeout` and `LoaderTimeout` from `@real-router/ssr-utils`. A `LoaderTimeout` sends the page with what the store holds;
5. `store.snapshot()` — what `renderToString` renders and what `serializeState` puts into the page, next to `serializeRouterState(state)`;
6. `scope.dispose()` in `finally`.

**The browser** (`src/entry-client.tsx`) builds its store with `createStore` from the server's snapshot — `globalThis.__STORE_STATE__`, or `{}` when the page carries none — before `hydrateRouter`. The hooks that run on hydration find the server's data there and load only what the server did not send.

**`StoreProvider`** (`src/StoreProvider.tsx`) takes the snapshot as well, and `useStoreValue` hands it to `useSyncExternalStore` as the server snapshot: hydration renders what the server rendered even when a load lands before React hydrates — from a client-side cache, say — and the page renders the store's value right after.

## Each request has its own store

A store shared by the requests — the module's `store`, cleared at the start of a request or not — puts one request's data into another's snapshot when their loads overlap. The e2e test sends `/products` (600 ms) and `/products/2` (100 ms) together: the product page renders while the list is still loading, and each snapshot carries its own route's key only.

## The budget, and a route that misses it

`STORE_BUDGET_MS` is 1000 ms. The products list (600 ms) and a product (100 ms) arrive in time; the sales report (2000 ms) does not. Its page goes out with "Loading report…" and an empty snapshot, the hook runs again on hydration, and the browser loads `/api/report`.

## A closed request

A request is closed when its `signal` aborts — the client went away. `createRequestScope` then stops the request's router, which aborts the hooks' signals: the loads they started stop, and the wait for the store ends. The server entry answers a closed request with `undefined` — neither a page nor an error — in two places:

- in the `catch` around `start()`: `start()` of a request that is closed already rejects with `CANCELLED`;
- before the render: a request closed while the store waited leaves `start()` resolved and its router stopped, and `App` reads `useRoute()`, which throws on a stopped router.

## A hook that throws

`/broken`'s `onNavigate` throws. `lifecycle-plugin` reports the error to the router's logger — on the server, a `console.error` line — and the navigation commits; the server answers the request and the ones after it.

## HTTP

The example shows where the data comes from, not an HTTP envelope. A page goes out without `Cache-Control`, with the weak `ETag` that Express's `res.send` derives from its content by default, and with status 404 for a path no route matches, 200 otherwise.

## Routes

| Path             | Store key                             | Load            |
| ---------------- | ------------------------------------- | --------------- |
| `/`              | —                                     | —               |
| `/products`      | `products`                            | 600 ms          |
| `/products/:id`  | `product:<id>`                        | 100 ms          |
| `/report?period` | `report:<period>` (`week` or `month`) | 2000 ms         |
| `/broken`        | —                                     | the hook throws |

## Running

```bash
pnpm dev          # Vite in middleware mode, http://localhost:3000
pnpm build:app    # dist/client + dist/server
pnpm preview      # the built server, http://localhost:3000 (PORT overrides)
pnpm test:e2e     # Playwright; builds and serves on port 3017
```

`/__bench/outcomes` on the built server counts the page requests `render()` answered with `undefined` (`closed`), the ones it threw on (`failed`) and the ones it has not ended yet (`pending`); the e2e tests read it.

## E2E

`e2e/ssr-store.spec.ts`:

- the server's HTML carries the data the store loaded;
- two overlapping requests: each snapshot carries its own route's data only;
- a hook that throws leaves the server answering the next request;
- a request closed while its store waits is not rendered, and `render()` does not throw;
- the built server entry, given a request that is closed already, renders nothing and writes nothing;
- a close ends the wait for the store: the loads stop, and `render()` returns long before the budget;
- hydration requests nothing the server sent, and a later navigation loads in the browser;
- a route that missed the server's budget is loaded by the browser;
- a load that lands before hydration does not change what hydration renders.
