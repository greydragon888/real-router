# SSR Solid Example

> Real-Router with classical SSR on Solid 2 — an awaited `renderToStream` + `generateHydrationScript()` over Express + Vite.

## What This Demonstrates

- **`@real-router/ssr-data-plugin` for critical data** — `state.context.data` resolves before render, mirrors React/Vue
- **`await renderToStream(…)` from `@solidjs/web`** — waits for every `<Loading>` boundary and gives the whole HTML as one string. A page without one is ready at once; a page with one (e.g. `/async-page`) holds the response until its data is there. `renderToString` does not wait and sends the `<Loading>` fallback; the same `renderToStream` read as a stream sends the sections as they get ready — see `../ssr-streaming/`.
- **`generateHydrationScript()` from `@solidjs/web`** — Solid-only artifact that must be injected into `<head>` so the client hydration runtime (`_$HY`) finds the SSR snapshot
- **`hydrate()` from `@solidjs/web`** — separate from `render()`. Use `hydrate(() => <App />, root)` after `await hydrateRouter(router, ssrState)` so the router state is rebuilt before Solid claims the DOM
- **Per-request `createRequestScope()`** — guard plugins (`canActivate`) read the deps of `createRequestScope(req, baseRouter, { currentUser })`, which adds `abortSignal`, so concurrent requests do not bleed state. `server/_auth.ts` and `entry-client.tsx` parse the same `userId` / `auth` cookies via shared `_known-users.ts` so the post-hydration `canActivate` outcome matches the SSR pass.
- **`@real-router/browser-plugin` only on the client** — `entry-server.tsx` does not register it (it touches `globalThis.history`/`window.location`)
- **`ssr: true` of `@solidjs/vite-plugin`** — required. Compiles the client bundle for hydration and the server bundle for a server, both with hydration keys. Without it, the server's HTML carries no keys, and the page cannot be hydrated
- **Loader-driven HTTP semantics** — typed loader errors (`LoaderRedirect`, `LoaderNotFound`, `LoaderTimeout` from `@real-router/ssr-data-plugin/errors`, which re-exports them from `@real-router/ssr-utils`) are caught by `entry-server.tsx` and mapped to `301/302`, `404`, and `504` responses. `users.profile` throws `LoaderNotFound` for unknown ids → 404; `legacyUser` (`/legacy-user/:id`) throws `LoaderRedirect("/users/:id", 301)` — canonical-URL pattern; `slow` (`/slow`) demonstrates `withTimeout()` — sleeps 5 s but is wrapped in 250 ms budget, server responds 504 instead of hanging.
- **Per-route `<head>` with `@solidjs/meta`** — `meta.ts` resolves `PageMeta` per route (title + description), and `<AutoMeta />` renders it as `<Title>` and `<Meta>`. On the server their markup comes out through the `onHead` option of `renderToStream`, and `entry-server.tsx` splices it into the `<!--ssr-head-->` placeholder. In the browser hydration keeps the server's tags, and a navigation updates them. `/users` reflects the current `?sort` param in its `<title>`.
- **Page-level async data** — `/async-page` reads an async `createMemo` inside `<Loading>`, with a 500 ms delay on the server. The response waits for it (a single buffered string, no chunked transfer), and hydration takes the server's value from the page instead of asking for it again.
- **`createUniqueId` for SSR-safe stable IDs** — `/form` uses `createUniqueId()` for `<label htmlFor>` + `<input id>` + `aria-describedby` bindings. Server-rendered IDs are deterministic; client hydration sees the same values — no hydration mismatch, accessibility relations stay intact.
- **SSR boundaries demo** — `<ClientOnly>` + `<ServerOnly>` from `@real-router/solid/ssr` on the Home page (#604). `e2e/ssr-boundaries.spec.ts` verifies server HTML emits the SSR-side branch with JS disabled and the post-hydration DOM swaps both branches without `console.error` hydration mismatch warnings.

## Architecture

```
Server (per request):
  createRequestScope(req, baseRouter, { currentUser })
    → usePlugin(ssrDataPluginFactory(loaders))
    → start(url)                                   # critical data resolved
    → await renderToStream(<RouterProvider><App /></RouterProvider>, { onHead })
                                                   # waits for every <Loading>; onHead gives the <head> markup
    → generateHydrationScript()                    # injected into <head>, before client bundle
    → serializeRouterState(state) → __SSR_STATE__  # name, params, search, path, context
    → scope.dispose() in finally

Client (initial hydration):
  createAppRouter({ currentUser })
    → usePlugin(browserPluginFactory(), ssrDataPluginFactory(loaders))
    → hydrateRouter(router, window.__SSR_STATE__)  # deposits parsed state in scratchpad, starts on the server's state
                                                   # ssr-data-plugin reads context.data from scratchpad (#596) — loader skipped
    → hydrate(() => <RouterProvider><App /></RouterProvider>, #root)
                                                   # claims DOM, attaches handlers
                                                   # browser-plugin handles SPA nav after this
```

**Post-hydration loader skip (#596).** `hydrateRouter()` deposits the parsed `__SSR_STATE__` into a scratchpad in `@real-router/ssr-utils` for the start that commits the server's state. `ssr-data-plugin`'s start interceptor reads the scratchpad and writes the server-resolved value to `state.context.data` directly, skipping the loader call. Result: zero loader-driven calls on first paint after hydration. Verified by `post-hydration loader skip (#596)` Playwright tests in [`e2e/ssr.spec.ts`](e2e/ssr.spec.ts).

## Solid-Specific Gotchas

- **`generateHydrationScript()` is mandatory.** Without it `hydrate()` throws, and the page stays as the server sent it: its links load documents, and nothing else on it answers. The server returns `hydrationScript` as a separate field; the Express handler injects it via the `<!--ssr-hydration-script-->` placeholder
- **`hydrate` ≠ `render`.** Both live in `@solidjs/web` but they are different functions: `hydrate()` claims the server's DOM, `render()` adds to what is there. With `render()` the page shows twice — the server's copy, which answers nothing, and a new one below it — and the console says nothing
- **Hooks return `Accessor<T>` even on the server.** `useRoute()` returns `Accessor<RouteState>` — read with `routeState().route.context.data`, not `routeState.route.context.data`
- **Components run once.** Solid components do not re-execute on prop changes; signals propagate updates. A component does not wait for its data either: an async `createMemo` does, and `<Loading>` around the reader stands in until then
- **`onSettled` is SSR-safe.** A server never runs an `onSettled` callback, nor the second half of a `createEffect`. The adapter's `RouterProvider` starts `announceNavigation`/`scrollRestoration`/`viewTransitions` there, so they need no `isServer` branch
- **No adapter-specific Vite resolution.** `@real-router/solid` publishes its JSX source under the `solid` export condition. `@solidjs/vite-plugin` resolves it, bundles the adapter into the SSR build, and compiles it with this app's `ssr: true` settings: for a server on the server, for hydration in the browser. `vite.config.ts` resolves the adapter the way an npm consumer's config does.

## Run

```bash
pnpm dev          # Express + Vite middleware (HMR), http://localhost:3000
                  # `predev` hook runs `pnpm -w run use-checkout`: the packages
                  # of this checkout are built and installed before vite starts.
pnpm build:app    # tsc + vite build (client + ssr bundles)
pnpm preview      # NODE_ENV=production tsx server/index.ts
pnpm test:e2e     # Playwright
```

`server/dev.ts` mirrors the same AbortController + Cache-Control wiring as `server/index.ts` — only ETag is prod-only.

## Mapping Loader Errors to HTTP

`entry-server.tsx` inspects the `code` field of any error thrown out of `router.start()`:

| Error `code`       | HTTP response                                |
| ------------------ | -------------------------------------------- |
| `CANNOT_ACTIVATE`  | `302 Location: /` (auth guard rejected)      |
| `LOADER_REDIRECT`  | `301/302 Location: error.target`             |
| `LOADER_NOT_FOUND` | `404 Not Found` (text/plain)                 |
| `LOADER_TIMEOUT`   | `504 Gateway Timeout` (text/plain)           |
| anything else      | propagates → 500 with `<server-error>` body  |

Trade-offs:
- The `404`/`504` bodies are plain text rather than the SSR-rendered NotFound page. Rendering a rich 404 would require a second render with a different URL — kept simple in this demo.
- `withTimeout()` cancellation is cooperative (#598): the loader receives `{ signal }` that aborts *before* the race rejects with `LoaderTimeout`, so loaders threading `signal` into their I/O actually cancel the work. The `slow` loader composes the deadline with `options.upstreamSignal` (client disconnect from per-request DI).

## Render-time HTTP status: `<HttpStatusCode />` dogfood

Complementary HTTP-status path for render-time decisions (where the status is decided by the rendered component, not by a loader). `src/pages/NotFound.tsx` mounts `<HttpStatusCode code={404}/>` from `@real-router/solid/ssr`; `entry-server.tsx` creates a per-request `createHttpStatusSink()`, wraps the rendered tree in `<HttpStatusProvider sink={sink}>`, and reads `sink.code ?? 200` once the render is awaited to set `RenderResult.statusCode`.

Replaces the prior `state.name === UNKNOWN_ROUTE ? 404 : 200` server-side check with a render-time signal: NotFound declares its own status, decoupling HTTP semantics from server-side state inspection. Loader-driven errors still use the typed-error catch path.

`src/pages/PageError.tsx` declares `500` the same way. It is the fallback of the `<Errored>` around the pages in `App.tsx`: a page that throws gets an error page inside the app, and the `onError` of `renderToStream` logs the error. The fallback resets the boundary on the next navigation, because a page that has failed on the server has not run in the browser, and nothing in it hears that navigation. `/broken-page` shows it: the page reads the `document`, which a server does not have. With no `<Errored>` above a `<Loading>` that still waits, such an error ends the server process (`@solidjs/web` 2.0.6).

**Solid-specific: the client mounts the provider too.** The hydration keys (`_hk`) in the HTML count the components above an element. With `<HttpStatusProvider>` on the server and not on the client, no key matches: nothing on the page becomes interactive, and a development build of Solid warns of a `Hydration key miss` for each element. So `entry-client.tsx` creates a throwaway `createHttpStatusSink()` and wraps the `<RouterProvider>` in `<HttpStatusProvider sink={…}>` as the server does; the client sink is never read (status was already set on the wire). Vue's example does the same; React/Preact don't need it (no per-component DOM markers).

3 dedicated e2e tests verify the dogfood: render-time path on JS-disabled fetch (`/nonexistent` → 404 + NotFound HTML; no `code="404"` attribute leak); no phantom 404 leak across requests; clean hydration with zero `HttpStatusCode|HttpStatusProvider|hydrat|mismatch` warnings. One more covers `/broken-page`: a 500 with the error page, a server that goes on, and an error page that goes with the next navigation.

## Production HTTP semantics: ETag, Cache-Control, AbortController

`server/index.ts` adds three production-grade pieces on top of the basic SSR wiring:

- **Strong `ETag`** — sha256 of the final HTML bytes, truncated to 16 base64url chars. Identical inputs yield identical hashes; conditional GET (`If-None-Match`) returns `304 Not Modified` with an empty body. Solid's home is static, so two consecutive GETs to `/` produce the same hash; `/users` and `/` produce distinct hashes (the test verifies content-derivation by route comparison).
- **Per-route `Cache-Control`** — `src/router/cache-policies.ts` maps URL paths to directives: `/` → `public, max-age=300, s-maxage=3600, must-revalidate`, `/users` → `public, max-age=60, must-revalidate`, `/users/:id` → `public, max-age=120, must-revalidate`, `/dashboard` and `/admin` → `private, no-store`, `/slow`/`/boom`/`/async-page`/`/form` → `no-store`. A 500 gets `no-store` whatever its path. (Note: `/legacy-user/:id` has a `public, max-age=86400` policy declared, but Express `response.redirect()` short-circuits before `Cache-Control` is set — the directive is documented in `cache-policies.ts` as a placeholder for future redirect-with-cache scenarios.)
- **The request's `signal`** — `createRequestScope` passes `req.signal`, which aborts when the client goes away, to loaders as `abortSignal` and stops the request router when it aborts; the `slow` loader pulls the signal via `getDep("abortSignal")` and forwards it as `withTimeout(..., { upstreamSignal })`; the composed signal aborts on either the 250 ms deadline or client disconnect, and `fetch(..., { signal })` propagates the abort to the network layer (#598). Without this wiring a 5 s upstream `fetch` would hold the worker even after the client gives up. The e2e suite verifies the server releases the handler within 1 s and asserts via `/__bench/abort-count` that the upstream fetch is cancelled at the network layer.

These are demonstrated end-to-end by 4 dedicated tests in `e2e/ssr.spec.ts` (Cache-Control routing, 304 on identical content, distinct routes → distinct hashes, AbortController fast release).

## E2e

[`e2e/ssr.spec.ts`](e2e/ssr.spec.ts) — Playwright scenarios:

- baseline (per-request isolation, hydration round-trip, loaders, guards, query params, nested loaders, 404, 500, CSR navigation, `<Link>` href in no-JS mode)
- Solid-specific: `_$HY` hydration runtime variable injected via `generateHydrationScript()`; `_hk` keys present in server-rendered HTML (proof that both bundles are compiled for hydration)
- **Loader-driven HTTP**: `/users/9999` → 404 + nested `/users/9999/posts` → 404 (leaf loader re-validates), `/legacy-user/2` → 301 + Location, `/legacy-user/3` follows to a hydrated profile, `/slow` → 504 within 2.5 s budget
- **`<head>` injection**: home title + reactive title for `/users?sort=`
- **CSR navigate spy**: clicking a profile link issues zero document/fetch requests
- **Mixed-guard concurrent**: admin × user × anon × 5 routes in parallel
- **Cache-Control + ETag + AbortController**: per-route Cache-Control directives match `src/router/cache-policies.ts`; `/users` 304 on conditional GET; `/` and `/users` yield distinct content hashes; `/slow` releases the handler in <1 s when the client disconnects (vs the 5 s loader delay)

## See Also

- [`@real-router/solid`](../../../../../packages/solid)
- [`@real-router/ssr-data-plugin`](../../../../../packages/ssr-data-plugin)
- [`examples/web/vue/ssr-examples/ssr`](../../../vue/ssr-examples/ssr) — Vue counterpart with the same e2e contract
- Solid docs: [Rendering and SSR](https://docs.solidjs.com/concepts/rendering-and-ssr), [`renderToStream`](https://docs.solidjs.com/reference/solid-web/rendering-ssr/render-to-stream), [`hydrate`](https://docs.solidjs.com/reference/solid-web/rendering-ssr/hydrate), [`@solidjs/meta`](https://docs.solidjs.com/reference/solid-meta)
