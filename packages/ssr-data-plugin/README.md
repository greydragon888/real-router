# @real-router/ssr-data-plugin

[![npm](https://img.shields.io/npm/v/@real-router/ssr-data-plugin.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/ssr-data-plugin)
[![npm downloads](https://img.shields.io/npm/dm/@real-router/ssr-data-plugin.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/ssr-data-plugin)
[![bundle size](https://deno.bundlejs.com/?q=@real-router/ssr-data-plugin&treeshake=[*]&badge=detailed)](https://bundlejs.com/?q=@real-router/ssr-data-plugin&treeshake=[*])
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square)](../../LICENSE)

> Per-route data loading for SSR with [Real-Router](https://github.com/greydragon888/real-router). Intercepts `start()` to load data before server rendering.

## Installation

```bash
npm install @real-router/ssr-data-plugin
```

**Peer dependencies:** `@real-router/core`

## Quick Start

```typescript
import { createRouter } from "@real-router/core";
import { cloneRouter } from "@real-router/core/api";
import { ssrDataPluginFactory } from "@real-router/ssr-data-plugin";
import type { DataLoaderFactoryMap } from "@real-router/ssr-data-plugin";
import { routes } from "./routes"; // your app's route tree

const loaders: DataLoaderFactoryMap = {
  "users.profile": () => async ({ params }) => fetchUser(params.id),
  "users.list": () => async () => fetchUsers(),
};

// Base router — created once at module load
const baseRouter = createRouter(routes, { defaultRoute: "home", allowNotFound: true });

// Per-request SSR
const router = cloneRouter(baseRouter, { isAuthenticated: true });
router.usePlugin(ssrDataPluginFactory(loaders));

const state = await router.start(url);
const data = state.context.data; // data loaded by matching loader

const html = renderToString(<App />);
router.dispose();
```

## Documentation

The API reference lives on the wiki: [ssr-data-plugin](https://github.com/greydragon888/real-router/wiki/ssr-data-plugin).

| Topic | Wiki section |
| ----- | ------------ |
| The loaders map, its entry forms and the factory | [Configuration](https://github.com/greydragon888/real-router/wiki/ssr-data-plugin#3-configuration) |
| The `ssr` modes of a route and `getSsrDataMode` | [Per-route SSR mode](https://github.com/greydragon888/real-router/wiki/ssr-data-plugin#3a-per-route-ssr-mode) |
| What the plugin refuses, and when | [Validation](https://github.com/greydragon888/real-router/wiki/ssr-data-plugin#validation) |
| The `state.context` namespaces it writes | [State Context](https://github.com/greydragon888/real-router/wiki/ssr-data-plugin#state-context-statecontextdata) |
| One router per request, from `cloneRouter` to `dispose` | [SSR Usage Pattern](https://github.com/greydragon888/real-router/wiki/ssr-data-plugin#6-ssr-usage-pattern) |
| Why it loads on `start()` and not on `navigate()` | [SSR-Only Design](https://github.com/greydragon888/real-router/wiki/ssr-data-plugin#7-ssr-only-design-with-explicit-csr-revalidation-channel) |
| Client-side revalidation with `invalidate()`, and a loader that rejects | [Revalidation](https://github.com/greydragon888/real-router/wiki/ssr-data-plugin#8-revalidation-with-invalidaterouter-data) |
| The loader's `signal` | [Cancellation-aware loaders](https://github.com/greydragon888/real-router/wiki/ssr-data-plugin#8a-cancellation-aware-loaders) |
| `LoaderNotFound`, `LoaderRedirect`, `LoaderTimeout`, `withTimeout` | [Typed loader errors](https://github.com/greydragon888/real-router/wiki/ssr-data-plugin#9-typed-loader-errors-and-withtimeout) |
| The first client `start()` after `hydrateRouter`, and the navigation that completes hydration | [Post-hydration loader skip](https://github.com/greydragon888/real-router/wiki/ssr-data-plugin#10-post-hydration-loader-skip) |
| A loader that throws, a guard that blocks | [Error Handling](https://github.com/greydragon888/real-router/wiki/ssr-data-plugin#12-error-handling) |
| `defer()`, `injectDeferredScripts` and the adapters' `useDeferred` | [defer](https://github.com/greydragon888/real-router/wiki/ssr-data-plugin#14-defer-critical-deferred---critical--streamed-split) |
| Running beside `rsc-server-plugin` | [Composition](https://github.com/greydragon888/real-router/wiki/ssr-data-plugin#15-composition-with-real-routerrsc-server-plugin) |
| Streaming a React page with `defer()`, end to end | [Streaming SSR](https://github.com/greydragon888/real-router/wiki/Streaming-SSR) |
| Shipping `state.context.data` to the client | [SSR Hydration](https://github.com/greydragon888/real-router/wiki/SSR-Hydration) |

## Related Packages

| Package                                                                                          | Description                                                                                  |
| ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| [@real-router/core](https://www.npmjs.com/package/@real-router/core)                             | Core router (required peer dependency)                                                       |
| [@real-router/rsc-server-plugin](https://www.npmjs.com/package/@real-router/rsc-server-plugin)   | Sibling plugin — same `start()` interceptor pattern but for `ReactNode` (RSC payload). Runs side-by-side on the same router with distinct namespaces (`data` vs `rsc`). |
| [@real-router/browser-plugin](https://www.npmjs.com/package/@real-router/browser-plugin)         | Browser History API integration                                                              |
| [@real-router/react](https://www.npmjs.com/package/@real-router/react)                           | React bindings                                                                               |

## License

[MIT](../../LICENSE) © [Oleg Ivanov](https://github.com/greydragon888)
