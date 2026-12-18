# SSR Angular Example

Server-side rendering with Real-Router, Angular 22, `@angular/ssr` (`AngularNodeAppEngine`), and Express — the Angular port of the React/Vue/Solid/Svelte `ssr/` examples.

## What This Demonstrates

- **`startServerRouter(context, { baseRouter, plugins, deps })`** in `main.server.ts` — each server render gets its own router, started before Angular creates the application: a clone of `baseRouter` with `deps(request)` and the request's own `signal` as its `abortSignal`, disposed when Angular destroys the render's platform. A guard's refusal or a loader's error rejects the bootstrap function before Angular creates the application, so Angular prints nothing, and `server.ts` answers from the error's `code`.
- **`provideClientRouter({ baseRouter, plugins, deps })`** in `main.ts` — the browser's router: hydrated from the state the server wrote to `TransferState`, or started at the browser's address.
- **Each entry point declares its plugins** — `main.ts` registers `browser-plugin` and `ssr-data-plugin`, `main.server.ts` only `ssrDataPluginFactory(loaders)`; the shared `app.config.ts` provides no router.
- **Per-request DI deps** — `currentUser` derived from `request.headers.get("cookie")` on the server, from `document.cookie` in `main.ts` on the client.
- **`@angular/ssr` modern API** — `AngularNodeAppEngine.handle(req)` returns a Web `Response`. `server.ts` buffers the body via `await response.arrayBuffer()` and writes it to the Node `res` with `res.end(buffer)`. Buffering (rather than `writeResponseToNodeResponse` streaming) is required so the response body can be hashed for the strong `ETag` header. NOT the deprecated `CommonEngine`.
- **`provideZonelessChangeDetection()`** — full zoneless mode; signals + `computed` drive change detection without `zone.js`. E2e (`ssr.spec.ts` "zoneless proof") asserts no `zone.js` artefacts in the SSR HTML.
- **`provideServerRendering(withRoutes(serverRoutes), withAppShell(AppComponent))`** — server-side bootstrap. `withAppShell` registers `AppComponent` as the SSR root; without it `AngularNodeAppEngine` cannot serialize the component tree.
- **`@angular/router` + `NgRouterStub`** — required peer for `@angular/ssr`'s URL matching (`@angular/ssr` rejects bootstraps without `provideRouter(...)`). `NgRouterStub` is a no-op standalone Component routed under `path: "**"` so all routing decisions fall through to Real-Router's `<route-view>`. SSR-pipeline placeholder, never visible. Without this paragraph readers see "two routers in deps" and assume conflict.
- **Server-side data loading** via `@real-router/ssr-data-plugin` — route loaders run during `router.start(url)` and write to `state.context.data`. Components read it via `injectRoute()` signal.
- **Cookie-based auth-gated routes** — `dashboard` and `admin` protected by `canActivate` guards consuming `getDep("currentUser")`.
- **Query params + nested loaders** — `?sort` on `/users`, leaf-route loader for `/users/:id/posts` returns combined parent + child data.
- **Loader error → 500** — a loader that throws rejects `startServerRouter`, and with it the bootstrap function, before Angular creates the application; `server.ts` hands an error without a known `code` to Express, which answers 500 and prints it once.
- **Loader-driven HTTP semantics** — typed loader errors (`LoaderRedirect`, `LoaderNotFound`, `LoaderTimeout` from `@real-router/ssr-data-plugin/errors`, which re-exports them from `@real-router/ssr-utils`) are caught by the express middleware and mapped to `301/302`, `404`, and `504` responses respectively. The plugin stays HTTP-agnostic; the application owns the bridge.
  - `users.profile` throws `LoaderNotFound` for ids that don't exist → server returns 404 (loader-driven path; rendered as `text/plain`).
  - `UNKNOWN_ROUTE` (`/nonexistent`) renders the `NotFoundComponent`, which mounts `<http-status-code [code]="404"/>` from `@real-router/angular/ssr` — the component injects `HTTP_STATUS_SINK` (provided per-request via Angular's `REQUEST_CONTEXT` token, see `app.config.ts`) and writes 404 in `ngOnInit`. `server.ts` reads `httpStatusSink.code` after `AngularNodeAppEngine.handle` resolves and lets it override `response.status`. This is the **render-time HTTP status path** — the status is decided by the rendered component, not by inspecting the request URL or `state.name === UNKNOWN_ROUTE` server-side.
  - `users.profile.posts` does the same — leaf loader re-validates the parent user id, so `/users/9999/posts` also surfaces as 404 (verified by `e2e/ssr.spec.ts`).
  - `legacyUser` (`/legacy-user/:id`) throws `LoaderRedirect("/users/:id", 301)` — demonstrates the canonical-URL pattern (Next.js-style `redirect()` from a loader).
  - `slow` (`/slow`) demonstrates `withTimeout()` (#598) — the loader fetches `/__bench/slow-fetch` (a 5 s endpoint instrumented to count aborted fetches) with the composed `AbortSignal` that `withTimeout` passes in: the loader's deadline (`SLOW_LOADER_TIMEOUT_MS` in `src/router/loaders.ts`) and the request's own `signal`. The deadline elapses well before the fetch can complete; `withTimeout` aborts the signal *before* rejecting with `LoaderTimeout`, so the upstream `fetch` is cancelled at the network layer (server's `req.on("close")` fires) and the SSR worker is freed. Server returns 504 Gateway Timeout. A client that leaves before the deadline aborts the fetch at once. Verified by `withTimeout (#598) network cancellation` and `client disconnect mid-render` e2e.
- **Client-side navigation** — after hydration, `@real-router/browser-plugin` handles SPA navigation through `realLink` directive.
- **Hydration + event replay** — `provideClientHydration(withEventReplay())` in `app.config.ts`, which `app.config.server.ts` merges: a server render writes hydration data only when its own configuration has the provider, and without that data the browser renders the page again. Incremental hydration needs no feature function: it is on by default under `provideClientHydration` since Angular 22. Event replay captures the clicks issued before the page hydrates and replays them once it has.
- **Mixed `RenderMode`** — `app.routes.server.ts` maps `/marketing` to `RenderMode.Client` (CSR shell, identical bytes for every visitor, content materialises after JS bootstrap) and `/live` to `RenderMode.Server` (fresh per-request render with timestamp proof). All other paths default to `RenderMode.Server`. See "Mixed RenderMode" section below for the trade-offs and the unsupported `RenderMode.Prerender` known limitation.
- **SSR boundaries demo** — `<client-only>` + `<server-only>` from `@real-router/angular/ssr` on the Home page (#604). `e2e/ssr-boundaries.spec.ts` verifies server HTML emits the SSR-side branch with JS disabled and the post-hydration DOM swaps both branches without console hydration mismatch warnings.

## Architecture

```
src/
  _auth.ts               Cookie parsing → currentUser DI (works server + client)
  _known-users.ts        KNOWN_USERS table + parseCookieHeader + lookupUserFromCookies
  database.ts            In-memory mock store
  app.config.ts          Shared providers — provideZonelessChangeDetection,
                         provideClientHydration(withEventReplay()),
                         provideRouter([NgRouterStub]) (peer required by @angular/ssr),
                         the HTTP_STATUS_SINK factory; no router
  app.config.server.ts   Server-only — provideServerRendering(withRoutes(serverRoutes),
                         withAppShell(AppComponent))
  app.routes.server.ts   ServerRoute[] — Mixed RenderMode: /marketing → Client,
                         /live → Server, /gone → Server with status:410 + Sunset/
                         Deprecation/Link headers, ** → Server (default)
  app.component.ts       Root standalone component — <route-view> + <ng-template routeMatch>
  main.ts                Client entry — bootstrapApplication + provideClientRouter
                         (browser-plugin, ssr-data-plugin)
  main.server.ts         Server bootstrap — accepts BootstrapContext, awaits
                         startServerRouter (ssr-data-plugin), then bootstrapApplication
  server.ts              Express + AngularNodeAppEngine; maps CANNOT_ACTIVATE → 302,
                         LOADER_REDIRECT → 301/302, LOADER_NOT_FOUND → 404 text/plain,
                         LOADER_TIMEOUT → 504 text/plain; buffers Web Response via
                         arrayBuffer() for sha256 ETag; prints nothing for a request
                         the client closed
  router/
    createBaseRouter.ts  createRouter(routes, options) — base for cloneRouter per render
    routes.ts            Route definitions with auth guards (incl. legacyUser, slow)
    loaders.ts           Per-route data loaders (incl. NotFound + Redirect + withTimeout demos);
                         imports typed errors from @real-router/ssr-data-plugin/errors
    cache-policies.ts    Per-URL Cache-Control mapping
  pages/
    home, users-list, user-profile, user-posts, dashboard, admin,
    not-found, gone, live, marketing (.component.ts)

server-runner.mjs        Node.js wrapper — imports `app` from compiled server.mjs and calls listen.
                         The compiled server.mjs's isMainModule check is fragile across
                         @angular/ssr versions; the wrapper sidesteps that by binding
                         app.handle to req/res directly.
```

## SSR Flow

```
Server (each render, via AngularNodeAppEngine):
  @angular/ssr runs main.server.ts's bootstrap function
    → await startServerRouter(context, { baseRouter, plugins, deps }):
        REQUEST read from context.platformRef.injector
        cloneRouter(baseRouter, deps(request),       # currentUser from cookies
          { dependencyOverrides: { abortSignal: request.signal } })
        platformRef.onDestroy(router.dispose)       # the render's platform owns the router
        usePlugin(ssrDataPluginFactory(loaders))    # NO browser-plugin on server
        await router.start(pathname + search)       # of request.url; loaders run, state.context.data populated
        # A refusal or a failure rejects here, before Angular creates the
        # application; server.ts's .catch maps the error's code.
        # Resolves to provideRealRouter(router) + a TransferState write of
        # serializeRouterState(state), which ends up in <script id="ng-state">.
    → bootstrapApplication(AppComponent, mergeApplicationConfig(serverConfig, …), context)
        # serverConfig merges appConfig, provideClientHydration() included:
        # the render writes the hydration data (ngh, __nghData__).
    → AppComponent renders
        <route-view> reads route.routeState() signal
        Pages read state.context.data via injectRoute()
    → AngularNodeAppEngine.handle(req) resolves to a Web Response
    → server.ts buffers it (ETag) and writes it to Node res
  When the render ends, Angular destroys its platform, and the router with it.

Client (once):
  bootstrapApplication(AppComponent, mergeApplicationConfig(appConfig, { providers: [
    provideClientRouter({ … })] }))     # appConfig holds provideClientHydration()
    → provideClientRouter, at the call:
        cloneRouter(baseRouter, deps)              # currentUser from document.cookie
        usePlugin(browserPluginFactory(), ssrDataPluginFactory(loaders))
    → its app initializer:
        # 1) reads the serialized router state from <script id="ng-state">
        # 2) calls hydrateRouter(router, json) → populates the
        #    scratchpad in @real-router/ssr-utils
        # 3) ssr-data-plugin's start interceptor reuses the
        #    server-resolved state.context.data — loader skipped
        # With no state (a RenderMode.Client page), the router starts at the
        # browser's address. See "Post-hydration loader skip" below.
    → Angular claims server-rendered DOM (no flash, no mismatch)
```

## Post-hydration loader skip via TransferState bridge (#599)

Server-resolved router state survives the bootstrap hand-off without re-running the loader on first paint. Parity with the other 5 adapters that consume `<script>window.__SSR_STATE__</script>` — Angular's idiomatic transport is `TransferState`.

### Flow

1. **Server pass.** `startServerRouter`, on a render that serves a request:
   - `await router.start(path)` resolves with the SSR-rendered state.
   - The configuration it resolves to writes `serializeRouterState(state)` to `TransferState` under the internal key `@real-router/angular:ssrState`. A render without a request (the build's) writes nothing.
   - `provideServerRendering()` embeds `TransferState` contents as `<script id="ng-state" type="application/json">…</script>` in the response body; the client's `TransferState` reads the script when it is created, with or without `provideClientHydration()`.
2. **Client pass.** `provideClientRouter`'s app initializer runs during bootstrap:
   - `transferState.get(ROUTER_STATE_KEY, null)` returns the server-seeded JSON string.
   - Calls `hydrateRouter(router, json)` instead of `router.start()`, and removes the key.
   - `hydrateRouter` deposits the parsed state into `@real-router/ssr-utils`' scratchpad (#596) for the start that commits the server's state.
   - `ssr-data-plugin`'s start interceptor reads the scratchpad and reuses the server-resolved `state.context.data` — **the loader is skipped**.
3. **No server state** (a `RenderMode.Client` page, served from the CSR shell) — `transferState.get(...)` returns null → the router starts at the browser's address.

### Verification

The e2e test `post-hydration loader skip (#599)` in `e2e/ssr.spec.ts` wraps each loader factory with a counter exposed on `window.__LOADER_CALLS__` (browser-only — see `main.ts` `withLoaderCounter`). After deep-link navigation to a route with a loader, the counter must be empty — proving the client did not invoke the loader.

Sister test in `examples/web/angular/ssr-examples/ssr-streaming/e2e/` verifies the same skip works under Angular's streaming SSR (incremental hydration + `@defer`).

## SSR-Only Plugin Contract

The `@real-router/ssr-data-plugin` intercepts `router.start()`, **not** `router.navigate()`. After hydration, subsequent CSR navigations via `realLink` do NOT re-run loaders — `state.context.data` becomes `undefined` for the target route. This matches the Vue/Solid/Svelte/React `ssr/` examples. Use `lifecycle-plugin`'s `onNavigate` if you need data fetching on every navigation, and read "`onNavigate` fires on `start()` too" in [Limitations](../README.md#limitations) before pairing it with the `ssr-data-plugin` loaders.

The e2e suite verifies this contract with two assertions: (1) the DOM ends up showing the "User not found" branch after a CSR click, and (2) Playwright's `page.on("request")` confirms zero new HTML/document/fetch/xhr requests during the click — the data really did NOT come from a server roundtrip.

## Mixed RenderMode

`app.routes.server.ts` declares per-path render strategies. Angular matches a path to the most specific of them — a literal segment before a parameter, a parameter before `**` — so the catch-all takes only the paths no other entry matches (`/gone`, the file's third entry, is under Strategy A below):

```ts
export const serverRoutes: ServerRoute[] = [
  { path: "marketing", renderMode: RenderMode.Client },
  { path: "live",      renderMode: RenderMode.Server },
  { path: "**",        renderMode: RenderMode.Server },
];
```

| Mode | What ships from server | Per-request work | Use case |
|------|------------------------|------------------|----------|
| `RenderMode.Server` (default) | Fresh HTML per request, REQUEST DI honored, loaders run | Yes — full bootstrap | Auth-aware pages, cookie-driven content, dynamic data |
| `RenderMode.Client` | The same prebuilt CSR shell (`index.csr.html`) for every Client-mode path | No — static bytes only | Highly interactive pages where SSR adds latency without SEO value (admin, signed-in dashboards) |

Behavior verified by e2e:
- `/live` (Server) — two consecutive `request.get('/live')` produce different `datetime="..."` timestamps. Proves fresh per-request bootstrap.
- `/marketing` (Client) — two consecutive `request.get('/marketing')` produce **bytewise identical** responses, neither contains `data-testid="marketing-page"`. The marketing content materializes only after `page.goto()` lets the JS bundle bootstrap and the browser's router starts at `/marketing` client-side.

### `RenderMode.Prerender` is **not** supported here

Angular renders a `RenderMode.Prerender` page without the `REQUEST` token, and `startServerRouter` starts a render without a request at `"/"` — every prerendered URL would resolve to the home route. Build-time pre-rendering for Real-Router-driven apps goes through the in-process SSR pipeline shown in the `ssg/` example (boot `server.mjs` on a private port, `fetch` each URL through the live `AngularNodeAppEngine`, persist the HTML) or through `renderApplication` ([`../README.md` "Empirical findings"](../README.md#empirical-findings) 4), not `RenderMode.Prerender`.

## Mapping Loader Errors to HTTP

There are three complementary HTTP-status strategies in this example. Pick based on whether the status depends on the URL alone, on resolved data, or on what the page renders.

### Strategy A — declarative `ServerRoute` config (URL-based status)

`app.routes.server.ts` lets you pin a status code (and headers) to a path pattern:

```ts
{
  path: "gone",
  renderMode: RenderMode.Server,
  status: 410,
  headers: {
    "Sunset": "Wed, 01 Jan 2025 00:00:00 GMT",
    "Deprecation": "true",
    "Link": '</marketing>; rel="successor-version"',
  },
}
```

The SSR renderer still runs (so the body explains the deprecation in human-readable HTML), but the wire-level status and headers are pinned. **Use when the status is a property of the URL itself** — sunset endpoints, intentionally-410 placeholders, retired API redirect pages.

### Strategy B — typed loader errors mapped in middleware (data-based status)

`server.ts` middleware inspects the `code` field of the error `AngularNodeAppEngine.handle()` rejects with — the rejection of `startServerRouter`, which a guard's refusal or a loader's error causes before Angular creates the application:

| Error `code`       | HTTP response                                |
| ------------------ | -------------------------------------------- |
| `CANNOT_ACTIVATE`  | `302 Location: /` (auth guard rejected)      |
| `LOADER_REDIRECT`  | `301/302 Location: error.target`             |
| `LOADER_NOT_FOUND` | `404 Not Found` (text/plain)                 |
| `LOADER_TIMEOUT`   | `504 Gateway Timeout` (text/plain)           |
| anything else      | propagates to express default → `500`        |

A request the client closed gets no response and prints nothing, whatever the error: the `.catch` returns on `request.signal.aborted` first.

**Use when the status depends on resolved data** — `users.profile` loader looks the user up, throws `LoaderNotFound` if missing → 404; legacy URL loader throws `LoaderRedirect("/canonical/...")` → 301 with the canonical Location.

### Side-by-side comparison

The e2e suite verifies both strategies in one test (`serverRoutes status override vs loader-thrown error` in `e2e/ssr.spec.ts`): `/gone` returns `text/html` 410 with sunset headers + a real SSR body, while `/users/9999` returns `text/plain` 404 with a minimal body. Trade-off:

- **Strategy A** ships a richer body (full SSR render through Angular) and integrates with build-time prerendering / CDN cache headers. Limited to status overrides knowable at routing time.
- **Strategy B** carries any data-derived status, but the body in this example is `text/plain "Not Found"` for simplicity. Rendering a rich 404 from middleware would require a second `angularApp.handle()` pass against a `/__not-found` URL with `res.status(404)`.

`withTimeout()` cancellation is cooperative (#598): the loader receives `{ signal }` that aborts *before* the race rejects with `LoaderTimeout`, so loader I/O honoring the signal (`fetch(url, { signal })`, DB drivers, etc.) actually cancels the underlying work. Loaders that don't propagate the signal still run to completion in the background. The `slow` loader composes the deadline with `options.upstreamSignal` — the router's `abortSignal` dependency, which `startServerRouter` sets to the request's own `signal` — and the composed signal aborts on whichever fires first: the deadline, or the client going away.

### Strategy C — render-time `<http-status-code [code]>` component (component-based status)

Third HTTP-status path for status decisions made by the rendered Component itself, not by routing config (Strategy A) or by a loader exception (Strategy B). `src/pages/not-found.component.ts` mounts `<http-status-code [code]="404"/>` from `@real-router/angular/ssr`; the component's `ngOnInit` injects the optional `HTTP_STATUS_SINK` token and writes `code` to it.

Closes a previous Angular known-limitation: `Real-Router`'s `allowNotFound: true` resolves `UNKNOWN_ROUTE` without throwing, so Angular renders NotFound and the route would emit 200 by default. The render-time component now lets the NotFound page declare its own 404 — `server.ts` reads `httpStatusSink.code` after `AngularNodeAppEngine.handle` resolves and overrides `response.status` accordingly.

**Per-request wiring (Angular-specific):** the sink must be passed via the second arg of `handle(req, requestContext)` — Angular surfaces it through the `REQUEST_CONTEXT` token. Attaching to `req` directly does NOT work: `AngularNodeAppEngine.handle` constructs a fresh Web `Request` from the Express `IncomingMessage` and discards every custom property (verified via `node -e` against `@angular/ssr`'s `createWebRequestFromNodeRequest`). Wiring:

- `server.ts`: `const httpStatusSink = createHttpStatusSink(); angularApp.handle(req, { httpStatusSink });` — then `res.statusCode = httpStatusSink.code ?? response.status;`
- `app.config.ts`: factory `{ provide: HTTP_STATUS_SINK, useFactory: () => { const ctx = inject(REQUEST_CONTEXT, { optional: true }); return (ctx as { httpStatusSink? } | null)?.httpStatusSink ?? createHttpStatusSink(); } }`

**JIT/AOT note:** the component's `code` input is declared as `input<number>()` (not `input.required<number>()`) because `input.required` trips `NG0950` in JIT/TestBed even after `componentRef.setInput`. `ngOnInit` skips the write when `code()` is `undefined`. AOT (production build, including this example) binds the value normally and the skip never fires.

3 dedicated e2e tests verify the dogfood: render-time path on JS-disabled fetch (`/nonexistent` → 404 + NotFound HTML; verifies the empty `<http-status-code>` host element is present but no `code="404"` attribute leaks); no phantom 404 leak across requests (per-request DI scope structurally prevents shared mutable sink state); clean hydration with zero `HttpStatusCode|HttpStatusProvider|hydrat|mismatch` warnings. The previous `unknown route renders NotFound page` test (which expected 200) was updated to expect 404 — the dogfood closed that specific Angular known-limitation.

## Production HTTP semantics: ETag, Cache-Control, AbortController

`server.ts` adds two production-grade pieces on top of the AngularNodeAppEngine pipeline, and the router carries a third:

- **Strong `ETag`** — the Web Response from `angularApp.handle(req)` is buffered (`response.arrayBuffer()`), hashed (sha256 → 16 base64url chars), and the hash is set as the `ETag` header. Conditional GET (`If-None-Match`) returns `304 Not Modified` with an empty body. Distinct routes yield distinct ETags; identical routes with deterministic loaders yield the same ETag across requests.
- **Per-route `Cache-Control`** — `src/router/cache-policies.ts` maps URL paths to directives: `/` → `public, max-age=300, s-maxage=3600, must-revalidate`, `/users` → `public, max-age=60, must-revalidate`, `/users/:id` → `public, max-age=120, must-revalidate`, `/dashboard` and `/admin` → `private, no-store`, `/legacy-user/:id` → 1-day cache for the redirect itself, `/slow`/`/boom` → `no-store`.
- **The request's `signal`** — `startServerRouter` gives each render's router the request's own `signal`, which aborts when the client goes away, as its `abortSignal` dependency; `main.server.ts` returns none from `deps`. The `slow` loader passes it to `withTimeout(..., { upstreamSignal })`, so its upstream `fetch` aborts on the loader's deadline or on the client's leave, whichever comes first, and `fetch(..., { signal })` carries the abort to the network layer (#598), which the e2e suite asserts via `/__bench/abort-count`.

Three dedicated tests in `e2e/ssr.spec.ts` demonstrate the first two end-to-end (Cache-Control routing, 304 on identical content, distinct routes → distinct hashes); a fourth has a client leave `/slow` while the loader's fetch is in flight, and checks through `/__bench/abort-count` that the fetch aborts as the client leaves, well before the loader's deadline.

## Why `startServerRouter`

`provideRealRouter(router)` creates a single `useValue` provider — fine for a SPA. But `AngularNodeAppEngine` renders every request with a fresh platform and application, and a single router instance shared across requests would leak state between concurrent users. And a router started inside Angular's bootstrap would hand a guard's refusal to Angular, which prints it as a bootstrap failure before the server can turn it into a redirect.

`startServerRouter(context, { baseRouter, plugins, deps })` runs in the bootstrap function of `main.server.ts`, before `bootstrapApplication`:
- Reads `REQUEST` from `context.platformRef.injector`; a request already closed rejects with `CANCELLED` before anything is built
- Calls `cloneRouter(baseRouter, deps?.(request), { dependencyOverrides: { abortSignal: request.signal } })` — a render-scoped clone that carries the request's `signal`
- Registers `router.dispose()` on the platform's `onDestroy`, then applies the server's plugins
- Starts the router at the request's path: a refusal or a failure rejects the bootstrap function before Angular creates the application, so no `ErrorHandler` of Angular's prints it, and `server.ts` maps its `code` to the response
- Resolves to the configuration that provides the started router and writes its state to `TransferState`; `mergeApplicationConfig` adds it to `serverConfig`

The browser's router comes from `provideClientRouter` in `main.ts`, with the browser's plugins.

See [`packages/angular/CLAUDE.md` → SSR Support](../../../../../packages/angular/CLAUDE.md#ssr-support) for the full design rationale.

## Running

```bash
pnpm dev          # ng serve — Angular dev server with HMR (no SSR)
pnpm build:app    # ng build — outputs dist/ssr-angular-example/{browser,server}/
pnpm preview      # node server-runner.mjs — runs Express + AngularNodeAppEngine on :4173
pnpm test:e2e     # Playwright tests
```

## Why `server-runner.mjs`?

`outputMode: "server"` produces a `server.mjs` whose `isMainModule(import.meta.url)` check SHOULD start a listener when invoked via `node server.mjs`. That path has been historically fragile across @angular/ssr versions (see plan §6.5.1 finding 3 — the original Angular implementation attempt couldn't get the standalone listener to fire). `server-runner.mjs` is a stable wrapper that explicitly imports `app` from the compiled server bundle and calls `listen()`.

## Required: `security.allowedHosts: ["localhost"]`

`angular.json` pins `security.allowedHosts: ["localhost"]` for the application builder. Angular SSR rejects unrecognized hosts by default (SSRF prevention) — without this allow-list, the server answers 400 (Bad Request, plain text) to every request Angular renders on `localhost` (`pnpm preview` on :4173, the e2e suite on :4211), so the e2e suite cannot run. Production deployments must extend this list to the actual hostnames they serve (e.g. `["my-app.example.com"]`).

## Key Packages

- `@real-router/core` — router + `cloneRouter()`
- `@real-router/angular` — `injectRoute`, `<route-view>`, `<a realLink>`; from `/ssr`: `startServerRouter`, `provideClientRouter`, `<http-status-code>`
- `@real-router/ssr-data-plugin` — per-route data loading via interceptor
- `@real-router/browser-plugin` — client-side URL sync (only on client, not server)
- `@angular/ssr` — `AngularNodeAppEngine`, `provideServerRendering`, `withRoutes`

## See Also

- [`examples/web/vue/ssr-examples/ssr/`](../../../vue/ssr-examples/ssr) — Vue 3 counterpart with the same e2e contract
- [`examples/web/solid/ssr-examples/ssr/`](../../../solid/ssr-examples/ssr) — Solid counterpart
- [`examples/web/svelte/ssr-examples/ssr/`](../../../svelte/ssr-examples/ssr) — Svelte counterpart
- [Angular Integration wiki](https://github.com/greydragon888/real-router/wiki/Angular-Integration#server-side-rendering)
