# Streaming SSR Preact Example

> Real-Router with Preact streaming SSR — `preact-render-to-string`'s `renderToReadableStream` over `Transfer-Encoding: chunked`.

## What This Demonstrates

- **`@real-router/ssr-data-plugin` for critical + deferred data** — `state.context.data.product` resolves before shell renders; reviews and related items are deferred via `defer({ critical, deferred })` and stream in via inline `<script>__rrDefer__("key", json)</script>` settle scripts emitted by `injectDeferredScripts`
- **`@real-router/preact/ssr` consumer surface** — `<Await name="reviews">{(reviews) => …}</Await>` + `<Streamed>` (Suspense alias) backed by `useDeferred(key)`. `<Await>` throws the promise to `<Suspense>` and keeps its status on the promise object, so it works on Preact 10 and 11
- **Preact streaming primitive** — `renderToReadableStream` from `preact-render-to-string/stream` (since 6.5.x, Jan 2025)
- **HTTP-level streaming** — Express server pipes the readable-stream chunks; `Transfer-Encoding: chunked` confirmed in response headers; settle scripts ride the same chunked transfer
- **Per-request `createRequestScope`** — each request gets an isolated router, disposed through `cleanup()` in the server's `finally`
- **Typed `LoaderNotFound`** — short-circuits to plain-text 404 BEFORE constructing the stream (no leak)
- **Per-route `Cache-Control`** — applies to streaming responses too

## Honest divergence from React 19 streaming

This example demonstrates what Preact streaming SSR **actually can do**, with honest divergences from React 19 documented:

| React 19 feature | Preact status | This example's approach |
|---|---|---|
| `renderToReadableStream` Web Stream output | ✅ since `preact-render-to-string@6.5.x` | **Used** as the pipeline |
| `<Suspense>` + `lazy()` + dynamic import for code-split streaming | ✅ since `@6.6.x` (out-of-order via `<preact-island>` custom element) | **Used** for the specs section — see below |
| `<Suspense>` + `use(promise)` for in-component data deferral | ✅ on Preact 11, from `preact/compat`; Preact 10 has no such hook | **`<Await>` from `@real-router/preact/ssr`**, which works on both majors: it throws the promise and keeps `.status`/`.value`/`.reason` on it (same shape React 19's internal `use()` cache uses); on Preact 11 `use(useDeferred(key))` reads the same promise. Reviews and related items are wired through `defer({ deferred: { reviews, related } })` |
| Async function components inside `<Suspense>` (server-only render) | ⚠️ empirically: renderer treats async returns as undefined and silently skips | Not used; `<Await>` synchronously throws the deferred promise instead |
| Selective hydration on individual islands | ⚠️ partial — a boundary whose code is still loading hydrates when the code arrives; no priorities by interaction | The client entry is a module script, so hydration starts once the whole response has arrived, the `__rrDefer__` settle scripts included |

### Out-of-order streaming with `<preact-island>` custom element

When a `<Suspense>` boundary has to wait, for a `lazy()` component or for a promise that `<Await>` throws, `renderToReadableStream` emits:

1. The page shell, with the fallback HTML of the boundary between two comment markers, `<!--$s:N-->` and `<!--/$s:N-->`.
2. Right after the shell, a `<div hidden>` with a small bootstrap `<script>` that defines a `<preact-island>` custom element.
3. For each boundary, once it resolves: `<preact-island hidden data-target="N">…resolved content…</preact-island>`. The chunks come in the order the boundaries resolve.
4. The custom element's `connectedCallback` removes the fallback nodes between the markers and inserts the resolved children in their place — without any framework intervention.

A boundary with nothing to wait for is rendered in place, without markers.

This is functionally equivalent to React 19's `<!--$?-->` placeholder + `<template id="B:0">` mechanism, just with a different wire signature. **Verified end-to-end by 4 dedicated e2e tests** in `e2e/ssr-streaming.spec.ts`:
- Resolved specs section is present in the streamed HTML.
- A `<preact-island>` and its bootstrap script are in the response.
- Vite emits `ProductSpecs` as a separate client chunk under `dist/client/assets/`.
- Post-hydration DOM contains the resolved specs.

### Module-cache caveat (the same pitfall React docs warn about)

`lazy(() => import("./X"))` caches the resolved module at module scope. The fallback is therefore emitted **only on the first SSR after server start**; subsequent renders see the cached module synchronously and skip the fallback entirely. This is identical to `React.lazy`'s behaviour and the reason the React streaming guide recommends `useMemo`-per-render promises for visible-on-every-request streaming.

The e2e suite asserts what holds **regardless of cache state** (resolved content present, code-split chunk on disk) plus filesystem-level proof that code-splitting really happened. We deliberately do not assert "fallback is always present" — that would be flaky against the cache.

### What's still beyond Preact

- **Prioritised hydration** — React 19 hydrates first the boundary that the user touches; Preact has no counterpart.
- **Async function components** — silent skip in `renderToReadableStream`; do not use them in Preact streaming pipelines.

## Architecture

```
server/
  dev.ts              Express + Vite middleware (HMR), pipes stream to res
  index.ts            Express production server, pipes stream + Cache-Control
src/
  database.ts         In-memory mock store (products, reviews, related items)
  entry-server.tsx    render(url, ctx) → { stream?, ssrJson, statusCode, signal, cleanup, rawBody?, contentType?, deferBootstrap }
  entry-client.tsx    hydrateRouter() + Preact hydrate()
  App.tsx             Shared component tree
  components/
    ProductsList.tsx  Product list (renders state.context.data.products)
    ProductDetail.tsx Detail page (Reviews + RelatedItems + lazy ProductSpecs)
    Reviews.tsx       Reads the deferred reviews through <Await>
    RelatedItems.tsx  Reads the deferred related items through <Await>
    ProductSpecs.tsx  Loaded via lazy(() => import(…)) — separate chunk, code-split streaming
  pages/
    Home.tsx, NotFound.tsx
  router/
    routes.ts, loaders.ts, cache-policies.ts, createAppRouter.ts
```

## Streaming flow

```
Server (per request):
  createRequestScope(req, baseRouter)
    → usePlugin(ssrDataPluginFactory(loaders))
    → start(url)                                  # critical data resolved
    → renderToReadableStream(<RouterProvider><App /></RouterProvider>)
                                                  # ReadableStream<Uint8Array>
  Express:
    → write(template-head)                        # immediate
    → for each chunk: response.write(chunk)       # streaming
    → write(template-tail + __SSR_STATE__ script) # final
    → response.end()
    → cleanup() — scope.dispose() runs in finally

Client:
  createAppRouter()
    → usePlugin(ssrDataPluginFactory(loaders))
    → hydrateRouter(router, window.__SSR_STATE__) # deposits parsed state in scratchpad, starts on the server's state
                                                  # ssr-data-plugin reads context.data from scratchpad (#596) — loader skipped
    → hydrate(<RouterProvider><App /></RouterProvider>, root)
```

**Post-hydration loader skip (#596).** `hydrateRouter()` deposits the parsed `__SSR_STATE__` into a scratchpad in `@real-router/ssr-utils` for the start that commits the server's state. `ssr-data-plugin`'s start interceptor reads the scratchpad and writes the server-resolved value to `state.context.data` directly, skipping the loader call. Result: zero loader-driven calls on first paint after hydration. Verified by `post-hydration loader skip (#596)` Playwright tests in [`e2e/ssr-streaming.spec.ts`](e2e/ssr-streaming.spec.ts).

## Run

```bash
pnpm dev          # Express + Vite middleware (HMR), http://localhost:3000
pnpm build:app    # tsc + vite build (client + ssr bundles)
pnpm preview      # NODE_ENV=production tsx server/index.ts
pnpm test:e2e     # Playwright tests
```

## E2e scenarios

[`e2e/ssr-streaming.spec.ts`](e2e/ssr-streaming.spec.ts):

- **Pages** — home with the SSR state script; the products list with critical loader data and its links; a product with the shell and both deferred sections
- **Streaming** — `Transfer-Encoding: chunked` on every page; concurrent requests stay isolated; without JavaScript the critical shell stands, and the deferred sections stay hidden
- **`lazy()` + `<Suspense>`** — the tests listed under "Out-of-order streaming" above
- **HTTP** — 404 for an unknown product id (typed `LoaderNotFound` short-circuits, no chunked transfer); `Cache-Control` per route
- **Hydration** — no console errors; the shape of `__SSR_STATE__`; the loader skip (#596) and the per-route SSR mode (#597)

## Loader-driven HTTP

`@real-router/ssr-data-plugin/errors` re-exports `LoaderNotFound` from `@real-router/ssr-utils`. The `products.detail` loader throws it for unknown ids; `entry-server.tsx` catches BEFORE the stream is constructed and returns a plain-text 404 result. On any other error from `start()` onwards, the same `catch` disposes the scope and rethrows, unless the request has closed: then `render()` resolves `undefined`.

## Required: `resolve.dedupe` for Preact

`vite.config.ts` pins `resolve.dedupe: ["preact", "preact/hooks", "preact/jsx-runtime"]` — required to avoid two-copies-of-preact in the bundle. See [`../ssr/README.md`](../ssr/README.md#required-resolvededupe-for-preact-in-monorepo-vite-configs) for the full explanation; same fix lands in all four SSR examples.

## See Also

- [`../ssr/`](../ssr) — classical Preact SSR (`renderToStringAsync`), full feature parity with React equivalent
- [`../ssg/`](../ssg) — build-time pre-rendering
- [`../../../react/ssr-examples/ssr-streaming/`](../../../react/ssr-examples/ssr-streaming) — React 19 reference with `use(promise)` + selective hydration
- [Preact SSR guide](https://preactjs.com/guide/v11/server-side-rendering/) — official docs of the server renderers
- [`preact-render-to-string` releases](https://github.com/preactjs/preact-render-to-string/releases) — streaming added in 6.5.x
