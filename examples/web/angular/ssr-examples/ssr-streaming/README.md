# SSR Streaming Angular Example

Real-Router with Angular 22 SSR + `@defer` + incremental hydration — and **zero router-specific streaming API**.

> **Terminology disclaimer.** "Streaming" in this example means **client-side incremental hydration**, not HTTP progressive flush. Angular's `AngularNodeAppEngine` does send the response with `Transfer-Encoding: chunked` (HTTP/1.1 default when the server doesn't know `Content-Length` upfront), but the body is rendered fully before any byte goes out: empirically (Angular 22.3.3) the entire HTML lands in **one TCP frame, ~0 ms span** — there is no progressive flush, no `<!--$?-->`-style suspense markers, no out-of-order shell. The actual streaming win is that each `@defer` block ships as its own JS chunk, which the browser downloads only when the block's trigger fires: then a server-rendered block hydrates, and a placeholder gives way to its block. This is structurally different from React 19 / Solid streaming SSR (where the server progressively flushes HTML chunks as async data resolves). See "How This Differs From React / Vue / Svelte Streaming" below for the full comparison; reproduce the wire-format behavior with the Node `http.request` snippet at the bottom of this file.

## What This Demonstrates

- **`startServerRouter(context, { baseRouter, plugins })`** in `main.server.ts` and **`provideClientRouter`** in `main.ts` — the same pair as `ssr/`: each request's router starts at the request's path, read from Angular's `REQUEST`, before Angular creates the application. `server.ts`'s `.catch` prints nothing for a request the client closed.
- **`@real-router/ssr-data-plugin` for critical data** — `state.context.data.product` resolves before the shell renders, mirrors React/Vue/Solid streaming examples.
- **Why no `defer()` from `@real-router/ssr-data-plugin` here?** Angular's native `@defer` blocks + incremental hydration already cover chunk-level lazy loading and hydration with first-class interaction / hover / idle / immediate / timer / predicate triggers (demonstrated below). The cross-adapter `defer()` API is exposed via `@real-router/angular/ssr` (`injectDeferred()` returning `Signal<T | undefined>` — Angular asymmetric: no `<Await>` / `<Streamed>`), but **this example uses Angular-native `@defer`** for chunk-loading + hydration triggers + the routing layer for critical data. See `packages/ssr-data-plugin/CLAUDE.md` ("Adapters that intentionally don't dogfood `defer()`") for the full rationale
- **`@defer (on viewport; hydrate on interaction)` for Reviews** — the server renders the reviews; the block hydrates on the first click or keydown inside it, and event replay hands that event to the component once its chunk has loaded. A chunk that fails to load puts `@error` in place of the server-rendered section. Not `hydrate on viewport`: a click that lands while a viewport-triggered hydration loads the chunk is not replayed (measured on Angular 22.3.3).
- **`@defer (on hover; hydrate on hover)` for RelatedItems** — the server renders the items; the block hydrates when the pointer moves over it.
- **`@defer (on idle; prefetch on viewport; hydrate on idle)` for SpecSheet** — the server renders the sheet; it hydrates when the browser is idle. On a client render the triggers are *decoupled*: the chunk prefetches as soon as the placeholder enters the viewport, and the block renders only on idle.
- **`@defer (on interaction)` for Q&A** — no hydrate trigger, so the server sends the placeholder button; the chunk loads and the section renders only after the user clicks it or presses a key on it, with `@loading` in between. Cheaper than `(on hover)` for content the user is unlikely to read on every visit.
- **`@defer (when signal())` for Tech details** — predicate-based trigger with no hydrate trigger, so the server sends the placeholder. Unique to Angular: the chunk loads and the component renders when the bound signal flips truthy. **One-shot** — once activated, the component stays mounted even if the predicate flips back to false (use a regular `@if` for reactive show/hide).
- **`@defer (on timer(1500ms))` for News banner** — pure-time-based trigger with no hydrate trigger, so the server sends the placeholder; the banner renders about 1.5 s after the page loads, no user interaction needed.
- **`@defer (on immediate; hydrate on immediate)` for Analytics pixel** — the server renders the pixel, and its chunk loads and it hydrates as soon as the app bootstraps. The chunk boundary keeps the main bundle small (useful for cache-bustable third-party SDKs).
- **`provideClientHydration(withEventReplay())` in `app.config.ts`** — the configuration `main.ts` and `main.server.ts` share, so the server writes the hydration data (the `ngh` annotations, `__nghData__` in the `ng-state` script, the event dispatch contract), and the browser hydrates the server-rendered DOM instead of rendering the page again. Incremental hydration is on by default under `provideClientHydration` since Angular 22: a `@defer` block with a hydrate trigger is rendered on the server and hydrates on that trigger. Verified by an e2e test that clicks "Mark all read" before the Reviews chunk has been delivered — the chunk is slowed by 1.2 s — and `data-marked` flips to `"true"` once the block has hydrated.
- **`provideZonelessChangeDetection()`** — full zoneless mode; signals + `computed` drive change detection without `zone.js`. Compatible with incremental hydration + `ssr-data-plugin` end-to-end: the e2e suite fires the hydrate triggers with no console error.
- **`provideServerRendering(withRoutes(serverRoutes), withAppShell(AppComponent))`** — server-side bootstrap. `withAppShell` registers `AppComponent` as the root for the SSR pipeline; without it `AngularNodeAppEngine` cannot serialize the component tree. `withRoutes` wires `RenderMode.Server` to all paths so every URL goes through per-request `cloneRouter()`.
- **`@angular/router` + `NgRouterStub`** — required peer for `@angular/ssr`'s URL matching pipeline (`@angular/ssr` rejects bootstraps without `provideRouter(...)`). `NgRouterStub` is a no-op standalone Component routed under `path: "**"` so all routing decisions fall through to Real-Router's `<route-view>`. Pure SSR-pipeline placeholder, never visible.
- **`AngularNodeAppEngine` Web `Response`** — `Response.body` is a `ReadableStream` (Web Streams API) and `writeResponseToNodeResponse` pipes it to the Node `res` with `Transfer-Encoding: chunked` framing. **Don't confuse this with React 19 / Solid progressive streaming**: Angular fully renders the HTML before flushing the first byte (empirically: 1 TCP frame, ~0 ms span — the disclaimer above explains how to reproduce). Chunked transfer here is just HTTP/1.1 default framing for an unknown-length body, not out-of-order streaming.

The router does **nothing streaming-specific**. All streaming behavior comes from Angular's native `@defer` blocks + incremental hydration + `AngularNodeAppEngine`. Real-Router's role is identical to non-streaming SSR: per-request `cloneRouter()`, `start(url)`, plugin-driven critical data via `state.context.data`.

## How This Differs From React / Vue / Svelte Streaming

Angular streaming SSR is **structurally different** from React 19's `renderToReadableStream`, Vue 3's `<Suspense>`, and Svelte 5's `{#await}`:

|  | React 19 | Vue 3 | Svelte 5 | **Angular 22** |
| --- | --- | --- | --- | --- |
| Streaming primitive | `renderToReadableStream` + `<Suspense>` | `renderToWebStream` + `<Suspense>` | `await render()` + `{#await}` | `AngularNodeAppEngine.handle()` returning a Web `Response` |
| Out-of-order placeholders in shell | Yes — `<!--$?-->` markers + chunks | No — sequential, top-down | No — pending snippet only | No — one document, rendered in full: a `@defer` block with a hydrate trigger renders its content, any other block its `@placeholder` |
| Selective hydration | Yes — hydrates resolved islands | No — atomic `app.mount()` | No — atomic `mount` / `hydrate` | **Yes — incremental hydration, per `@defer` block on its trigger** |
| Server resolves async | progressive | blocking | pending only | blocking: the critical loader, then a full render; each `@defer` block's code loads in the browser on its trigger |
| HTTP wire format | `Transfer-Encoding: chunked` + progressive flush (multiple frames over time) | chunked + progressive flush | single payload | **chunked framing, single TCP frame** (no progressive flush — body rendered in full before flush; measured on 22.3.3) |
| Network model | true HTTP streaming | true HTTP streaming | deferred-data SSR (no chunked HTTP) | **lazy hydration only** (HTTP body arrives at once) |

What this example actually demonstrates for Angular:

- **Critical content shipped immediately** — product name, price, description rendered server-side via the ssr-data-plugin loader
- **Server-rendered `@defer` blocks** — Reviews, the spec sheet, the analytics pixel and RelatedItems come with the server's HTML; Q&A, the tech details and the news banner ship their `@placeholder`
- **Per-`@defer` incremental hydration** — Reviews hydrates on interaction, RelatedItems on hover, the spec sheet on idle, the analytics pixel at once; each downloads its own JS chunk when its trigger fires
- **Per-request router isolation** under concurrent load — same guarantee as the React/Vue examples

## Architecture

```
src/
  database.ts                     In-memory product store
  app.config.ts                   Shared providers — provideClientHydration(withEventReplay()),
                                  provideRouter stub; no router
  app.config.server.ts            Server-only — provideServerRendering(withRoutes(...) + withAppShell(AppComponent))
  app.routes.server.ts            ServerRoute[] with RenderMode.Server (per-request SSR)
  app.component.ts                Root standalone — <route-view> with home/products/notfound
  main.ts                         Client entry — bootstrapApplication + provideClientRouter
                                  (browser-plugin, ssr-data-plugin)
  main.server.ts                  Server bootstrap — accepts BootstrapContext, awaits
                                  startServerRouter (ssr-data-plugin), then bootstrapApplication
  server.ts                       Express + AngularNodeAppEngine + writeResponseToNodeResponse;
                                  prints nothing for a request the client closed
  router/
    createBaseRouter.ts           createRouter(routes, options)
    routes.ts                     home + products.{list,detail}
    loaders.ts                    products.list + products.detail loaders
  pages/
    home, not-found (.component.ts)
  components/
    products-list.component.ts    Critical loader data renders server-side
    product-detail.component.ts   Critical product info + 7 @defer blocks (one per trigger)
    reviews.component.ts          Server-rendered; hydrates via @defer (hydrate on interaction)
    related-items.component.ts    Server-rendered; hydrates via @defer (hydrate on hover)
    spec-sheet.component.ts       Server-rendered; hydrates via @defer (hydrate on idle)
    qa.component.ts               Loaded via @defer (on interaction)
    tech-details.component.ts     Loaded via @defer (when signal()) — predicate-driven, one-shot
    news-banner.component.ts      Loaded via @defer (on timer(1500ms))
    analytics-pixel.component.ts  Server-rendered; hydrates via @defer (hydrate on immediate) —
                                  code-split chunk boundary

server-runner.mjs                 Node.js wrapper. The compiled server.mjs's isMainModule check
                                  is fragile across @angular/ssr versions; the wrapper imports
                                  `app.handle` and binds it to Node's request/response stream.
                                  See ssr/server-runner.mjs for the full rationale.
```

## Streaming Pattern

```html
<!-- product-detail.component.ts template -->
@if (data()?.product; as p) {
  <article data-testid="product-detail" [attr.data-product-id]="p.id">
    <!-- Critical content: shipped immediately, server-rendered -->
    <h1 data-testid="product-name">{{ p.name }}</h1>
    <p data-testid="product-price">${{ p.price }}</p>

    <!--
      Reviews: server-rendered; the block hydrates on the first click or
      keydown inside it, and event replay hands that event to the
      component once the chunk has loaded. @error takes the place of the
      server-rendered section when the chunk fails to load (e2e scenario
      14 aborts it). The placeholder and the viewport trigger serve a
      client render.
    -->
    @defer (on viewport; hydrate on interaction) {
      <reviews-section [productId]="p.id" />
    } @placeholder {
      <p data-testid="reviews-fallback">Loading reviews…</p>
    } @error {
      <p data-testid="reviews-error">Reviews unavailable</p>
    }

    <!--
      SpecSheet: server-rendered; hydrates when the browser is idle. On a
      client render the chunk prefetches as soon as the placeholder
      enters the viewport, and the block renders only on idle.
    -->
    @defer (on idle; prefetch on viewport; hydrate on idle) {
      <spec-sheet [productId]="p.id" />
    } @placeholder {
      <p data-testid="spec-fallback">Loading specs…</p>
    }

    <!--
      Q&A: no hydrate trigger, so the server sends the placeholder; the
      chunk loads only after the user clicks the button, with @loading in
      between (e2e scenario 15 slows the chunk to show it).
    -->
    @defer (on interaction) {
      <qa-section [productId]="p.id" />
    } @placeholder {
      <button type="button" data-testid="qa-trigger">Show customer Q&A</button>
    } @loading {
      <p data-testid="qa-loading">Loading Q&A…</p>
    }

    <!--
      Tech details: predicate-based @defer with no hydrate trigger. The
      chunk loads and the component renders when showTech() flips truthy.
      One-shot — once activated, stays mounted. (Use a regular @if for
      reactive show/hide.)
    -->
    <button type="button" data-testid="tech-toggle" (click)="toggleTech()">
      {{ showTech() ? "Hide" : "Show" }} technical details
    </button>
    @defer (when showTech()) {
      <tech-details [productId]="p.id" />
    } @placeholder {
      <p data-testid="tech-fallback">Click "Show" to load the spec table.</p>
    }

    <!-- News banner: no hydrate trigger; renders 1500 ms after the placeholder enters the DOM -->
    @defer (on timer(1500ms)) {
      <news-banner />
    } @placeholder {
      <p data-testid="news-fallback">Banner loading…</p>
    }

    <!-- Analytics pixel: server-rendered, own chunk for cache busting, hydrates immediately -->
    @defer (on immediate; hydrate on immediate) {
      <analytics-pixel [productId]="p.id" />
    }

    <!-- RelatedItems: server-rendered, hydrates on hover -->
    @defer (on hover; hydrate on hover) {
      <related-items [productId]="p.id" />
    } @placeholder {
      <p data-testid="related-fallback">Loading related items…</p>
    }
  </article>
}
```

Key constraints:

- **`hydrate on <trigger>`** is required (Angular's syntax) for incremental hydration to take ownership of the `@defer` block during hydration, not just lazy-load. A block without one is sent as its `@placeholder` and renders in the browser on its regular trigger — same pattern as Vue's `<Suspense fallback>` and Svelte's pending snippet.
- **A hydrate trigger applies to the first load only.** A later client render of the block shows its `@placeholder` and runs its regular trigger. In this example product data arrives only with the server's response — `ssr-data-plugin` runs its loader in `start()`, not in `navigate()` — so an in-app navigation to a product renders "Product not found", and the placeholders of Reviews, the spec sheet and RelatedItems never show.
- **`@loading` shows only on a client render.** While a block hydrates, its server-rendered content stays in place until the chunk has loaded; the Q&A block shows `@loading`.
- **`hydrate on interaction`, not `hydrate on viewport`, for Reviews** — Angular replays the click or keydown that starts a block's hydration, but not one that lands while a viewport-triggered hydration is loading the chunk (measured on 22.3.3).

## Run

```bash
pnpm dev          # ng serve — Angular dev server with HMR (no SSR)
pnpm build:app    # ng build — outputs dist/ssr-streaming-angular-example/{browser,server}/
pnpm preview      # node server-runner.mjs — runs Express + AngularNodeAppEngine on :4173
pnpm test:e2e     # Playwright acceptance scenarios
```

## E2e Scenarios

[`e2e/ssr-streaming.spec.ts`](e2e/ssr-streaming.spec.ts) — Playwright scenarios mirroring the Vue baseline where the runtime allows, plus Angular-specific scenarios:

1. **Critical content visible immediately on commit** — wall-clock < 1500 ms
2. **The server renders the blocks that have a hydrate trigger, and the placeholders of the rest** — raw HTTP response check via `request.get()`: the content of Reviews, the spec sheet, the analytics pixel and RelatedItems; the placeholders of Q&A, the tech details and the news banner
3. **`hydrate on interaction` for Reviews** — the Reviews chunk loads on the first click inside the server-rendered section, and not before
4. **`hydrate on hover` for RelatedItems** — the RelatedItems chunk loads when the pointer moves over the server-rendered section, and not before
5. **Hydration and the hydrate triggers log no errors** — no console error and no page error through a click on Reviews and a hover over RelatedItems
6. **Every page is server-rendered (full-reload navigation)** — typed URL / refresh / deep-link
7. **Critical loader data lands in the SSR HTML response** — round-trip via `state.context.data`
8. **Per-request isolation** under 9 concurrent loads — `cloneRouter()` integrity
9. **Unknown route renders NotFound page** — `allowNotFound: true` returns 200 by default. (The classical `ssr/` example dogfoods `<http-status-code [code]="404"/>` from `@real-router/angular/ssr` to override this to 404; the streaming example intentionally keeps the default 200 — the streaming pipeline + `<http-status-code>` REQUEST_CONTEXT wiring would compose, but they're orthogonal concerns and would muddy the streaming demo.)
10. **Home → products navigation works after hydration** — CSR via realLink + browser-plugin
11. **The response carries the hydration data** — `ngh` and `ngb` attributes, `__nghData__` in the `ng-state` script, the event dispatch contract
12. **Response headers** — `text/html; charset=utf-8`, no `x-powered-by` leak, status 200. **Note:** the suite intentionally does **not** assert `Transfer-Encoding: chunked` (see test comment in `e2e/ssr-streaming.spec.ts`) — chunked framing is observed empirically via the Node `http.request` snippet at the bottom of this file, not via Playwright. Different Node HTTP runtimes / proxy chains can switch between chunked and `Content-Length` for the same body, so asserting on it would make the suite environment-dependent.
13. **Hydration keeps the server-rendered DOM** — the product heading the parser built is the node on the page after bootstrap; a client that renders the page again replaces it.
14. **`@error` during hydration** — Playwright route-fetches each `/chunk-*.js` and aborts only the one whose body contains `reviews-section`; the other chunks pass through, so the page hydrates normally, and the click that hydrates Reviews meets the failure: the `@error` template takes the place of the server-rendered section.
15. **`@loading` on the Q&A block** — same chunk-content matcher as scenario 14, but delays the Q&A chunk by 600 ms; the transient `qa-loading` template shows between the click and the section. A block that hydrates shows no `@loading`: its server-rendered content stays while the chunk loads.
16. **`hydrate on idle` for SpecSheet** — the spec-sheet chunk loads with no user input, and the server-rendered sheet carries the per-product data.
17. **Event replay** — slow the Reviews chunk by 1.2 s and click the server-rendered "Mark all read" before the chunk has been delivered. Once the block has hydrated, the button's `data-marked` attribute equals `"true"`: the click that started the hydration was replayed.
18. **`@defer (on interaction)`** — the server sends the Q&A placeholder, a button; the chunk loads and the section renders only after the click. Network spy confirms zero `qa-section`-bearing chunks before the click, ≥1 after.
19. **`@defer (when signal())`** — `tech-details` chunk does not load until the toggle button flips the signal. Verified end-to-end: placeholder visible, toggle, component visible, toggle back → component **stays** (one-shot semantics, documented).
20. **`@defer (on timer(1500ms))`** — banner absent at 800 ms after page load, present by 3 s. Pure time-based trigger, no user input needed.
21. **`hydrate on immediate` for the analytics pixel** — the server-rendered pixel carries `data-product="1"`, and its chunk loads right after bootstrap with no user input.
22. **Post-hydration loader skip (#599)** — the client calls no loader on first paint: it takes the server's state from `TransferState`.
23. **A closed request prints nothing** — the built server runs in a child process behind a test layer; requests the client closed before Angular took them, and right after sending them, leave the server's output empty, and the server answers the next request.
24. **Hydration leaves the markup the parser built** — the home page's markup after bootstrap equals the markup the parser built, less the attributes hydration removes (`ngh`, `jsaction`). A production build checks no node while it hydrates, so a browser render that differs from the server's shows only here.

Note: there is no Angular equivalent of React's `<!--$?-->` Suspense placeholder marker test — Angular `@defer` uses a different boundary mechanism (component lazy chunks). Scenarios 2 and 11 are the Angular-specific surrogates. The "streaming" claim is on the **client** — Angular's incremental hydration loads each `@defer` chunk on demand. The HTTP body itself is delivered with `Transfer-Encoding: chunked` framing but in a single TCP frame after the server fully renders (no progressive flush); see scenarios 3, 4, 16 and 21 for the chunk each hydrate trigger loads, and the snippet below to reproduce the wire-format behavior.

### Reproduce the wire-format behavior

```bash
# Headers of a GET — note Transfer-Encoding: chunked, no Content-Length
# (a HEAD request, curl -I, carries neither)
curl -s -D - -o /dev/null http://localhost:4173/products/1

# Single-frame delivery — outputs `chunks: 1` and a 0 ms span
node --input-type=module -e '
import { request } from "node:http";
const t0 = Date.now();
const chunks = [];
await new Promise((resolve, reject) => {
  const req = request("http://localhost:4173/products/1", (res) => {
    res.on("data", (buf) => chunks.push({ ts: Date.now() - t0, size: buf.length }));
    res.on("end", () => resolve());
    res.on("error", reject);
  });
  req.on("error", reject); req.end();
});
console.log("chunks:", chunks.length, "span(ms):", (chunks.at(-1)?.ts ?? 0) - (chunks[0]?.ts ?? 0));
console.log(chunks);
'
```

## `@defer` Trigger Taxonomy

Seven of Angular's `@defer` triggers are demonstrated in this example, each on a separate component so chunk-content fingerprinting cleanly distinguishes them in the e2e suite:

| Trigger                                        | Component       | Use case                                                                 |
| ---------------------------------------------- | --------------- | ------------------------------------------------------------------------ |
| `(on viewport; hydrate on interaction)`        | `reviews`       | Server-rendered content the user acts on: the click that hydrates the block is replayed. |
| `(on idle; prefetch on viewport; hydrate on idle)` | `spec-sheet` | Low-priority content. On a client render, decoupled triggers: prefetch eagerly, render lazily. |
| `(on interaction)`                             | `qa`            | Content the user is unlikely to read on every visit.                     |
| `(when signal())`                              | `tech-details`  | Predicate-driven rendering (toggle, feature flag). **One-shot** — once activated, stays mounted. |
| `(on timer(1500ms))`                           | `news-banner`   | Time-delayed content that should appear after the page settles.          |
| `(on immediate; hydrate on immediate)`         | `analytics-pixel` | Code-split chunk for a chunk boundary, no lazy trigger.                |
| `(on hover; hydrate on hover)`                 | `related-items` | Content the user might browse but doesn't always need.                   |

A hydrate trigger applies to the first load, which the server renders; the regular trigger and the `@placeholder` apply to a client render of the block.

Notably **absent**: `(on never)` is not a trigger — the compiler rejects it (`NG5002: Unrecognized trigger type "never"`; checked on 22.3.3). "Render on the server, never hydrate" is `hydrate never`, part of incremental hydration, which this example does not demonstrate.

## Why No `<Suspense>` / `defer()` Wrapper API?

Real-Router intentionally does **not** ship a `<Suspense>` component or `defer()` helper. Angular's `@defer` blocks already provide the same ergonomics with native compiler support. The router supplies the data; the framework handles the rendering pipeline.

## Library Philosophy

This example demonstrates Real-Router's library-first stance: **delegate to Angular's native primitives instead of inventing router-specific streaming APIs**. `@defer` with its hydrate triggers, incremental hydration, and `AngularNodeAppEngine` form the complete streaming SSR contract that Angular ships — the router just provides per-request isolation and per-route critical data.

## Post-hydration loader skip via TransferState bridge (#599)

Same flow as the runtime SSR sibling: `startServerRouter` writes the SSR-resolved router state to Angular's `TransferState` after `await router.start(path)` resolves on the server, and `provideClientRouter`'s app initializer reads the seed and calls `hydrateRouter(router, json)` instead of `router.start()` — `ssr-data-plugin`'s start interceptor reuses the server-resolved `state.context.data` without re-invoking the critical loader on first paint. Streaming-specific note: incremental hydration + `@defer` blocks register their own hydration triggers (interaction / hover / idle / immediate) **after** bootstrap completes, so the TransferState write timing is unaffected by deferred-block hydration. The deferred `@defer` blocks own their own data fetching (independent of `ssr-data-plugin`). See [`ssr/README.md`](../ssr/README.md) → "Post-hydration loader skip via TransferState bridge (#599)" for the full server↔client lifecycle. Verified end-to-end in `e2e/ssr-streaming.spec.ts` via `window.__LOADER_CALLS__` counter assertion.

## See Also

- [`@real-router/ssr-data-plugin`](../../../../../packages/ssr-data-plugin) — per-route critical data loading
- [`examples/web/react/ssr-examples/ssr-streaming/`](../../../react/ssr-examples/ssr-streaming) — React 19 counterpart with out-of-order Suspense placeholders
- [`examples/web/vue/ssr-examples/ssr-streaming/`](../../../vue/ssr-examples/ssr-streaming) — Vue 3 counterpart with blocking Suspense
- [`examples/web/svelte/ssr-examples/ssr-streaming/`](../../../svelte/ssr-examples/ssr-streaming) — Svelte 5 counterpart with `{#await}` blocks
- Angular docs: [Deferrable views (`@defer`)](https://angular.dev/guide/templates/defer), [Incremental hydration](https://angular.dev/guide/hydration#incremental-hydration), [`@angular/ssr`](https://angular.dev/guide/ssr)
