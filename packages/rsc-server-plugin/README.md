# @real-router/rsc-server-plugin

[![npm](https://img.shields.io/npm/v/@real-router/rsc-server-plugin.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/rsc-server-plugin)
[![npm downloads](https://img.shields.io/npm/dm/@real-router/rsc-server-plugin.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/rsc-server-plugin)
[![bundle size](https://deno.bundlejs.com/?q=@real-router/rsc-server-plugin&treeshake=[*]&badge=detailed)](https://bundlejs.com/?q=@real-router/rsc-server-plugin&treeshake=[*])
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square)](../../LICENSE)

> Per-route `ReactNode` (RSC payload) loading for [Real-Router](https://github.com/greydragon888/real-router). Intercepts `start()` to load Server Components before Flight rendering. **Bundler-agnostic** — the plugin **never imports** a Flight renderer; the caller picks one of `@vitejs/plugin-rsc`, `react-server-dom-webpack`, `react-server-dom-turbopack` or `react-server-dom-parcel`.

## Installation

```bash
npm install @real-router/rsc-server-plugin
```

**Peer dependencies:** `@real-router/core`, `react` (>=19.0.0). No bundler dependency — the caller picks the Flight renderer.

## Quick Start

```typescript
import { createRouter } from "@real-router/core";
import { cloneRouter } from "@real-router/core/api";
import { serializeRouterState } from "@real-router/ssr-utils";
import { rscServerPluginFactory } from "@real-router/rsc-server-plugin";
import type { RscLoaderFactoryMap } from "@real-router/rsc-server-plugin";
import { renderToReadableStream } from "@vitejs/plugin-rsc/rsc";

const loaders: RscLoaderFactoryMap = {
  "users.profile": () => async ({ params }) => {
    const user = await fetchUser(params.id);
    return <UserProfile user={user} />;
  },
  home: () => () => <HomePage />,
};

const baseRouter = createRouter(routes, { defaultRoute: "home", allowNotFound: true });

// Per-request SSR
const router = cloneRouter(baseRouter, { db: requestDb });
router.usePlugin(rscServerPluginFactory(loaders));

const state = await router.start(req.url);

// 1) Pipe RSC Flight payload (the bundler-specific renderer is *yours*)
if (state.context.rsc) {
  const flightStream = renderToReadableStream(state.context.rsc);
  // … pipe to HTTP response or inline-inject into HTML
}

// 2) Serialize state for client hydration — strip "rsc" (not JSON-serializable)
const ssrState = serializeRouterState(state, { excludeContext: ["rsc"] });

router.dispose();
```

## Documentation

The API reference lives on the wiki: [rsc-server-plugin](https://github.com/greydragon888/real-router/wiki/rsc-server-plugin).

| Topic | Wiki section |
| ----- | ------------ |
| How it differs from `ssr-data-plugin` | [Why a sibling](https://github.com/greydragon888/real-router/wiki/rsc-server-plugin#2-why-a-sibling-of-ssr-data-plugin) |
| The loaders map, its entry forms and the factory | [Configuration](https://github.com/greydragon888/real-router/wiki/rsc-server-plugin#4-configuration) |
| The `ssr` modes of a route and `getSsrRscMode` | [Per-route SSR mode](https://github.com/greydragon888/real-router/wiki/rsc-server-plugin#4a-per-route-ssr-mode) |
| Keeping `state.context.rsc` out of the JSON | [Serialization](https://github.com/greydragon888/real-router/wiki/rsc-server-plugin#5-serialization) |
| Why the plugin publishes a `ReactNode` | [Why `ReactNode`](https://github.com/greydragon888/real-router/wiki/rsc-server-plugin#6-why-reactnode-not-flight-bytes) |
| Why it loads on `start()` and not on `navigate()` | [SSR-Only by Design](https://github.com/greydragon888/real-router/wiki/rsc-server-plugin#7-ssr-only-by-design) |
| Client-side revalidation with `invalidate()`, and a loader that rejects | [Revalidation](https://github.com/greydragon888/real-router/wiki/rsc-server-plugin#8-revalidation-with-invalidaterouter-rsc) |
| The loader's `signal` | [Cancellation-aware loaders](https://github.com/greydragon888/real-router/wiki/rsc-server-plugin#8a-cancellation-aware-loaders) |
| `rscActionPluginFactory` and what `getResult` may answer | [Server Actions](https://github.com/greydragon888/real-router/wiki/rsc-server-plugin#9-server-actions-with-rscactionpluginfactory) |
| `buildRscPayload` | [Wire-format helper](https://github.com/greydragon888/real-router/wiki/rsc-server-plugin#9a-buildrscpayloadstate-rootoverride--wire-format-helper) |
| `LoaderNotFound`, `LoaderRedirect`, `LoaderTimeout`, `withTimeout` | [Typed loader errors](https://github.com/greydragon888/real-router/wiki/rsc-server-plugin#10-typed-loader-errors-and-withtimeout) |
| The first client `start()` after `hydrateRouter`, and the navigation that completes hydration | [Post-hydration loader skip](https://github.com/greydragon888/real-router/wiki/rsc-server-plugin#11-post-hydration-loader-skip) |
| One router per request, and teardown | [Per-request Isolation](https://github.com/greydragon888/real-router/wiki/rsc-server-plugin#12-per-request-isolation) |
| Subscribers, serialization, one instance per router | [Gotchas](https://github.com/greydragon888/real-router/wiki/rsc-server-plugin#13-gotchas) |
| The `ssr-rsc` example | [End-to-end integration](https://github.com/greydragon888/real-router/wiki/rsc-server-plugin#14-end-to-end-integration) |
| Wiring a Vite RSC app: the two endpoints, Flight injection, Server Actions | [RSC Integration](https://github.com/greydragon888/real-router/wiki/RSC-Integration) |

## Related Packages

| Package                                                                                     | Description                                              |
| ------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| [@real-router/core](https://www.npmjs.com/package/@real-router/core)                        | Core router (required peer dependency)                   |
| [@real-router/ssr-data-plugin](https://www.npmjs.com/package/@real-router/ssr-data-plugin)  | Sibling plugin for plain JSON data (`state.context.data`) |
| [@real-router/react](https://www.npmjs.com/package/@real-router/react)                      | React bindings                                           |

## License

[MIT](../../LICENSE) © [Oleg Ivanov](https://github.com/greydragon888)
