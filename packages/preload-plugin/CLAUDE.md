# @real-router/preload-plugin

> Trigger data preloading on navigation intent (hover, touch)

## Exports

| Export                   | Kind     | Description                                                  |
| ------------------------ | -------- | ------------------------------------------------------------ |
| `preloadPluginFactory`   | function | Plugin factory — pass to `router.usePlugin()`                |
| `PreloadPluginOptions`   | type     | Configuration options (`delay`, `networkAware`)              |
| `PreloadFn`              | type     | Compiled preload signature: `({ params, search }) => Promise<unknown>` (RFC-4 M2 / #1548) |
| `PreloadTarget`          | type     | `{ params, search }` — the two destination channels handed to a preload fn |
| `PreloadFnFactory`       | type     | Factory signature: `(router, getDependency) => PreloadFn`    |

## How It Works

1. Listens on `document` in capture phase for `mouseover`, `touchstart`, `touchmove`
2. On `mouseover`: finds the closest `<a href>` ancestor, debounces by `delay` ms
3. On `touchstart`: finds the anchor, starts a `TOUCH_PRELOAD_DELAY` (100ms) timer
4. On `touchmove`: cancels the touch timer if vertical scroll > `TOUCH_SCROLL_THRESHOLD` (10px)
5. On the `mouseover` / `touchstart` itself, before the timer: `router.urlToPath?.(anchor.href)` → `api.readPath(path)` → `api.getRouteConfig(name)?.preload`, a factory compiled via `factory(router, getDependency)` and cached by route name until the route leaves the tree or its `preload` changes (see "Preload function caching")
6. On timer fire: calls the compiled `preload({ params, search })` as fire-and-forget; errors silently caught (async rejection, synchronous throw, or non-Promise return)

Ghost mouse event suppression: touch devices fire a synthetic `mouseover` after `touchstart`. The plugin records the last touch target/timestamp and suppresses any `mouseover` from the same target within 2500ms.

## Options

| Option         | Type      | Default | Description                                                  |
| -------------- | --------- | ------- | ------------------------------------------------------------ |
| `delay`        | `number`  | `65`    | Hover debounce delay in ms before triggering preload         |
| `networkAware` | `boolean` | `true`  | Skip preload when `navigator.connection.saveData` or 2g/slow-2g |

## Module Structure

```
src/
├── types.ts      — PreloadPluginOptions interface
├── constants.ts  — defaultOptions, GHOST_EVENT_THRESHOLD, TOUCH_SCROLL_THRESHOLD, TOUCH_PRELOAD_DELAY
├── network.ts    — isSlowConnection() utility
├── plugin.ts     — PreloadPlugin class (event handlers, timer management, resolvePreload)
├── factory.ts    — preloadPluginFactory (SSR guard, options merge, instantiation)
└── index.ts      — Public exports + Route/Router module augmentation
```

## Gotchas

### Pre-resolved State cache + `router.getPreloadedState(href)` (#562)

When hover/touch resolves an anchor's URL, the resulting `State` is cached by `href` in a small bounded `Map` (limit 32, insertion-order eviction). Consumers can read it via `router.getPreloadedState(href)` with **single-use** (delete-on-read) semantics — once consumed, re-hover repopulates.

Intended consumer pattern: a custom `<FastLink>` wrapper reads the cached State on click and commits it via `getPluginApi(router).navigateToState(state, { replace: false })`, skipping the `forwardState` seam in `buildNavigateState`. Snapshot semantics (matches `memory-plugin` post-#561 and URL plugins post-#525): activation guards still run; interceptors do not.

The cache is also populated when a hovered route has no `preload` factory — the State is still useful for fast navigation. The 32-entry bound covers viewport-visible link counts; oldest evicted on overflow, re-hovering same `href` refreshes recency.

Cache cleared on `onStop` and `teardown` (via `#cleanup`), and also on **any structural tree mutation** (`add`/`update`/`remove`/`replace`/`clear`, and a root-path move, via the `TREE_CHANGED` subscription) — otherwise `getPreloadedState(href)` could hand a consumer a `State` built with stale resolution: a removed route that no longer exists, an `update` that changed `forwardTo`/`defaultParams`, an `add` that intercepts an already-cached href, or a root move that sends every route to a new URL. `navigateToState` would then commit the stale snapshot. The cache is href-keyed (not name-keyed) and has no lazy revalidation path (it is read externally), so it is cleared wholesale on any structural mutation and repopulates on the next hover (#805). The extension is removed in `teardown`.

### Fire-and-forget

`preload({ params, search })` is called without awaiting, through `#runPreload`. Return values and errors are discarded — and "errors" means every escape mode: a rejected promise, a **synchronous throw** before the promise is created, a **non-Promise return**, and a returned `then` that throws on its read or when called (`#runPreload` holds the call and the adoption of its return by core's `adoptThenable` in one `try/catch`; a thenable's promise gets a no-op rejection handler, and any other return is ignored — #3113). Without this, a misbehaving user `preload` fn would surface as an `uncaughtException` from the `setTimeout` callback with no user code in the stack (#806). The plugin is a transport layer only — it does not cache, deduplicate, or track preload status.

### Event delegation

All three listeners attach to `document` with `{ capture: true, passive: true }`. No per-anchor DOM manipulation required.

### URL-plugin dependency is duck-typed

`router.urlToPath` is added by the installed URL plugin — `@real-router/browser-plugin`, `@real-router/hash-plugin` or `@real-router/navigation-plugin`. It answers `undefined` for a URL the application does not print — another origin, a path outside `base`, under hash-plugin a URL whose fragment is no path — so such a link preloads nothing, and the route table is not asked about it. The preload plugin uses optional chaining (`router.urlToPath?.()`) so it degrades gracefully without a URL plugin — preloads simply never fire. A URL plugin that adds `matchUrl` and no `urlToPath`, a third-party one or an earlier release, leaves every link unread too, and `onStart` says so with one `warn`.

### A link that cannot be read (#3017)

`api.readPath` hands back what a callback of the link's route threw — `decodeParams`, `encodeParams`, `forwardTo`, an interceptor. The plugin preloads nothing and writes one `warn` per hover or touch, `The link "<href>" cannot be read, so it is not preloaded`, with the error. Nothing leaves the DOM listener, so there is no window error. `tests/functional/unreadable-link-3017.test.ts` owns the table.

### SSR safety

The factory function checks `typeof document === "undefined"` before instantiating `PreloadPlugin`. On the server it returns a plugin whose only member is a `teardown`, which takes the router out of the mark that refuses a second registration (#2974), so `router.usePlugin(preloadPluginFactory())` is safe in SSR contexts.

### Preload function caching

`#compiledPreloads` caches compiled preload functions by `state.name`. A `PreloadFnFactory(router, getDependency)` call that answers a function happens once per route name while its entry stays, and the function it answers is not read. **Config-change invalidation is lazy:** on the next hover/touch, `#resolvePreload` re-reads `getRouteConfig` and recompiles when the `factory` reference differs (so `update`/`replace` that swap the factory are picked up automatically). If the factory throws, or answers a thenable — an async function written in place of the factory, refused as core's `compileGuardFactory` refuses one, its promise consumed (#3113) — the result is not cached and the factory is retried on next hover/touch.

**Removed-route cleanup (TREE_CHANGED):** the plugin subscribes to `getRoutesApi(router).subscribeChanges()` and deletes `#compiledPreloads` entries for routes removed via `remove`/`replace`, and clears the whole map on `clear`. Without this, those entries would be unreachable dead memory until teardown (a link's reading never answers a removed route, so the lazy path can't reclaim them). `add`/`update` need no `#compiledPreloads` handling — lazy revalidation covers them. (The href-keyed `#stateCache` is different: it has no lazy path, so the same `TREE_CHANGED` handler clears it wholesale on **every** structural op — see the State-cache gotcha above, #805.)

### Module augmentation

`Route.preload`, `RouteConfigUpdate.preload` (`| null`), `Router.getPreloadSettings`, and `Router.getPreloadedState` are declared in `index.ts`. The `RouteConfigUpdate` augmentation makes `preload` patchable via `getRoutesApi(router).update(name, { preload })` (#797) — picked up lazily on the next hover/touch. Import the package to get autocomplete for route definitions, update patches, and both router methods. `getPreloadedState` is typed as optional — it is only present while the plugin is active.

## See Also

- [ARCHITECTURE.md](ARCHITECTURE.md) — Design decisions and data flow
- [packages/browser-plugin/CLAUDE.md](../browser-plugin/CLAUDE.md) — Provides `router.urlToPath`
- [Plugin Architecture](https://github.com/greydragon888/real-router/wiki/plugin-architecture) — How plugins integrate with the router
