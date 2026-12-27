# SSR Streaming Solid Example

> Real-Router with streaming SSR on Solid 2 — `renderToStream` + `<Loading>` + an async `createMemo` + `<Errored>` — and **zero router-specific streaming API**.

> **Progressive enhancement disclaimer.** This example **requires JavaScript** for interactivity. Without JS, the user sees only the streamed shell with `Loading reviews…` / `Loading related items…` placeholders — the deferred content never resolves because Solid's splice scripts (`$df()`) need to execute. The "no-JS reads the full page" property of the classical `ssr/` example does **not** hold here. This is an inherent property of streaming, not a bug. For applications that must work without JS, use the classical `ssr/` mode (full HTML in one buffered response) — the sibling [`examples/web/solid/ssr-examples/ssr/`](../ssr) awaits the same `renderToStream`, with async data on its `/async-page` route.

## What This Demonstrates

- **`@real-router/ssr-data-plugin` for critical data** — `state.context.data.product` resolves before the shell renders
- **Solid native streaming** via `renderToStream` from `@solidjs/web` — true out-of-order placeholders, the same model as React 19
- **`<Loading>` + an async `createMemo`** for deferred sections (reviews, related items) that ship as separate `<template id="...">` chunks once their data is there
- **Why no `defer()` from `@real-router/ssr-data-plugin` here?** Solid sends the value of an async memo in the stream, and hydration takes it from there — the settle scripts of `defer()` would send the same values a second time. The cross-adapter `defer()` API is available via `@real-router/solid/ssr` (`useDeferred`/`<Await>`/`<Streamed>`) but **this example stays on Solid-native primitives**. See `packages/ssr-data-plugin/CLAUDE.md` ("Adapters that intentionally don't dogfood `defer()`") for the full rationale
- **Per-route artificial delays** (600 ms reviews, 1200 ms related items) on **server only** — hydration takes the server's values and does not ask for them again. Exception: id `4` (`Broken Reviews Demo`) intentionally rejects (`Reviews.tsx`) — hydration takes the server's outcome, an error included, so the streamed HTML and the hydrated page both show the `<Errored>` fallback. `markSafeError` lets the message of that error reach the browser: in a production build Solid replaces the others with a generic one
- **`<Errored>` first-class** — each section is wrapped in `<Errored>` + `<Loading>`; a rejected promise renders the fallback of its section without affecting siblings. `ProductActions` demonstrates the **`reset` callback** path (`fallback={(err, reset) => ...}`) — clicking "Try again" re-attempts the failed branch without remounting the whole tree.
- **An error page with the status 500** — the `<Errored>` around the pages in `App.tsx` catches what no section does. `PageError.tsx` shows the page, sets the status through `<HttpStatusCode>` and resets the boundary on the next navigation. `entry-server.tsx` reads the status as soon as `renderToStream()` returns, ahead of the first chunk, and logs the error from `onError`. With no `<Errored>` above a `<Loading>` that still waits, an error elsewhere on the page ends the server process (`@solidjs/web` 2.0.6). Verified by Scenarios 25 + 26.
- **No `browser-plugin`** — each direct page load (typed URL, browser refresh, deep link, `page.goto()`) triggers a fresh streamed render. `<Link>` components emit correct `<a href>` HTML for crawlers and modifier-key clicks
- **Loader-driven 404** — `products.detail` loader throws `LoaderNotFound` for unknown ids; `entry-server.tsx` short-circuits the streaming pipeline and sends `404 + text/plain`. A `LOADER_NOT_FOUND` thrown while the shell renders gets the same 404. Same pattern as `svelte/ssr-streaming` and `angular/ssr` — gives streaming examples a clean way to bail out before the first chunk for missing data.
- **Test fixtures cover all branches** — `database.ts` ships 6 products: ids `1`/`2`/`3` (happy paths with reviews + related items, varying counts), id `4` (`Broken Reviews Demo` — `fetchReviews` rejects, exercises `<Errored>` containment on the server and in the hydrated page), id `5` (`Niche Cable Tester` — empty review/related lookups, exercises empty-state UI in `Reviews.tsx`/`RelatedItems.tsx`), id `6` (`Broken Page Demo` — `Stock.tsx` reads the `document`, which a server does not have: an error page from the server, and the whole page after "Try again" in the browser).
- **`onSettled` for client-only side effects** — `ProductActions` populates `window.__MOUNT_LOG__` in `onSettled`, which a server never runs, so the callback needs no `isServer` guard. Verified by Scenario 20.
- **A directive of the app's own (`trackView`)** — `src/actions/track-view.ts` registers an `IntersectionObserver` on the product article: `ref={trackView(() => ({ productId }))}`. In Solid 2 a directive is a function that returns a `ref`. `trackView` runs with the component, on a server too; the function it returns gets the element, and a server never calls it, so DOM-only APIs are safe there. Verified by Scenarios 23 + 24.

The router does **nothing streaming-specific**. All streaming behaviour comes from Solid's native `<Loading>` + `renderToStream` + async `createMemo`. Real-Router's role is identical to non-streaming SSR: per-request `createRequestScope()`, `start(url)`, plugin-driven critical data via `state.context.data`.

## How This Differs From Other Adapters

| | React 19 | Vue 3 | **Solid 2** |
| --- | --- | --- | --- |
| Streaming primitive | `renderToReadableStream` + `<Suspense>` | `renderToWebStream` + `<Suspense>` | `renderToStream` + `<Loading>` |
| Out-of-order placeholders | Yes (`<!--$?-->`) | No (sequential, blocking Suspense) | Yes (`<template id="...">` chunks) |
| Selective hydration | Yes — hydrates resolved islands as chunks arrive | No — `app.mount()` hydrates the whole tree atomically | Yes — with an entry that runs before the stream ends (see below) |
| Boundary semantics in SSR | Non-blocking, fallback first | Blocking, real content first | Non-blocking, fallback first |
| Hydration script | Auto via `renderToReadableStream` | Inline markers | **`generateHydrationScript()` is mandatory** in `<head>` |

Solid's streaming model is the closest non-React analogue: the server emits a fallback for every `<Loading>` boundary that waits, then the section's HTML arrives in a later HTTP frame and a tiny inline script puts it in place of the fallback.

**When the page becomes interactive.** The sections show as they arrive, and this page hydrates once, when the whole document is there: its entry is a `type="module"` script, which a browser runs at the end of the document. Solid can start earlier. With `__SSR_STATE__` ahead of the stream and an `async` entry, the shell of this page hydrates while the reviews are still on their way. Such an entry belongs after the shell: a cached one can run before the shell is there.

## Architecture

```
Server (per request):
  createRequestScope(req, baseRouter)
    → usePlugin(ssrDataPluginFactory(loaders))
    → start(url)                                   # critical data resolved (sync product)
    → generateHydrationScript()                    # injected into <head> BEFORE stream chunks
    → renderToStream(<HttpStatusProvider><RouterProvider><App /></RouterProvider></HttpStatusProvider>, {
        onError: (error) => console.error(error),
        onCompleteAll: () => scope.dispose(),
      }).readable                                  # ReadableStream<Uint8Array>: the shell first, then
                                                   # a chunk for each <Loading> once its data is there
    → httpStatusSink.code ?? (404 or 200)          # 500 when <PageError /> has rendered
    → scope.dispose() — idempotent via `disposed: boolean` guard
                          (onCompleteAll and the server's `cleanup()` in its `finally` call it;
                          only the first call disposes, a later one is a no-op)

Client (initial hydration only):
  createAppRouter()
    → usePlugin(ssrDataPluginFactory(loaders))     # reuses pre-resolved data via #596 — loader skipped
    → hydrateRouter(router, window.__SSR_STATE__)  # deposits parsed state in scratchpad, starts on the server's state
    → hydrate(() => <HttpStatusProvider><RouterProvider><App /></RouterProvider></HttpStatusProvider>, #root)
                                                   # claims streamed DOM, attaches handlers
                                                   # an async createMemo takes the server's value
                                                   # → no flash, no re-fetch
```

**Post-hydration loader skip (#596).** `hydrateRouter()` deposits the parsed `__SSR_STATE__` into a scratchpad in `@real-router/ssr-utils` for the start that commits the server's state. `ssr-data-plugin`'s start interceptor reads the scratchpad and writes the server-resolved value to `state.context.data` directly, skipping the loader call. Result: zero loader-driven calls on first paint after hydration. Verified by `post-hydration loader skip (#596)` Playwright tests in [`e2e/ssr-streaming.spec.ts`](e2e/ssr-streaming.spec.ts).

## Solid-Specific Gotchas

- **`generateHydrationScript()` is mandatory.** Without it the inline scripts that put the sections in place throw, so the fallbacks stay, and `hydrate()` throws as well. Server returns `hydrationScript` as a separate `RenderResult` field; the Express layer injects it ahead of the body stream
- **One render, one consumer.** `readable`, `pipe()`, `pipeTo()` and awaiting the result each consume the render: use one of them. The example hands `readable` to the server, which reads it chunk by chunk
- **`<Errored>` for errors, `<Loading>` for data on its way.** A rejected async `createMemo` goes to the nearest `<Errored>`, a pending one to the nearest `<Loading>`. `<Show fallback={<…>}>` is conditional rendering and sees neither
- **`createMemo(() => fetchReviews(props.productId))`** — what the memo reads before it returns the promise is what it depends on: Solid runs it again when `props.productId` changes. Reading the memo gives the value itself, not a promise
- **An async read outside every `<Loading>` holds the shell back.** [`RouteView`](../../../../../packages/solid/src/components/RouteView/helpers.tsx) wraps a `Match` or `Self` in `<Loading>` only when a `fallback` prop is passed; here each section has a `<Loading>` of its own inside the component
- **No adapter-specific Vite resolution.** `@real-router/solid` publishes its JSX source under the `solid` export condition. `@solidjs/vite-plugin` resolves it, bundles the adapter into the SSR build, and compiles it with this app's `ssr: true` settings: for a server on the server, for hydration in the browser. `vite.config.ts` resolves the adapter the way an npm consumer's config does.
- **Defensive `<Show fallback>` in `ProductDetail`.** The component wraps its body in `<Show when={data()} fallback={<p data-testid="product-not-found">…</p>}>` even though `LoaderNotFound` short-circuits the pipeline before render — the fallback is a belt-and-braces guard against a misconfigured loader, not a runtime path that fires under normal SSG/SSR flow

## Run

```bash
pnpm dev          # Express + Vite middleware (HMR), http://localhost:3000
                  # `predev` hook runs `pnpm -w run use-checkout`: the packages
                  # of this checkout are built and installed before the dev
                  # server starts
pnpm build:app    # tsc + vite build (client + ssr bundles)
pnpm preview      # NODE_ENV=production tsx server/index.ts
pnpm test:e2e     # Playwright
```

## E2e Coverage

[`e2e/ssr-streaming.spec.ts`](e2e/ssr-streaming.spec.ts) — Playwright scenarios (numbered 1–20 plus 22–26, with one historical gap at 21):

- baseline (404, per-request isolation, no hydration warnings, critical data round-trip, deferred section visibility, `<template id="…">` OOO chunks, `_$HY` injection, fallback flicker) — Solid-specific OOO behaviour
- **Scenario 16**: typed `LoaderNotFound` for unknown product id → `404 + text/plain`. Streaming pipeline short-circuits before the first chunk.
- **Scenario 17 (Solid-unique)**: `node:http` TCP frame timing — empirically measures **multiple TCP frames spanning the slowest server-side delay (>400 ms)**. This is the empirical proof that Solid streaming is **actually streaming** at the HTTP level. Compare with Scenario 12 of `svelte/ssr-streaming` and the `node:http` reproducer in `angular/ssr-streaming`'s README — both measure 1 frame, ~0 ms span: Svelte's example is deferred-data SSR and Angular's "streaming" is client-side incremental hydration, neither a progressive HTTP flush.
- **Scenario 18 (Solid-unique)**: per-chunk content inspection — fallback marker appears in an early chunk, resolved review markup arrives in a later chunk. Proves the SERVER genuinely emits resolved sections separately from the shell, not just splits one buffered string across multiple TCP frames.
- **Scenario 19**: `<Errored>` `reset` callback — clicking "Try again" re-attempts the failed branch without remounting the whole tree (Solid-distinct from React's error boundary which requires a key change to retry).
- **Scenario 20**: `onSettled` SSR-safety — wire response contains zero references to `window.__MOUNT_LOG__`; the callback runs only in the browser, after hydration.
- **Scenario 22**: HEAD request — early-exits the streaming pipeline (`200` + `Content-Type`, empty body, fast). Cheap probe path that bypasses the full render so health checks / link previewers don't wait for the slowest section.
- **Scenario 23**: `trackView` directive — `IntersectionObserver` fires on hydration and populates `window.__VIEW_LOG__` with the product id.
- **Scenario 24**: `trackView` SSR-safety — server HTML never references `window` or `__VIEW_LOG__`; a server never calls the function that takes the element.
- **Scenario 25**: a page that throws on the server — a 500 with the error page, and the server answers the next request.
- **Scenario 26**: the error page goes on the next navigation, and "Try again" renders the page in the browser.

- **Removed from Vue baseline:** scenario "critical content precedes deferred sections" — Solid's OOO model can deliver deferred content out of source order, so the positional invariant does not hold
- **Removed from Vue baseline:** "no fallback flicker" — Solid's OOO model intentionally ships fallbacks first; the inverse (`reviews-section` is eventually visible) is asserted instead

## Why Not `<Await>` / `defer()` Here?

`@real-router/solid/ssr` ships `<Await>`, and `@real-router/ssr-data-plugin` ships `defer()`: one loader shape for the adapters of every framework. In an app that is Solid alone, `<Loading>` + an async `createMemo` + `<Errored>` gives the same with one less abstraction layer.

```tsx
<Errored fallback={(err) => <p>Error: {(err() as Error).message}</p>}>
  <Loading fallback={<Spinner />}>
    <DataView productId={data.product.id} />
  </Loading>
</Errored>
```

## Library Philosophy

This example demonstrates Real-Router's library-first stance: **delegate to Solid native primitives instead of inventing router-specific streaming APIs**. The `<Loading>` boundary, the async `createMemo`, and `renderToStream` form the complete streaming SSR contract that Solid ships — the router just provides per-request isolation and per-route critical data.

## See Also

- [`@real-router/ssr-data-plugin`](../../../../../packages/ssr-data-plugin)
- [`examples/web/react/ssr-examples/ssr-streaming/`](../../../react/ssr-examples/ssr-streaming) — React 19 counterpart with the same OOO model
- [`examples/web/vue/ssr-examples/ssr-streaming/`](../../../vue/ssr-examples/ssr-streaming) — Vue 3 counterpart with blocking SSR Suspense
- Solid docs: [Rendering and SSR](https://docs.solidjs.com/concepts/rendering-and-ssr), [`renderToStream`](https://docs.solidjs.com/reference/solid-web/rendering-ssr/render-to-stream), [`<Loading>`](https://docs.solidjs.com/reference/solid-js/components-jsx/loading), [`createMemo`](https://docs.solidjs.com/reference/solid-js/reactivity/create-memo), [`<Errored>`](https://docs.solidjs.com/reference/solid-js/components-jsx/errored)
