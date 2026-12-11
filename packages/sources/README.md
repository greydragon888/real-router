# @real-router/sources

[![npm](https://img.shields.io/npm/v/@real-router/sources.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/sources)
[![npm downloads](https://img.shields.io/npm/dm/@real-router/sources.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/sources)
[![bundle size](https://deno.bundlejs.com/?q=@real-router/sources&treeshake=[*]&badge=detailed)](https://bundlejs.com/?q=@real-router/sources&treeshake=[*])
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square)](../../LICENSE)

> Framework-agnostic subscription layer for [Real-Router](https://github.com/greydragon888/real-router) adapters. Reactive primitives compatible with `useSyncExternalStore`.

**This package is for adapter authors.** Every Real-Router framework adapter — React, Preact, Solid, Vue, Svelte and Angular — is built on it. An application reaches the router through its framework's adapter, not through this package; use it directly only when you write an adapter for another framework.

## Installation

```bash
npm install @real-router/sources
```

**Peer dependency:** `@real-router/core`

## Quick Start

```typescript
import { createRouter } from "@real-router/core";
import { createRouteSource } from "@real-router/sources";

const router = createRouter([
  { name: "home", path: "/" },
  { name: "users", path: "/users/:id" },
]);

await router.start("/");

const source = createRouteSource(router);
const unsubscribe = source.subscribe(() => {
  console.log("Route:", source.getSnapshot().route?.name);
});
```

## Documentation

The API reference lives on the wiki: [sources-package](https://github.com/greydragon888/real-router/wiki/sources-package).

| Topic | Wiki section |
| ----- | ------------ |
| Cached and non-cached factories | [Cached vs non-cached factories](https://github.com/greydragon888/real-router/wiki/sources-package#cached-vs-non-cached-factories) |
| Every factory, its snapshot and its cache | [API Reference](https://github.com/greydragon888/real-router/wiki/sources-package#api-reference) |
| A read before the first subscribe, lazy connection | [`createRouteSource(router)`](https://github.com/greydragon888/real-router/wiki/sources-package#createroutesourcerouter) |
| Active state of a route, its options and cache key | [`createActiveRouteSource`](https://github.com/greydragon888/real-router/wiki/sources-package#createactiveroutesourcerouter-routename-params-search-options) |
| Transitions in flight | [`getTransitionSource`](https://github.com/greydragon888/real-router/wiki/sources-package#createtransitionsourcerouter--gettransitionsourcerouter) |
| Navigation errors, priming, errors before the source exists | [`getErrorSource`](https://github.com/greydragon888/real-router/wiki/sources-package#createerrorsourcerouter--geterrorsourcerouter) |
| The `Link` fast path | [`createActiveNameSelector`](https://github.com/greydragon888/real-router/wiki/sources-package#createactivenameselectorrouter) |
| `useRouteEnter` / `useRouteExit` guards | [Navigation-window guards](https://github.com/greydragon888/real-router/wiki/sources-package#navigation-window-guards) |
| `subscribe`, `getSnapshot`, `destroy` and snapshot identity | [`RouterSource<T>` Interface](https://github.com/greydragon888/real-router/wiki/sources-package#routersourcet-interface) |
| Snapshot and option types | [Types](https://github.com/greydragon888/real-router/wiki/sources-package#types) |
| Binding a source to a framework | [Usage Examples](https://github.com/greydragon888/real-router/wiki/sources-package#usage-examples) |
| Writing an adapter: Link fast path, snapshot bridging | [sources-adapter-guide](https://github.com/greydragon888/real-router/wiki/sources-adapter-guide) |

## Related Packages

| Package                                                                | Description                                           |
| ---------------------------------------------------------------------- | ----------------------------------------------------- |
| [@real-router/core](https://www.npmjs.com/package/@real-router/core)   | Core router (required peer dependency)                |
| [@real-router/react](https://www.npmjs.com/package/@real-router/react) | React adapter — built on sources, like the other five |
| [@real-router/rx](https://www.npmjs.com/package/@real-router/rx)       | Observable API (`state$`, `events$`)                  |

## Contributing

See [contributing guidelines](../../CONTRIBUTING.md) for development setup and PR process.

## License

[MIT](../../LICENSE) © [Oleg Ivanov](https://github.com/greydragon888)
