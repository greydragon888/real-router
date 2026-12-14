# @real-router/ssr-utils

[![npm](https://img.shields.io/npm/v/@real-router/ssr-utils.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/ssr-utils)
[![npm downloads](https://img.shields.io/npm/dm/@real-router/ssr-utils.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/ssr-utils)
[![bundle size](https://deno.bundlejs.com/?q=@real-router/ssr-utils&treeshake=[*]&badge=detailed)](https://bundlejs.com/?q=@real-router/ssr-utils&treeshake=[*])
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square)](../../LICENSE)

> Router-level SSR/SSG/hydration helpers for [Real-Router](https://github.com/greydragon888/real-router). Serialize state for transport, hydrate on the client, enumerate static paths, isolate per-request router clones, and give loaders typed errors and a deadline.

## Installation

```bash
npm install @real-router/ssr-utils
```

Requires `@real-router/core` as a peer dependency.

## Quick Start

```typescript
// Server
import { serializeRouterState } from "@real-router/ssr-utils";

const state = await router.start(req.url);
const html = `<script>window.__SSR_STATE__=${serializeRouterState(state)}</script>`;

// Client
import { hydrateRouter } from "@real-router/ssr-utils";

await hydrateRouter(router, window.__SSR_STATE__);
// Every adapter calls router.completeHydration() after its first render;
// without an adapter, call it once the page is on screen.
```

## Documentation

The API reference lives on the wiki: [ssr-utils](https://github.com/greydragon888/real-router/wiki/ssr-utils).

| Topic | Wiki section |
| ----- | ------------ |
| XSS-safe JSON for an inline `<script>` | [`serializeState`](https://github.com/greydragon888/real-router/wiki/ssr-utils#serializestatedata-options) |
| Serializing a `State`, `excludeContext`, a custom serializer | [`serializeRouterState`](https://github.com/greydragon888/real-router/wiki/ssr-utils#serializerouterstatestate-options) |
| Starting the client from the server's state, an async `deserialize` | [`hydrateRouter`](https://github.com/greydragon888/real-router/wiki/ssr-utils#hydraterouterrouter-source-options) |
| Moving to the state the address shows, after the first render | [`router.completeHydration()`](https://github.com/greydragon888/real-router/wiki/ssr-utils#routercompletehydration) |
| Reading the hydration payload from a plugin | [`getHydrationState`](https://github.com/greydragon888/real-router/wiki/ssr-utils#gethydrationstaterouter) |
| The URLs to pre-render, and what makes it throw | [`getStaticPaths`](https://github.com/greydragon888/real-router/wiki/ssr-utils#getstaticpathsrouter-entries) |
| A router per request, stopped when the request closes | [`createRequestScope`](https://github.com/greydragon888/real-router/wiki/ssr-utils#createrequestscoperequest-base-deps) |
| `LoaderNotFound`, `LoaderRedirect`, `LoaderTimeout`, `withTimeout` | [Loader errors](https://github.com/greydragon888/real-router/wiki/ssr-utils#loader-errors-and-withtimeoutroutename-ms-loader-options) |
| Keeping what arrived when a deadline passes | [Render what arrived](https://github.com/greydragon888/real-router/wiki/ssr-utils#render-what-arrived-instead-of-answering-504) |
| `SerializedRouterState`, `HydrationMark`, `RequestScope`, `RequestLike` | [Types](https://github.com/greydragon888/real-router/wiki/ssr-utils#types) |
| A full SSR round trip, an SSG build step | [Usage Examples](https://github.com/greydragon888/real-router/wiki/ssr-utils#usage-examples) |
| The hydration lifecycle and its traps | [SSR Hydration](https://github.com/greydragon888/real-router/wiki/SSR-Hydration) |
| The request's signal, the deadline and the loaders | [SSR Cancellation](https://github.com/greydragon888/real-router/wiki/SSR-Cancellation) |

## Related Packages

| Package                                                                                        | Description                                                     |
| ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| [@real-router/core](https://www.npmjs.com/package/@real-router/core)                           | Core router                                                     |
| [@real-router/ssr-data-plugin](https://www.npmjs.com/package/@real-router/ssr-data-plugin)     | Per-route data loading — composes with the hydration scratchpad |
| [@real-router/rsc-server-plugin](https://www.npmjs.com/package/@real-router/rsc-server-plugin) | Per-route `ReactNode` (RSC) loading — same composition          |

## Contributing

See [contributing guidelines](../../CONTRIBUTING.md) for development setup and PR process.

## License

[MIT](../../LICENSE) © [Oleg Ivanov](https://github.com/greydragon888)
