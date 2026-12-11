# @real-router/lifecycle-plugin

[![npm](https://img.shields.io/npm/v/@real-router/lifecycle-plugin.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/lifecycle-plugin)
[![npm downloads](https://img.shields.io/npm/dm/@real-router/lifecycle-plugin.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/lifecycle-plugin)
[![bundle size](https://deno.bundlejs.com/?q=@real-router/lifecycle-plugin&treeshake=[*]&badge=detailed)](https://bundlejs.com/?q=@real-router/lifecycle-plugin&treeshake=[*])
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square)](../../LICENSE)

> Route-level lifecycle hooks for [Real-Router](https://github.com/greydragon888/real-router). Add `onNavigate`, `onEnter`, `onStay`, `onLeave` callbacks directly to route definitions.

## Installation

```bash
npm install @real-router/lifecycle-plugin
```

**Peer dependency:** `@real-router/core`

## Quick Start

```typescript
import { createRouter } from "@real-router/core";
import { lifecyclePluginFactory } from "@real-router/lifecycle-plugin";
import type { Route } from "@real-router/core";

const routes: Route[] = [
  {
    name: "catalog",
    path: "/catalog?q&sort&dir",
    // Fires on entry AND on param-change — recommended default. The signal
    // aborts this load when the next navigation commits; returned, its
    // failure reaches the router's logger.
    onNavigate: () => (toState, _fromState, signal) => {
      return loadServices(toState.search, { signal });
    },
  },
];

const router = createRouter(routes);
router.usePlugin(lifecyclePluginFactory());

await router.start("/catalog");
```

## Documentation

The API reference lives on the wiki: [lifecycle-plugin](https://github.com/greydragon888/real-router/wiki/lifecycle-plugin).

| Topic | Wiki section |
| ----- | ------------ |
| The hook types, dependency injection, how a hook is cached | [Configuration](https://github.com/greydragon888/real-router/wiki/lifecycle-plugin#3-configuration) |
| When each hook fires, and when its `signal` aborts | [Lifecycle Hooks](https://github.com/greydragon888/real-router/wiki/lifecycle-plugin#4-lifecycle-hooks) |
| The order of the hooks in a commit | [Execution Order](https://github.com/greydragon888/real-router/wiki/lifecycle-plugin#execution-order) |
| Cancelling a superseded load | [Cancelling work: `signal`](https://github.com/greydragon888/real-router/wiki/lifecycle-plugin#cancelling-work-signal) |
| Which hook for which work | [Which hook for which work](https://github.com/greydragon888/real-router/wiki/lifecycle-plugin#which-hook-for-which-work) |
| A failing hook or load and the router's logger | [Error Handling](https://github.com/greydragon888/real-router/wiki/lifecycle-plugin#error-handling) |
| Parent segments, redirects | [Behavior](https://github.com/greydragon888/real-router/wiki/lifecycle-plugin#6-behavior) |
| `onLeave` for a route removed or replaced | [Cleanup](https://github.com/greydragon888/real-router/wiki/lifecycle-plugin#cleanup) |
| Order with URL plugins | [Registration Order](https://github.com/greydragon888/real-router/wiki/lifecycle-plugin#registration-order) |
| Examples | [Usage Examples](https://github.com/greydragon888/real-router/wiki/lifecycle-plugin#8-usage-examples) |
| Loading on the server, one registration for both entries | [Server-Side Rendering](https://github.com/greydragon888/real-router/wiki/lifecycle-plugin#9-server-side-rendering) |
| Hooks that load into a store, on the server too | [Data Loading](https://github.com/greydragon888/real-router/wiki/Data-Loading) |

## Related Packages

| Package                                                                                  | Description                            |
| ---------------------------------------------------------------------------------------- | -------------------------------------- |
| [@real-router/core](https://www.npmjs.com/package/@real-router/core)                     | Core router (required peer dependency) |
| [@real-router/browser-plugin](https://www.npmjs.com/package/@real-router/browser-plugin) | Browser History API integration        |
| [@real-router/logger-plugin](https://www.npmjs.com/package/@real-router/logger-plugin)   | Development logging                    |

## License

[MIT](../../LICENSE) © [Oleg Ivanov](https://github.com/greydragon888)
