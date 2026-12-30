# Real-Router

<div align="center">

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square)](https://opensource.org/licenses/MIT)
[![npm](https://img.shields.io/npm/v/@real-router/core.svg?style=flat-square&logo=npm)](https://www.npmjs.com/package/@real-router/core)
[![npm downloads](https://img.shields.io/npm/dm/@real-router/core.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/core)
[![TypeScript](https://img.shields.io/badge/TypeScript-6.0-blue?style=flat-square&logo=typescript)](https://www.typescriptlang.org/)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg?style=flat-square)](http://makeapullrequest.com)
[![Engineered with Claude Code](https://img.shields.io/badge/Engineered%20with-Claude%20Code-5865F2?style=flat-square&logo=anthropic&logoColor=white)](https://claude.com/claude-code)

</div>

<p align="center">
  <b>Data-first router for JavaScript — the most declarative router for client applications</b>
</p>

<p align="center">
  <a href="https://github.com/greydragon888/real-router/wiki">Wiki</a> ·
  <a href="https://github.com/greydragon888/real-router/wiki/recipes">Recipes</a> ·
  <a href="https://github.com/greydragon888/real-router/issues/296">Roadmap</a> ·
  <a href="https://github.com/greydragon888/real-router/releases">Changelog</a> ·
  <a href="CONTRIBUTING.md">Contributing</a> ·
  <a href="https://github.com/greydragon888/real-router/issues">Issues</a>
</p>

---

Every router you know maps URLs to **components**. Real-Router maps URLs to **data**.

```
React Router:     URL  →  <Component />             (router decides the view)
Vue Router:       URL  →  component: View           (router decides the view)
TanStack Router:  URL  →  component + loader + head (router decides view + data)
Real-Router:      URL  →  { name, params, search }  (you decide what to do)
```

**The router tells you where. You decide what.**

This is not a minor API difference — it's a fundamentally different architecture.\
The router is a **lifecycle manager**, not a data layer.\
It tells you when transitions happen; what to do with that — render a page, load data, track analytics, or ignore it entirely — is your decision.

> Built from scratch with TypeScript-first design. Independent project inspired by [router5](https://github.com/router5/router5)'s declarative philosophy, not a fork.

> **Pre-1.0**: until 1.0, a minor version may contain breaking changes — read the package's changelog ([Releases](https://github.com/greydragon888/real-router/releases)) before upgrading. Each package is versioned on its own. See [Roadmap](https://github.com/greydragon888/real-router/issues/296) for the path to 1.0 and [Quality & Testing](#quality--testing) for reliability guarantees.

## Why Real-Router?

Your routing logic lives in one place — route config plus the plugins you choose.
Adding a page means adding a config entry; changing auth means touching one module.

### One-Way Data Flow in UI

React Router and TanStack Router own data loading: each route runs a `loader`, and the router hands its result to the page — TanStack Router caches it as well.

Real-Router makes loading a plugin you choose: routing state arrives as external data, and plugins handle data loading and analytics outside the component tree.
Components just render what they receive.

### Declarative Route Config

One config object declares everything — routing, access control, data loading, and any custom concern. No logic scattered across component files.

Compare where routing logic lives across routers:

```
React Router v8:   guards in middleware, meta in route modules, one per file
Vue Router v5:     guards in beforeEach(), data in components
TanStack Router:   beforeLoad + loader + head, scattered over route files
Real-Router:       guards + data + routing logic in one config → generic plugins
```

With [`@real-router/lifecycle-plugin`](packages/lifecycle-plugin), data loading and cleanup live next to the route they belong to — no wrapper components, no HOCs, no scattered `useEffect` in pages:

```typescript
import { createRouter } from "@real-router/core";
import type { Route } from "@real-router/core";
import { lifecyclePluginFactory } from "@real-router/lifecycle-plugin";

const routes: Route[] = [
  {
    name: "users",
    path: "/users",
    canActivate: authGuard,
    // A hook is a factory: the plugin runs it once and keeps the
    // function it returns, which runs on each navigation to the
    // route, until the route leaves the tree or its config names
    // another factory. The signal aborts when the next navigation
    // commits; a returned load's failure reaches the router's logger.
    onNavigate: () => (toState, _fromState, signal) =>
      store.users.load(toState.search, { signal }),
    children: [
      {
        name: "profile",
        path: "/:id",
        onNavigate: () => (toState, _fromState, signal) =>
          store.users.loadOne(toState.params.id, { signal }),
      },
    ],
  },
];

const router = createRouter(routes);

router.usePlugin(lifecyclePluginFactory());
```

One config, one place. Adding a new page = one config entry. See [Recipes](https://github.com/greydragon888/real-router/wiki/recipes) for full examples.

#### Writing your own plugin

When no shipped plugin covers a concern — a custom transition phase, cross-route coordination, analytics — write a generic plugin that reads your own fields from route config:

```typescript
import { getPluginApi } from "@real-router/core/api";
import type { PluginFactory, Route } from "@real-router/core";

interface Analytics {
  page(name: string): void;
}

const routes: Route[] = [
  // custom field → your plugin
  { name: "users", path: "/users", analyticsPage: "Users" },
];

const pageViews: PluginFactory<{ analytics: Analytics }> = (router, getDep) => {
  const { getRouteConfig } = getPluginApi(router);

  return {
    onTransitionSuccess: (toState) => {
      // A custom field reads back as `unknown` — the plugin names its type.
      const page = getRouteConfig(toState.name)?.analyticsPage as
        string | undefined;

      if (page) {
        getDep("analytics").page(page);
      }
    },
  };
};
```

The plugin reads custom fields from any route — no hardcoded route names, works across the entire config.

### Runtime Route Management

Swap entire route trees in one call — auth flows, feature flags, A/B experiments.

Full CRUD for routes at runtime — add, remove, update, replace, clear.\
No other router offers `update()` for modifying guards, redirects, or defaults of individual routes without remove+add.\
`replace()` is atomic with state revalidation — designed for HMR and dynamic feature flags.

The most direct demonstration is an auth-driven tree swap:

```typescript
import { getRoutesApi } from "@real-router/core/api";

async function login(credentials: Credentials) {
  await api.login(credentials);

  getRoutesApi(router).replace(privateRoutes);
  await router.navigate("dashboard");
}

async function logout() {
  await api.logout();

  getRoutesApi(router).replace(publicRoutes);
  await router.navigate("auth");
}
```

Routers that declare the whole tree up front keep private routes in it regardless of auth state — something must match them and decide to redirect. Real-Router takes a different path: when the user isn't authenticated, private routes aren't in the tree at all. Nothing to match, nothing to mount. An entire class of auth-related edge cases disappears by construction.

> This is a client-side state consistency pattern, not a security boundary. Data authorization still belongs on the server (auth middleware, RLS, scoped tokens). The router keeps the client tree consistent with auth state; it doesn't protect data.

### Capability-Based API

Different consumers see different surfaces:

- **Application code** uses the router directly — `navigate`, `subscribe`, `usePlugin`, etc.
- **UI components** get `Navigator` — a frozen object with only the methods components actually need (`navigate`, `getState`, `isActiveRoute`, `canNavigateTo`, `subscribe`, `subscribeLeave`, `isLeaveApproved`). It has no `dispose()` and no route mutation, so a component holding it cannot call them by accident.
- **Plugin authors** explicitly import `getPluginApi(router)` to access interceptors, state context claims, and internals. These are gated behind a separate import — invisible to everyone else.

Most applications never encounter plugin APIs. Most components never see dangerous methods. The right surface at the right layer.

One practical payoff — RBAC-aware menus without a second permission table:

```tsx
import { Link, useRoute } from "@real-router/react";

function Menu() {
  // useRoute() re-renders the menu on every navigation.
  const { navigator } = useRoute();

  // canNavigateTo runs the same synchronous guards navigate would (an async
  // guard reads as `false`) — so the menu shows only what the current user
  // is actually allowed to reach.
  return menuItems
    .filter((item) => navigator.canNavigateTo(item.route))
    .map((item) => (
      <Link key={item.route} routeName={item.route}>
        {item.label}
      </Link>
    ));
}
```

No separate permission table to keep in sync with route guards. One source of truth, used both to decide what to show and what to let through.

### Minimal Runtime Footprint

The core is platform-agnostic — no DOM, no History API, no framework dependencies in the routing layer.
It works in any JavaScript runtime, not just browsers: SSR, SSG, Service Workers, edge functions — all without special modes or framework-specific adapters.
Swap the platform plugin, reuse everything else.

Runs in **browser, terminal (Ink), and desktop (Electron, Tauri)** — same router, different plugins. See [Desktop Integration Guide](https://github.com/greydragon888/real-router/wiki/Desktop-Integration).

### First-Class SSR · Streaming · SSG

The only standalone router that ships the **same SSR contract** across React 19, Preact 11+, Vue 3, Solid 2, Svelte 5, and Angular 22+ — without locking you into Next.js, Nuxt, SolidStart, or SvelteKit. 600+ e2e scenarios covering classical, streaming and mixed-mode SSR, SSG, and RSC pipelines.

| Adapter    | SSR | Streaming SSR                     | SSG | e2e scenarios |
| ---------- | --- | --------------------------------- | --- | ------------- |
| React 19   | ✓   | OOO `<Suspense>` + `use()`        | ✓   | 120+          |
| Preact 11+ | ✓   | OOO `<preact-island>` + `<Await>` | ✓   | 90+           |
| Vue 3      | ✓   | chunked + blocking Suspense       | ✓   | 110+          |
| Solid 2    | ✓   | OOO + selective hydration         | ✓   | 110+          |
| Svelte 5   | ✓   | deferred-data via `{#await}`      | ✓   | 100+          |
| Angular    | ✓   | TransferState bridge              | ✓   | 100+          |

**Unique primitives at the routing layer:**

- **Per-route SSR mode** — `full` / `data-only` / `client-only` + function form `(state) => SsrMode` (data-driven, not path-based)
- **Cross-adapter SSR components** — `<ClientOnly>`, `<ServerOnly>`, `<Await>`, `<Streamed>`, `<HttpStatusCode>` shipped symmetric across 5 adapters via `/ssr` subpath
- **Typed loader errors → HTTP** — a loader throws `LoaderRedirect` / `LoaderNotFound` / `LoaderTimeout`; each carries a `code` (a redirect also its `status`) that your server maps to 30x / 404 / 504 — `@real-router/ssr-utils` exports them and the SSR and RSC loader plugins re-export them; match on `code`, or with `instanceof`, which holds across copies of `ssr-utils` and its ESM and CJS builds
- **`createRequestScope(request, baseRouter, deps)`** — correct-by-construction request DI in one call: a clone that carries the request's `signal`, stops when it aborts, and is disposed with the scope
- **Network-level cancellation** — `withTimeout()` composes deadline + client-disconnect into one `AbortSignal`; in-flight `fetch` aborts at TCP level when deadline fires
- **Post-hydration loader skip** — after `hydrateRouter()` the SSR loader plugins take the first client load from the server's payload instead of calling the loader, when that payload describes the state being started; works with every adapter (Angular's `provideClientRouter` calls `hydrateRouter()` for you)

[SSR](examples/web/react/ssr-examples/ssr) · [Streaming SSR](examples/web/react/ssr-examples/ssr-streaming) · [SSG](examples/web/react/ssr-examples/ssg) · [RSC](examples/web/react/ssr-examples/ssr-rsc) · [Wiki: SSR](https://github.com/greydragon888/real-router/wiki/ssr) · [Streaming SSR](https://github.com/greydragon888/real-router/wiki/Streaming-SSR) · [SSR Hydration](https://github.com/greydragon888/real-router/wiki/SSR-Hydration)

### Performance

Real-Router is benchmarked against the popular routers of five frameworks — React, Vue, Solid, Svelte and Angular — on the same scenarios, with navigations timed in a real browser from click to settled DOM. Each framework is judged on its own: every cell sets Real-Router against the fastest rival in that framework.

- **Per navigation — ahead or level on every click.** Link clicks, param changes, Back/Forward, sibling switches and pages of active links: Real-Router trails in none of them, in any framework. Its widest lead is on a link-heavy page — 16× with 256 active links in Angular.
- **At scale — flat matching.** In an isolated matcher benchmark, a match costs Real-Router the same from 4 routes to 256: the Segment Trie matcher traverses in O(segments), not O(routes). Of the rivals, only TanStack Router stays flat too, at about twice the cost; the others slow down as the table grows. Deep trees, 3 to 90 levels, match faster than with every rival measured, in every framework.
- **Where it trails — startup and memory.** Real-Router loads its whole engine and builds its route trie up front, so its boot CPU runs heavier in four of the five frameworks — a one-time cost per page load. Memory — route-table size, heap growth, allocation per navigation — trails in some of them, and so does link mounting in Svelte.

| Framework | Rivals on the board           | Lead | Tie | Trail |
| --------- | ----------------------------- | ---: | --: | ----: |
| React     | React Router, TanStack Router |   10 |   2 |     1 |
| Vue       | Vue Router, TanStack Router   |    6 |   5 |     2 |
| Solid 1   | Solid Router, TanStack Router |    8 |   2 |     3 |
| Svelte    | sv-router, svelte5-router     |    6 |   3 |     4 |
| Angular   | Angular Router                |   11 |   0 |     2 |

13 scenarios per framework, from the board's snapshot of 16 November 2026: the published npm releases in Vite production builds, Chromium driven by Playwright, a median of 50–100 runs per cell. A lead or a trail needs a gap of at least 12% that holds beyond measurement noise; anything closer is a tie. Preact is not on the board: it has no full-featured router to measure against. Solid is measured on Solid 1: TanStack Router has no release for Solid 2 yet.

[The whole board](https://greydragon888.github.io/real-router/) · [PDF report](https://greydragon888.github.io/real-router/cross-router-report.pdf) · [Method](cross-router-bench/README.md) · [Matcher benchmark](cross-router-bench/matcher-bench/README.md)

### Key Features

- **Framework-agnostic** — React, Preact, Solid, Vue, Svelte, Angular, or vanilla JS
- **First-class SSR / Streaming / SSG / RSC** — same primitives across React 19, Preact 11+, Vue 3, Solid 2, Svelte 5, Angular 22+ — no meta-framework lock-in. [See above](#first-class-ssr--streaming--ssg)
- **Named nested routes** — dot-notation hierarchy (`users.profile`)
- **Typed path & query channels** — `state.params` (path) and `state.search` (query) are separate, each independently typed (`State<Params, Search>`); `navigate` / `buildPath` / `isActiveRoute` take path then query
- **Lifecycle guards** — `canActivate` / `canDeactivate` per route, in the route config or registered at runtime via `getLifecycleApi()`
- **AbortController** — cancel navigations via standard `AbortSignal`
- **Dynamic route management** — add, remove, update, replace routes at runtime
- **Dependency injection** — type-safe DI container for guards and plugins
- **Plugin architecture** — intercept and extend router behavior
- **Observable state** — RxJS and TC39 Observable compatible
- **Immutable state** — every `State` and its `params`, `search` and `transition` objects are frozen (shallowly); plugins publish per-route data into `state.context` through namespace claims
- **Scroll restoration** — opt-in via `RouterProvider.scrollRestoration` ([docs](https://github.com/greydragon888/real-router/wiki/Scroll-Restoration)); restores on back/forward (except under `@real-router/hash-plugin`), scrolls to top / `#hash` on push; `restore` / `top` / `native` modes; custom scroll containers
- **Scroll spy** — opt-in via `RouterProvider.scrollSpy` ([docs](https://github.com/greydragon888/real-router/wiki/Scroll-Spy)); router-coordinated `IntersectionObserver` syncs the URL hash to the topmost visible anchor as you scroll

## Quick Start

```bash
npm install @real-router/core @real-router/browser-plugin \
  @real-router/validation-plugin
```

```typescript
import { createRouter } from "@real-router/core";
import { browserPluginFactory } from "@real-router/browser-plugin";
import { validationPlugin } from "@real-router/validation-plugin";

const routes = [
  { name: "home", path: "/" },
  {
    name: "users",
    path: "/users",
    children: [
      {
        name: "profile",
        path: "/:id",
      },
    ],
  },
];

const router = createRouter(routes);
router.usePlugin(browserPluginFactory(), __DEV__ && validationPlugin());

await router.start();
await router.navigate("users.profile", { id: "123" });
```

> **Recommended for development:** [`@real-router/validation-plugin`](https://www.npmjs.com/package/@real-router/validation-plugin) adds descriptive runtime errors on every API call. Falsy values in `usePlugin()` are silently skipped, so `__DEV__ && validationPlugin()` registers it only in development; `__DEV__` stands for your build's development flag: `import.meta.env.DEV` in Vite, others in [Installation and Setup](https://github.com/greydragon888/real-router/wiki/validation-plugin#2-installation-and-setup).

> **Route-level lifecycle hooks:** [`@real-router/lifecycle-plugin`](https://www.npmjs.com/package/@real-router/lifecycle-plugin) attaches `onNavigate`, `onEnter`, `onStay` and `onLeave` hooks directly to route definitions — see the [example above](#declarative-route-config).

### With React

```tsx
import { RouterProvider, RouteView, Link } from "@real-router/react";

function App() {
  return (
    <RouterProvider router={router}>
      <nav>
        <Link routeName="home">Home</Link>
        <Link routeName="users">Users</Link>
      </nav>
      <RouteView nodeName="">
        <RouteView.Match segment="home">
          <HomePage />
        </RouteView.Match>
        <RouteView.Match segment="users">
          <UsersPage />
        </RouteView.Match>
        <RouteView.NotFound>
          <NotFoundPage />
        </RouteView.NotFound>
      </RouteView>
    </RouterProvider>
  );
}
```

The main entry, `@real-router/react`, requires React 19.2+ (it uses React `<Activity>`). For React 18+, use `@real-router/react/legacy` — the same API without `RouteView`.

## Packages

### Core

| Package                                        | Version                                                                                                                                   | Description                                                                                                                                   |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| [`@real-router/core`](packages/core)           | [![npm](https://img.shields.io/npm/v/@real-router/core.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/core)           | Router implementation                                                                                                                         |
| `@real-router/core/api`                        |                                                                                                                                           | Tree-shakeable modular API: `getRoutesApi`, `getDependenciesApi`, `getLifecycleApi`, `getPluginApi`, `cloneRouter`                            |
| `@real-router/core/types`                      |                                                                                                                                           | Public types (`State`, `Route`, `Params`, `SearchParams`, …) and the module-augmentation site                                                 |
| [`@real-router/ssr-utils`](packages/ssr-utils) | [![npm](https://img.shields.io/npm/v/@real-router/ssr-utils.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/ssr-utils) | Router-level SSR / SSG / hydration helpers: `serializeState`, `serializeRouterState`, `hydrateRouter`, `getStaticPaths`, `createRequestScope`; loader errors and `withTimeout` |

### Framework Integration

| Package                                    | Version                                                                                                                               | Description                                                                                |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| [`@real-router/react`](packages/react)     | [![npm](https://img.shields.io/npm/v/@real-router/react.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/react)     | React 19.2+ (hooks, `RouteView`, `Link`). React 18+ via `./legacy`                         |
| [`@real-router/preact`](packages/preact)   | [![npm](https://img.shields.io/npm/v/@real-router/preact.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/preact)   | Preact (hooks, `RouteView`, `Link`, Suspense)                                              |
| [`@real-router/solid`](packages/solid)     | [![npm](https://img.shields.io/npm/v/@real-router/solid.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/solid)     | Solid 2 (signals, `RouteView`, `Link`, `link()`, store-based state)                        |
| [`@real-router/vue`](packages/vue)         | [![npm](https://img.shields.io/npm/v/@real-router/vue.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/vue)         | Vue 3 (composables, `RouteView`, `Link`, `KeepAlive`, `v-link`)                            |
| [`@real-router/svelte`](packages/svelte)   | [![npm](https://img.shields.io/npm/v/@real-router/svelte.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/svelte)   | Svelte 5 (runes, `RouteView` with snippets, `Lazy`, `{@attach link()}`)                    |
| [`@real-router/angular`](packages/angular) | [![npm](https://img.shields.io/npm/v/@real-router/angular.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/angular) | Angular 22+ (signals, `inject*` functions, `<route-view>`, `realLink` directive, zoneless) |

### Plugins

| Package                                                                      | Version                                                                                                                                                                 | Description                                             |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| [`@real-router/browser-plugin`](packages/browser-plugin)                     | [![npm](https://img.shields.io/npm/v/@real-router/browser-plugin.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/browser-plugin)                     | Browser History API and URL synchronization             |
| [`@real-router/navigation-plugin`](packages/navigation-plugin)               | [![npm](https://img.shields.io/npm/v/@real-router/navigation-plugin.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/navigation-plugin)               | Navigation API integration + route-level history        |
| [`@real-router/memory-plugin`](packages/memory-plugin)                       | [![npm](https://img.shields.io/npm/v/@real-router/memory-plugin.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/memory-plugin)                       | In-memory history: back/forward/go (no DOM)             |
| [`@real-router/hash-plugin`](packages/hash-plugin)                           | [![npm](https://img.shields.io/npm/v/@real-router/hash-plugin.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/hash-plugin)                           | Hash-based routing (`#/path`)                           |
| [`@real-router/logger-plugin`](packages/logger-plugin)                       | [![npm](https://img.shields.io/npm/v/@real-router/logger-plugin.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/logger-plugin)                       | Development logging with transition tracking            |
| [`@real-router/persistent-params-plugin`](packages/persistent-params-plugin) | [![npm](https://img.shields.io/npm/v/@real-router/persistent-params-plugin.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/persistent-params-plugin) | Parameter persistence across navigations                |
| [`@real-router/ssr-data-plugin`](packages/ssr-data-plugin)                   | [![npm](https://img.shields.io/npm/v/@real-router/ssr-data-plugin.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/ssr-data-plugin)                   | SSR per-route data loading via interceptor              |
| [`@real-router/rsc-server-plugin`](packages/rsc-server-plugin)               | [![npm](https://img.shields.io/npm/v/@real-router/rsc-server-plugin.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/rsc-server-plugin)               | RSC per-route ReactNode loading (bundler-agnostic)      |
| [`@real-router/lifecycle-plugin`](packages/lifecycle-plugin)                 | [![npm](https://img.shields.io/npm/v/@real-router/lifecycle-plugin.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/lifecycle-plugin)                 | Route-level hooks: onNavigate, onEnter, onStay, onLeave |
| [`@real-router/preload-plugin`](packages/preload-plugin)                     | [![npm](https://img.shields.io/npm/v/@real-router/preload-plugin.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/preload-plugin)                     | Preload on navigation intent (hover, touch)             |
| [`@real-router/validation-plugin`](packages/validation-plugin)               | [![npm](https://img.shields.io/npm/v/@real-router/validation-plugin.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/validation-plugin)               | Runtime argument validation for development             |
| [`@real-router/search-schema-plugin`](packages/search-schema-plugin)         | [![npm](https://img.shields.io/npm/v/@real-router/search-schema-plugin.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/search-schema-plugin)         | Search param validation via Standard Schema             |

### Utilities

| Package                                            | Version                                                                                                                                       | Description                                                                                                                                                                                   |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`@real-router/sources`](packages/sources)         | [![npm](https://img.shields.io/npm/v/@real-router/sources.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/sources)         | For adapter authors: reactive subscription sources for UI bindings — per-router cached `getTransitionSource` / `createDismissableError` / `createActiveNameSelector` + canonical params cache |
| [`@real-router/rx`](packages/rx)                   | [![npm](https://img.shields.io/npm/v/@real-router/rx.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/rx)                   | Observable API: `state$`, `events$`, operators, TC39 Observable                                                                                                                               |
| [`@real-router/route-utils`](packages/route-utils) | [![npm](https://img.shields.io/npm/v/@real-router/route-utils.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/route-utils) | Route tree queries: `getRouteUtils`, segment testers, `areRoutesRelated`                                                                                                                      |

## Documentation

Full documentation is available in the [Wiki](https://github.com/greydragon888/real-router/wiki).

### Getting Started

- [Core Concepts](https://github.com/greydragon888/real-router/wiki/core-concepts) — overview and mental model
- [Defining Routes](https://github.com/greydragon888/real-router/wiki/Route) — route configuration, nesting, path syntax
- [Navigation Lifecycle](https://github.com/greydragon888/real-router/wiki/navigation-lifecycle) — transitions, guards, hooks

### API Reference

- [createRouter](https://github.com/greydragon888/real-router/wiki/createRouter) · [navigate](https://github.com/greydragon888/real-router/wiki/navigate) · [start](https://github.com/greydragon888/real-router/wiki/start) · [stop](https://github.com/greydragon888/real-router/wiki/stop) · [buildPath](https://github.com/greydragon888/real-router/wiki/buildPath) · [isActiveRoute](https://github.com/greydragon888/real-router/wiki/isActiveRoute)
- [Guards](https://github.com/greydragon888/real-router/wiki/guards) · [State](https://github.com/greydragon888/real-router/wiki/State) · [NavigationOptions](https://github.com/greydragon888/real-router/wiki/NavigationOptions) · [RouterOptions](https://github.com/greydragon888/real-router/wiki/RouterOptions) · [RouterError](https://github.com/greydragon888/real-router/wiki/RouterError)
- [Plugin Architecture](https://github.com/greydragon888/real-router/wiki/plugin-architecture) · [getRoutesApi](https://github.com/greydragon888/real-router/wiki/addRoute) · [getDependenciesApi](https://github.com/greydragon888/real-router/wiki/getDependency) · [getLifecycleApi](https://github.com/greydragon888/real-router/wiki/addActivateGuard) · [cloneRouter](https://github.com/greydragon888/real-router/wiki/clone)

### Framework Guides

- [React](https://github.com/greydragon888/real-router/wiki/React-Integration) · [Preact](https://github.com/greydragon888/real-router/wiki/Preact-Integration) · [Solid](https://github.com/greydragon888/real-router/wiki/Solid-Integration) · [Vue](https://github.com/greydragon888/real-router/wiki/Vue-Integration) · [Svelte](https://github.com/greydragon888/real-router/wiki/Svelte-Integration) · [Angular](https://github.com/greydragon888/real-router/wiki/Angular-Integration)

### Components & Hooks

One page per API, with the import for every framework: [RouterProvider](https://github.com/greydragon888/real-router/wiki/RouterProvider) · [RouteView](https://github.com/greydragon888/real-router/wiki/RouteView) · [Link](https://github.com/greydragon888/real-router/wiki/Link) · [useRouter](https://github.com/greydragon888/real-router/wiki/useRouter) · [useRoute](https://github.com/greydragon888/real-router/wiki/useRoute) · [useRouteNode](https://github.com/greydragon888/real-router/wiki/useRouteNode) · [useNavigator](https://github.com/greydragon888/real-router/wiki/useNavigator)

### Plugins

- [browser-plugin](https://github.com/greydragon888/real-router/wiki/browser-plugin) · [navigation-plugin](https://github.com/greydragon888/real-router/wiki/Navigation-Plugin) · [hash-plugin](https://github.com/greydragon888/real-router/wiki/hash-plugin) · [logger-plugin](https://github.com/greydragon888/real-router/wiki/logger-plugin) · [persistent-params-plugin](https://github.com/greydragon888/real-router/wiki/persistent-params-plugin) · [search-schema-plugin](https://github.com/greydragon888/real-router/wiki/search-schema-plugin) · [ssr-data-plugin](https://github.com/greydragon888/real-router/wiki/ssr-data-plugin) · [rsc-server-plugin](https://github.com/greydragon888/real-router/wiki/rsc-server-plugin) · [lifecycle-plugin](https://github.com/greydragon888/real-router/wiki/lifecycle-plugin) · [preload-plugin](https://github.com/greydragon888/real-router/wiki/preload-plugin) · [memory-plugin](https://github.com/greydragon888/real-router/wiki/memory-plugin) · [validation-plugin](https://github.com/greydragon888/real-router/wiki/validation-plugin)

### Utilities

- [ssr-utils](https://github.com/greydragon888/real-router/wiki/ssr-utils) · [rx](https://github.com/greydragon888/real-router/wiki/rx-package) · [sources](https://github.com/greydragon888/real-router/wiki/sources-package) · [route-utils](https://github.com/greydragon888/real-router/wiki/route-utils)

### Server-Side Rendering & RSC

- [Server-Side Rendering](https://github.com/greydragon888/real-router/wiki/ssr) — `cloneRouter` per request, `start(url)` resolution, `dispose()` cleanup
- [SSR Hydration](https://github.com/greydragon888/real-router/wiki/SSR-Hydration) — `serializeRouterState` + `hydrateRouter` round-trip, `excludeContext` for non-serializable namespaces
- [Data Loading](https://github.com/greydragon888/real-router/wiki/Data-Loading) — `ssr-data-plugin` for plain JSON, fetcher patterns
- [**Streaming SSR**](https://github.com/greydragon888/real-router/wiki/Streaming-SSR) — React 19 `renderToReadableStream` + `<Suspense>`: a loader returns `defer({ critical, deferred })`, and the page reads the deferred part with `<Await>` / `useDeferred` from `@real-router/react/ssr`. Reference: [`examples/web/react/ssr-examples/ssr-streaming/`](examples/web/react/ssr-examples/ssr-streaming)
- [**RSC Integration**](https://github.com/greydragon888/real-router/wiki/RSC-Integration) — React Server Components end-to-end: `@vitejs/plugin-rsc` setup, two-endpoint architecture (HTML + `/__rsc`), Flight injection, client mount. Reference implementation: [`examples/web/react/ssr-examples/ssr-rsc/`](examples/web/react/ssr-examples/ssr-rsc)

## Examples

Many runnable examples across the most popular frameworks — each is a standalone app:

<details>
<summary><b>Feature matrix — 6 adapters × 19 features (+ framework-specific)</b></summary>

| Feature                 | [React](examples/web/react)                                                                                                                                                                                                                                                                                                                                                                                           | [Preact](examples/web/preact)                              | [Solid](examples/web/solid)                                                                                                                                                       | [Vue](examples/web/vue)                                                                                                                                       | [Svelte](examples/web/svelte)                                                                                                                                                                                                    | [Angular](examples/web/angular)                             |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Basic routing           | [basic](examples/web/react/basic)                                                                                                                                                                                                                                                                                                                                                                                     | [basic](examples/web/preact/basic)                         | [basic](examples/web/solid/basic)                                                                                                                                                 | [basic](examples/web/vue/basic)                                                                                                                               | [basic](examples/web/svelte/basic)                                                                                                                                                                                               | [basic](examples/web/angular/basic)                         |
| Nested routes           | [nested-routes](examples/web/react/nested-routes)                                                                                                                                                                                                                                                                                                                                                                     | [nested-routes](examples/web/preact/nested-routes)         | [nested-routes](examples/web/solid/nested-routes)                                                                                                                                 | [nested-routes](examples/web/vue/nested-routes)                                                                                                               | [nested-routes](examples/web/svelte/nested-routes)                                                                                                                                                                               | [nested-routes](examples/web/angular/nested-routes)         |
| Auth guards             | [auth-guards](examples/web/react/auth-guards)                                                                                                                                                                                                                                                                                                                                                                         | [auth-guards](examples/web/preact/auth-guards)             | [auth-guards](examples/web/solid/auth-guards)                                                                                                                                     | [auth-guards](examples/web/vue/auth-guards)                                                                                                                   | [auth-guards](examples/web/svelte/auth-guards)                                                                                                                                                                                   | —                                                           |
| Data loading            | [data-loading](examples/web/react/data-loading)                                                                                                                                                                                                                                                                                                                                                                       | [data-loading](examples/web/preact/data-loading)           | [data-loading](examples/web/solid/data-loading)                                                                                                                                   | [data-loading](examples/web/vue/data-loading)                                                                                                                 | [data-loading](examples/web/svelte/data-loading)                                                                                                                                                                                 | —                                                           |
| Nested data             | [nested-data](examples/web/react/nested-data)                                                                                                                                                                                                                                                                                                                                                                         | —                                                          | —                                                                                                                                                                                 | —                                                                                                                                                             | —                                                                                                                                                                                                                                | —                                                           |
| Mutations               | [mutations](examples/web/react/mutations)                                                                                                                                                                                                                                                                                                                                                                             | —                                                          | —                                                                                                                                                                                 | —                                                                                                                                                             | —                                                                                                                                                                                                                                | —                                                           |
| Session expiry          | [session-expiry](examples/web/react/session-expiry)                                                                                                                                                                                                                                                                                                                                                                   | —                                                          | —                                                                                                                                                                                 | —                                                                                                                                                             | —                                                                                                                                                                                                                                | —                                                           |
| Route meta              | [route-meta](examples/web/react/route-meta)                                                                                                                                                                                                                                                                                                                                                                           | —                                                          | —                                                                                                                                                                                 | —                                                                                                                                                             | —                                                                                                                                                                                                                                | —                                                           |
| Lazy loading            | [lazy-loading](examples/web/react/lazy-loading)                                                                                                                                                                                                                                                                                                                                                                       | [lazy-loading](examples/web/preact/lazy-loading)           | [lazy-loading](examples/web/solid/lazy-loading)                                                                                                                                   | [lazy-loading](examples/web/vue/lazy-loading)                                                                                                                 | [lazy-loading](examples/web/svelte/lazy-loading)                                                                                                                                                                                 | [lazy-loading](examples/web/angular/lazy-loading)           |
| Async guards            | [async-guards](examples/web/react/async-guards)                                                                                                                                                                                                                                                                                                                                                                       | [async-guards](examples/web/preact/async-guards)           | [async-guards](examples/web/solid/async-guards)                                                                                                                                   | [async-guards](examples/web/vue/async-guards)                                                                                                                 | [async-guards](examples/web/svelte/async-guards)                                                                                                                                                                                 | —                                                           |
| Hash routing            | [hash-routing](examples/web/react/hash-routing)                                                                                                                                                                                                                                                                                                                                                                       | [hash-routing](examples/web/preact/hash-routing)           | [hash-routing](examples/web/solid/hash-routing)                                                                                                                                   | [hash-routing](examples/web/vue/hash-routing)                                                                                                                 | [hash-routing](examples/web/svelte/hash-routing)                                                                                                                                                                                 | [hash-routing](examples/web/angular/hash-routing)           |
| Persistent params       | [persistent-params](examples/web/react/persistent-params)                                                                                                                                                                                                                                                                                                                                                             | [persistent-params](examples/web/preact/persistent-params) | [persistent-params](examples/web/solid/persistent-params)                                                                                                                         | [persistent-params](examples/web/vue/persistent-params)                                                                                                       | [persistent-params](examples/web/svelte/persistent-params)                                                                                                                                                                       | [persistent-params](examples/web/angular/persistent-params) |
| Search schema           | [search-schema](examples/web/react/search-schema)                                                                                                                                                                                                                                                                                                                                                                     | [search-schema](examples/web/preact/search-schema)         | [search-schema](examples/web/solid/search-schema)                                                                                                                                 | [search-schema](examples/web/vue/search-schema)                                                                                                               | [search-schema](examples/web/svelte/search-schema)                                                                                                                                                                               | —                                                           |
| Search-driven list      | [search-list](examples/web/react/search-list)                                                                                                                                                                                                                                                                                                                                                                         | —                                                          | —                                                                                                                                                                                 | —                                                                                                                                                             | —                                                                                                                                                                                                                                | —                                                           |
| Error handling          | [error-handling](examples/web/react/error-handling)                                                                                                                                                                                                                                                                                                                                                                   | [error-handling](examples/web/preact/error-handling)       | [error-handling](examples/web/solid/error-handling)                                                                                                                               | [error-handling](examples/web/vue/error-handling)                                                                                                             | [error-handling](examples/web/svelte/error-handling)                                                                                                                                                                             | —                                                           |
| Dynamic routes          | [dynamic-routes](examples/web/react/dynamic-routes)                                                                                                                                                                                                                                                                                                                                                                   | [dynamic-routes](examples/web/preact/dynamic-routes)       | [dynamic-routes](examples/web/solid/dynamic-routes)                                                                                                                               | [dynamic-routes](examples/web/vue/dynamic-routes)                                                                                                             | [dynamic-routes](examples/web/svelte/dynamic-routes)                                                                                                                                                                             | [dynamic-routes](examples/web/angular/dynamic-routes)       |
| Lazy feature routes     | [lazy-routes](examples/web/react/lazy-routes)                                                                                                                                                                                                                                                                                                                                                                         | —                                                          | —                                                                                                                                                                                 | —                                                                                                                                                             | —                                                                                                                                                                                                                                | —                                                           |
| Rx streams              | [rx](examples/web/react/rx)                                                                                                                                                                                                                                                                                                                                                                                           | —                                                          | —                                                                                                                                                                                 | —                                                                                                                                                             | —                                                                                                                                                                                                                                | —                                                           |
| Combined (all features) | [combined](examples/web/react/combined)                                                                                                                                                                                                                                                                                                                                                                               | [combined](examples/web/preact/combined)                   | [combined](examples/web/solid/combined)                                                                                                                                           | [combined](examples/web/vue/combined)                                                                                                                         | [combined](examples/web/svelte/combined)                                                                                                                                                                                         | [combined](examples/web/angular/combined)                   |
| **Framework-specific**  | [keepAlive](examples/web/react/keepAlive), [legacy-entry](examples/web/react/legacy-entry), [hmr](examples/web/react/hmr), [link-hash](examples/web/react/hash-examples/link-hash), [navigation-api](examples/web/react/navigation-api), [scroll-restoration](examples/web/react/hash-examples/scroll-restoration), [scroll-spy](examples/web/react/hash-examples/scroll-spy), [ink-demo](examples/console/react-ink) | —                                                          | [store-based-state](examples/web/solid/store-based-state), [use-link-directive](examples/web/solid/use-link-directive) | [plugin-installation](examples/web/vue/plugin-installation), [v-link-directive](examples/web/vue/v-link-directive), [keep-alive](examples/web/vue/keep-alive) | [link-attachment](examples/web/svelte/link-attachment), [lazy-loading-svelte](examples/web/svelte/lazy-loading-svelte), [snippets-routing](examples/web/svelte/snippets-routing) | —                                                           |

</details>

### Server rendering — cross-framework symmetry

Every pipeline below ships as a standalone app per adapter — `pnpm dev` from any folder. All 6 web adapters cover the same 4 SSR pipelines through one `ssr-data-plugin` contract; React additionally has RSC + Flight via `@real-router/rsc-server-plugin`, and a store-backed server whose data `@real-router/lifecycle-plugin` hooks load.

<details>
<summary><b>SSR pipeline matrix — 6 adapters × 4 pipelines (+ RSC and store-backed for React)</b></summary>

| Pipeline        | [React](examples/web/react/ssr-examples)                       | [Preact](examples/web/preact/ssr-examples)                      | [Vue](examples/web/vue/ssr-examples)                         | [Solid](examples/web/solid/ssr-examples)                       | [Svelte](examples/web/svelte/ssr-examples)                      | [Angular](examples/web/angular/ssr-examples)                     |
| --------------- | -------------------------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------ | -------------------------------------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------- |
| Classical SSR   | [ssr](examples/web/react/ssr-examples/ssr)                     | [ssr](examples/web/preact/ssr-examples/ssr)                     | [ssr](examples/web/vue/ssr-examples/ssr)                     | [ssr](examples/web/solid/ssr-examples/ssr)                     | [ssr](examples/web/svelte/ssr-examples/ssr)                     | [ssr](examples/web/angular/ssr-examples/ssr)                     |
| Streaming SSR   | [ssr-streaming](examples/web/react/ssr-examples/ssr-streaming) | [ssr-streaming](examples/web/preact/ssr-examples/ssr-streaming) | [ssr-streaming](examples/web/vue/ssr-examples/ssr-streaming) | [ssr-streaming](examples/web/solid/ssr-examples/ssr-streaming) | [ssr-streaming](examples/web/svelte/ssr-examples/ssr-streaming) | [ssr-streaming](examples/web/angular/ssr-examples/ssr-streaming) |
| Mixed SSR modes | [ssr-mixed](examples/web/react/ssr-examples/ssr-mixed)         | [ssr-mixed](examples/web/preact/ssr-examples/ssr-mixed)         | [ssr-mixed](examples/web/vue/ssr-examples/ssr-mixed)         | [ssr-mixed](examples/web/solid/ssr-examples/ssr-mixed)         | [ssr-mixed](examples/web/svelte/ssr-examples/ssr-mixed)         | [ssr-mixed](examples/web/angular/ssr-examples/ssr-mixed)         |
| SSG             | [ssg](examples/web/react/ssr-examples/ssg)                     | [ssg](examples/web/preact/ssr-examples/ssg)                     | [ssg](examples/web/vue/ssr-examples/ssg)                     | [ssg](examples/web/solid/ssr-examples/ssg)                     | [ssg](examples/web/svelte/ssr-examples/ssg)                     | [ssg](examples/web/angular/ssr-examples/ssg)                     |
| RSC + Flight    | [ssr-rsc](examples/web/react/ssr-examples/ssr-rsc)             | —                                                               | —                                                            | —                                                              | —                                                               | —                                                                |
| Store-backed    | [ssr-store](examples/web/react/ssr-examples/ssr-store)         | —                                                               | —                                                            | —                                                              | —                                                               | —                                                                |

</details>

### Animations — cross-framework symmetry

Each adapter ships four standalone animation pipelines under `animation-examples/` (24 apps in total). See [Routing Animations](https://github.com/greydragon888/real-router/wiki/Routing-Animations) and [View Transitions](https://github.com/greydragon888/real-router/wiki/View-Transitions).

<details>
<summary><b>Animation pipeline matrix — 6 adapters × 4 pipelines</b></summary>

| Pipeline          | [React](examples/web/react/animation-examples)                               | [Preact](examples/web/preact/animation-examples)                              | [Solid](examples/web/solid/animation-examples)                               | [Vue](examples/web/vue/animation-examples)                                 | [Svelte](examples/web/svelte/animation-examples)                              | [Angular](examples/web/angular/animation-examples)                             |
| ----------------- | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Motion animations | [motion-animations](examples/web/react/animation-examples/motion-animations) | [motion-animations](examples/web/preact/animation-examples/motion-animations) | [motion-animations](examples/web/solid/animation-examples/motion-animations) | [motion-animations](examples/web/vue/animation-examples/motion-animations) | [motion-animations](examples/web/svelte/animation-examples/motion-animations) | [motion-animations](examples/web/angular/animation-examples/motion-animations) |
| Page animations   | [page-animations](examples/web/react/animation-examples/page-animations)     | [page-animations](examples/web/preact/animation-examples/page-animations)     | [page-animations](examples/web/solid/animation-examples/page-animations)     | [page-animations](examples/web/vue/animation-examples/page-animations)     | [page-animations](examples/web/svelte/animation-examples/page-animations)     | [page-animations](examples/web/angular/animation-examples/page-animations)     |
| Route animations  | [route-animations](examples/web/react/animation-examples/route-animations)   | [route-animations](examples/web/preact/animation-examples/route-animations)   | [route-animations](examples/web/solid/animation-examples/route-animations)   | [route-animations](examples/web/vue/animation-examples/route-animations)   | [route-animations](examples/web/svelte/animation-examples/route-animations)   | [route-animations](examples/web/angular/animation-examples/route-animations)   |
| View Transitions  | [view-transitions](examples/web/react/animation-examples/view-transitions)   | [view-transitions](examples/web/preact/animation-examples/view-transitions)   | [view-transitions](examples/web/solid/animation-examples/view-transitions)   | [view-transitions](examples/web/vue/animation-examples/view-transitions)   | [view-transitions](examples/web/svelte/animation-examples/view-transitions)   | [view-transitions](examples/web/angular/animation-examples/view-transitions)   |

</details>

| **Terminal UI (Ink)** | [ink-demo](examples/console/react-ink) — CLI app via [@real-router/react/ink](https://github.com/greydragon888/real-router/wiki/Ink-Integration) + memory-plugin |

| **Desktop (Electron, Tauri)** | [electron/react](examples/desktop/electron/react) (`browser-plugin` + `app://`), [electron/react-hash](examples/desktop/electron/react-hash) (`hash-plugin` + `file://`), [electron/react-navigation](examples/desktop/electron/react-navigation) (`navigation-plugin` + HistoryPanel), [tauri/react](examples/desktop/tauri/react) (Tauri v2 + `browser-plugin`), [tauri/react-navigation](examples/desktop/tauri/react-navigation) (Tauri v2 + `navigation-plugin`). See [Desktop Integration Guide](https://github.com/greydragon888/real-router/wiki/Desktop-Integration) |

Run any example: `pnpm install` at the repository root and in `examples/` (a pnpm workspace of its own), then `cd examples/web/react/basic && pnpm dev`. `pnpm dev` first packs this checkout's packages and installs them into the examples workspace. The Ink demo is tsx-based — `cd examples/console/react-ink && pnpm dev`; Electron — `cd examples/desktop/electron/react && pnpm dev`; Tauri — `cd examples/desktop/tauri/react && pnpm tauri dev`, requires Rust toolchain.

## Relationship to Router5

Real-Router is an **independent project** — not a fork. Built from scratch with different algorithms (Segment Trie vs linear scan), modern TypeScript API, and independent roadmap. Inspired by router5's declarative routing philosophy (named routes, hierarchical routing, lifecycle guards).

## Quality & Testing

<!-- No SonarCloud Quality Gate badge here, deliberately. The badge renders the
     MAIN BRANCH's `alert_status`, and nothing analyses `master`: its last
     analysis is dated 2026-06-25. A green verdict about a tree that old is a
     claim this page will not make. #2445 owns whether `master` gets a current
     analysis; the badge can come back when it does. -->

[![Vitest](https://img.shields.io/badge/tested%20with-vitest-6E9F18?style=flat-square&logo=vitest)](https://vitest.dev/)
[![Playwright](https://img.shields.io/badge/e2e-playwright-2EAD33?style=flat-square&logo=playwright)](https://playwright.dev/)
[![Property-Based Testing](https://img.shields.io/badge/PBT-fast--check-FF4785?style=flat-square)](https://fast-check.dev/)

Real-Router treats testing as a first-class engineering concern, not an afterthought.

- **100% code coverage** — enforced in CI; the Angular and Svelte adapters hold measured floors below it, each with its reason in the adapter's `vitest.config.mts`
- **Static analysis** — SonarCloud quality gate on every PR: an A rating for reliability, security and maintainability on the code the PR changes, plus its coverage, duplication and security-hotspot conditions
- **Property-based testing** — 2000+ property tests via [fast-check](https://fast-check.dev/), each running generated inputs — up to thousands per test — to verify invariants that hand-written tests miss (URL encoding, parameter serialization, route tree operations, reactive subscription ordering)
- **Stress testing** — 1000+ dedicated stress tests across core, plugins, and all 6 framework adapters: thousands of concurrent navigations, guard removal mid-execution, route CRUD under load, heap snapshots confirming zero memory leaks, mount/unmount lifecycle validation, subscription fanout granularity, and full SPA simulations
- **Playwright e2e testing** — 1800+ end-to-end test cases across 100+ Playwright suites covering all 6 framework adapters (React, Preact, Solid, Vue, Svelte, Angular). Tests verify real browser behavior: navigation, guards, data loading, error handling, hash routing, nested routes, dynamic routes, and async guards
- **Mutation testing** — [Stryker](https://stryker-mutator.io/) mutates source code and verifies that tests catch every mutation, ensuring test suite quality beyond line coverage
- **Continuous performance benchmarking** — core hot-path navigation measured by [CodSpeed](https://codspeed.io/) on pushes to master: deterministic CPU-instruction-count measurement (not wall-clock) flags a regression against the last measured commit

## Development

This is a pnpm monorepo with [Turborepo](https://turbo.build/repo) for task orchestration.

```bash
pnpm install          # Root workspace; examples/ is a workspace of its own
pnpm build            # Type-check, test, lint and bundle (errors-only)
pnpm bundle           # Bundle only, no checks
pnpm build:verbose    # Build with full output (debugging)
pnpm test -- --run    # Run tests once (errors-only output)
pnpm test:verbose     # Tests with full output (debugging)
pnpm type-check       # TypeScript type checking
pnpm lint             # ESLint check only — the gate (no --fix)
pnpm lint:fix         # ESLint with --fix (local auto-fix)
pnpm lint:e2e         # Verify e2e directories have spec files
pnpm lint:unused      # Check for unused code (knip)
```

### Windows: enable symlinks

The packages share sources through git symlinks, and on Windows git checks them out as plain text files unless symlink support is on. [CONTRIBUTING.md](CONTRIBUTING.md#windows-enable-symlinks) has the setup, for a new clone and for an existing one.

See [CONTRIBUTING.md](CONTRIBUTING.md) for the code of conduct, the checks to run before a pull request, and the commit conventions.

## Contributing

Contributions are welcome! Please read the [contributing guidelines](CONTRIBUTING.md) before submitting a pull request.

- [Good first issues](https://github.com/greydragon888/real-router/labels/good%20first%20issue) — great starting points for new contributors
- [Help wanted](https://github.com/greydragon888/real-router/labels/help%20wanted) — issues where community input is needed

## Changelog

The [changelog](https://github.com/greydragon888/real-router/releases) is regularly updated to reflect what's changed in each new release.

## Security

For details on supported versions and reporting security vulnerabilities, please refer to the [security policy](SECURITY.md).

## License

[MIT](LICENSE) © [Oleg Ivanov](https://github.com/greydragon888)
