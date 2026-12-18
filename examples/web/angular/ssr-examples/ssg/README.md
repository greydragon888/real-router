# SSG Angular Example

Static site generation with Real-Router, Angular 22, `@angular/ssr` build pipeline, and `getStaticPaths()` — the Angular port of the React/Vue/Solid/Svelte `ssg/` examples.

> ⚠ **A route that declares `forwardTo` needs its TARGET enumerated too.** A `<Link>` renders where the click lands, so the href names the target's URL — an entry supplied for the source alone produces a file nobody visits and leaves the one they do visit missing. `getStaticPaths` fails the build rather than writing a short manifest (#2256).

## What This Demonstrates

- **`startServerRouter(context, { baseRouter, plugins })`** in `main.server.ts` and **`provideClientRouter`** in `main.ts` — the same pair as the runtime SSR example: each URL the build script fetches gets its own router, started at that URL from Angular's `REQUEST` before Angular creates the application.
- **`provideZonelessChangeDetection()`** — full zoneless mode; signals + `computed` drive change detection without `zone.js`. Pre-rendered HTML carries no `zone.js` artefacts (verified by `ssg.spec.ts` "zoneless proof").
- **`provideServerRendering(withRoutes(serverRoutes), withAppShell(AppComponent))`** — server-side bootstrap. `withAppShell` registers `AppComponent` as the SSR root; without it `AngularNodeAppEngine` cannot serialize the component tree. SSG reuses the runtime SSR server in-process, so the same `withAppShell` requirement applies.
- **`@angular/router` + `NgRouterStub`** — required peer for `@angular/ssr`'s URL matching pipeline (`@angular/ssr` rejects bootstraps without `provideRouter(...)`). `NgRouterStub` is a no-op standalone Component routed under `path: "**"` so all routing decisions fall through to Real-Router's `<route-view>`. Pure SSR-pipeline placeholder, never visible. Without this paragraph readers see "two routers in deps" and assume conflict.
- **Static path enumeration** via `getStaticPaths(router, entries)` from `@real-router/ssr-utils` — auto-discovers leaf routes from the router tree; dynamic routes (`users.profile` and `users.profile.posts`) get parameter sets via `entries.ts`.
- **In-process SSR for build-time render** — `scripts/ssg-build.ts` boots the compiled `@angular/ssr` server in-process on a build-only port, fetches each URL, and persists the streamed HTML to `dist/.../browser/<url>/index.html`.
- **Per-page SEO meta** — `meta.ts` resolves a `PageMeta` per route (title, description, canonical path, og:type, og:image). `ssg-build.ts` injects `<title>`, `<meta description>`, `<link rel="canonical">`, OpenGraph (`og:type`/`title`/`description`/`url`/`image`) and `twitter:card` tags via the `<!--ssg-meta-->` placeholder. Each pre-rendered page ships a per-id canonical URL so search engines can deduplicate properly. Posts pages use `og:type=article`, profile pages use `og:type=profile`.
- **Nested route pre-rendering** — `users/:id/posts` is generated for every id in `entries.ts` (in addition to the parent `/users/:id` profile). 8 static HTMLs total: home, list, 3 profiles, 3 posts pages. `getStaticPaths()` enumerates leaf routes only, so intermediate `/users/:id` paths are derived in `ssg-build.ts` from the leaf list.
- **404.html fallback + sitemap.xml** — generated as part of the build alongside route HTML files.
- **Filesystem layout assertions** — the e2e suite reads `dist/.../browser/` directly to verify (a) every pre-rendered route maps to exactly one `index.html` (incl. nested `/users/:id/posts/index.html`), (b) `users/` contains only the ids declared in `entries.ts` (overfetch protection), and (c) `sitemap.xml` matches the on-disk set (8 entries) with no extras and nothing missing.
- **Sirv for preview** — matches the existing Angular examples convention; serves the pre-rendered static files directly without a runtime SSR server.
- **Client hydration** — `provideClientHydration()` in `app.config.ts`, which the build-time render merges too, so each pre-rendered page carries hydration data and the browser hydrates the static DOM after the JS bundle loads; `realLink` directive handles SPA navigation post-hydration.

## Architecture

```
src/
  database.ts            In-memory mock store
  app.config.ts          Shared providers — provideZonelessChangeDetection, provideClientHydration(), provideRouter([{path:"**", component:NgRouterStub}]); no router
  app.config.server.ts   Server-only — provideServerRendering(withRoutes(serverRoutes), withAppShell(AppComponent))
  app.routes.server.ts   ServerRoute[] with RenderMode.Server (build-time SSR)
  app.component.ts       Root standalone — <route-view> + <ng-template routeMatch>
  main.ts                Client entry — bootstrapApplication + provideClientRouter (browser-plugin, ssr-data-plugin)
  main.server.ts         Server bootstrap — accepts BootstrapContext, awaits startServerRouter (ssr-data-plugin), then bootstrapApplication
  server.ts              SSG-only Express + AngularNodeAppEngine (used in-process by ssg-build.ts)
  router/
    createBaseRouter.ts  createRouter(routes, options)
    routes.ts            Route definitions (home, users, users.profile)
    loaders.ts           Per-route data loaders
    entries.ts           Dynamic route parameter sets (users.profile + users.profile.posts → id: 1, 2, 3)
    meta.ts              Per-route title + description + canonicalPath + ogType + ogImagePath
  pages/
    home, users-list, user-profile, user-posts, not-found (.component.ts)

scripts/
  ssg-build.ts           Build script — spins up server.mjs in-process, fetches each URL, writes static HTML
```

## SSG Flow

```
Build time:
  ng build (outputMode: server)
    → produces dist/.../browser/ (client bundle + index.csr.html)
    → produces dist/.../server/server.mjs (AngularNodeAppEngine wrapped Express)

  tsx scripts/ssg-build.ts
    → import server.mjs → app.listen(4174) — in-process SSR server
    → getStaticPaths(baseRouter, entries) returns LEAVES only:
        ["/", "/users/1/posts", "/users/2/posts", "/users/3/posts"]
        (users.profile has children, so it is NOT a leaf)
    → ssg-build.ts derives intermediate paths from the leaf list:
        strip "/posts" suffix → ["/users/1", "/users/2", "/users/3"]
        + manual "/users" (parent UsersList page)
        → final 8 paths to render
    → For each URL:
        fetch(http://localhost:4174/<url>) → HTML via AngularNodeAppEngine
        # During the in-process server pass, startServerRouter (#599)
        # writes serializeRouterState(state) into TransferState;
        # @angular/ssr embeds it as
        # <script id="ng-state" type="application/json">…</script>
        # in the response body.
        → injectMeta(html, getMetaForState(state)) — per-page <title> + <meta description>
        → writeFileSync(dist/.../browser/<url>/index.html) — HTML carries the seeded ng-state
    → fetch /__nonexistent → write dist/.../browser/404.html
    → write sitemap.xml
    → process.exit(0) — terminates in-process listener

Runtime (post-build, served by sirv):
  GET /users/1 → sirv → dist/.../browser/users/1/index.html
    → static HTML loads in browser (carries the prerender-time <script id="ng-state">)
    → main.js loads; its provideClientRouter call creates the browser's router
      (browser-plugin + ssr-data-plugin), then bootstrapApplication runs
    → provideClientRouter's app initializer reads the TransferState seed → calls
      hydrateRouter(router, json) → ssr-data-plugin reuses build-time
      state.context.data, loader is NOT re-invoked on first paint (#599)
    → provideClientHydration claims server-rendered DOM
    → No flash, no mismatch
```

## Limitations and Trade-offs

This is a deliberately small SSG demo. Things it does **not** do, and would-be users should know:

- **Post-hydration loader skip via TransferState bridge (#599).** Build-time SSG prerender writes the resolved router state into Angular's `TransferState` (the SSG pipeline boots `server.mjs` in-process and `fetch`-es each URL through `AngularNodeAppEngine` — same `startServerRouter` server pass as runtime SSR). Each prerendered HTML file carries `<script id="ng-state" type="application/json">…</script>` with the seed. On client hydration, `provideClientRouter` consumes the seed via `hydrateRouter(...)` and `ssr-data-plugin` reuses the build-time `state.context.data` — no client-side loader call on first paint. Verified end-to-end via `e2e/ssg.spec.ts` `post-hydration loader skip (#599)` (asserts `window.__LOADER_CALLS__` is empty after deep-link to a prerendered URL).
- **CSR navigation does not refetch loader data.** `ssr-data-plugin` intercepts `start()`, not `navigate()`. After hydration, clicking a `realLink` to `/users/2` fires `router.navigate()` → loader does **not** run → `state.context.data === undefined` → the user-profile component renders the "User not found" branch. This is the same SSR-only contract as the runtime `ssr/` example, verified in e2e scenario 15. If you want client-side data fetching after hydration, add `lifecycle-plugin` `onNavigate`, and read "`onNavigate` fires on `start()` too" in [Limitations](../README.md#limitations) before pairing it with the `ssr-data-plugin` loaders.
- **Not ISR.** No incremental regeneration, no on-demand revalidation, no cache invalidation. Build-time only — to update a page, rebuild and redeploy. ISR would require a runtime SSR server with a cache layer, which is out of scope for this example.
- **404.html and sitemap.xml are application-level outputs**, not plugin features. `scripts/ssg-build.ts` calls `fetch('/__nonexistent')` → writes `404.html`, and assembles `sitemap.xml` from `getStaticPaths()`. Real-Router supplies the route enumeration (`getStaticPaths`); the SEO file generation is bespoke build script logic. Easy to copy into your own SSG pipeline, but don't expect it to work without the script.
- **Sirv's 404 behavior depends on web-server config.** This example uses `sirv` **without** `--single` — sirv returns 404 for unknown URLs, but does **not** automatically serve `404.html` with HTTP 404 status. To serve `404.html` with proper 404 status (SEO signal) you need a real web server (nginx `try_files` rule, Cloudflare Pages `_redirects`, Netlify `_redirects`, etc.) — sirv preview cannot do this alone.
- **Build fails fast on any loader error.** `scripts/ssg-build.ts` collects errors per URL and exits with code 1 if **any** URL failed. No partial dist is produced. This is opposite of "skip-and-continue" SSG builders (e.g. some Hugo/Jekyll modes); the rationale is that a stale entry in `entries.ts` (id removed from the database) silently emitting a "user not found" page is worse than a loud build failure.

## Why "in-process SSR" instead of `renderApplication` direct?

`@angular/platform-server`'s `renderApplication` renders the built `main.server.mjs` only with the bundle's own copy of `@angular/core`: `main.server.ts` would re-export `renderApplication` and `REQUEST`, and the build script would give each render a `REQUEST` for its URL. Imported from `node_modules`, `renderApplication` throws `NG0201` (no provider for a token of the bundle's copy), with a `REQUEST` provider and without one, and a `REQUEST` from there goes unread, so every page renders `"/"`. The measurement is in [`../README.md` "Empirical findings"](../README.md#empirical-findings) 4.

The "boot the SSR server in-process and fetch URLs" approach reuses the **exact same render pipeline** as the runtime SSR example — `AngularNodeAppEngine.handle(req)` renders each URL with its own `REQUEST`. This guarantees the SSG output is byte-identical to what the runtime SSR server would produce.

Trade-off: requires `outputMode: "server"` and an `ssr.entry`, even for SSG. The `src/server.ts` placeholder satisfies this build invariant — it is **not** used at runtime (sirv serves the static files).

## Required: `security.allowedHosts: ["localhost"]`

`angular.json` pins `security.allowedHosts: ["localhost"]` for the application builder. Angular SSR rejects unrecognized hosts by default (SSRF prevention) — without this allow-list, the in-process `AngularNodeAppEngine` would answer 400 (Bad Request, plain text) to every `fetch("http://localhost:4174/...")` call `ssg-build.ts` makes and the **entire build would fail**. This is more critical for SSG than for runtime SSR because the build script itself depends on the localhost loopback.

Production deployments don't need to extend this list — SSG output is static and served by any web server, with no runtime SSR requests.

## Running

```bash
pnpm dev                            # ng serve — Angular dev server (no SSG, just CSR)
SITE_ORIGIN=https://your.site \
  pnpm build:app                    # ng build + tsx scripts/ssg-build.ts → static files in dist/.../browser/
                                    # SITE_ORIGIN env-var sets canonical URLs in <link rel="canonical">
                                    # and sitemap.xml; defaults to "https://example.com" if unset.
pnpm preview                        # sirv dist/ssg-angular-example/browser --port 4210 --quiet
pnpm test:e2e                       # Playwright tests
```

The `predev` script runs `pnpm -w run use-checkout` first: it bundles and packs this checkout's public packages and installs the tarballs over the recorded releases before `ng serve` starts.

## Output

```
dist/ssg-angular-example/browser/
  index.html                  ← /
  users/
    index.html                ← /users
    1/
      index.html              ← /users/1
      posts/index.html        ← /users/1/posts
    2/
      index.html              ← /users/2
      posts/index.html        ← /users/2/posts
    3/
      index.html              ← /users/3
      posts/index.html        ← /users/3/posts
  404.html                    ← not-found fallback
  sitemap.xml                 ← all pre-rendered URLs (8 entries)
  main.js                     ← client bundle (shared across all pages)
```

## Key Packages

- `@real-router/core` — router + `cloneRouter()`
- `@real-router/ssr-utils` — `getStaticPaths()` for static URL enumeration
- `@real-router/angular` — `injectRoute`, `<route-view>`, `<a realLink>`; from `/ssr`: `startServerRouter`, `provideClientRouter`
- `@real-router/ssr-data-plugin` — per-route data loading
- `@real-router/browser-plugin` — client-side URL sync after hydration
- `@angular/ssr` — `AngularNodeAppEngine` (used in-process during SSG build)

## See Also

- [`examples/web/vue/ssr-examples/ssg/`](../../../vue/ssr-examples/ssg) — Vue 3 counterpart
- [`examples/web/solid/ssr-examples/ssg/`](../../../solid/ssr-examples/ssg) — Solid counterpart
- [`examples/web/svelte/ssr-examples/ssg/`](../../../svelte/ssr-examples/ssg) — Svelte counterpart
- [`../ssr/README.md`](../ssr/README.md) — runtime SSR example with the same `startServerRouter` / `provideClientRouter` pair
