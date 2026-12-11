# @real-router/memory-plugin

[![npm](https://img.shields.io/npm/v/@real-router/memory-plugin.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/memory-plugin)
[![npm downloads](https://img.shields.io/npm/dm/@real-router/memory-plugin.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/memory-plugin)
[![bundle size](https://deno.bundlejs.com/?q=@real-router/memory-plugin&treeshake=[*]&badge=detailed)](https://bundlejs.com/?q=@real-router/memory-plugin&treeshake=[*])
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square)](../../LICENSE)

> In-memory history stack for [Real-Router](https://github.com/greydragon888/real-router). Back/forward/go navigation without browser History API.

## Installation

```bash
npm install @real-router/memory-plugin
```

**Peer dependency:** `@real-router/core`

## Quick Start

```typescript
import { createRouter } from "@real-router/core";
import { memoryPluginFactory } from "@real-router/memory-plugin";

const router = createRouter([
  { name: "home", path: "/" },
  { name: "users", path: "/users/:id" },
]);

router.usePlugin(memoryPluginFactory());
await router.start("/");

await router.navigate("users", { id: "1" });
await router.navigate("users", { id: "2" });

// Fire-and-forget: each call schedules a navigation and returns immediately.
// Subscribe to state changes to detect completion.
router.back(); // navigate to users/1
router.forward(); // navigate to users/2
router.go(-2); // navigate to home
```

## Documentation

The API reference lives on the wiki: [memory-plugin](https://github.com/greydragon888/real-router/wiki/memory-plugin).

| Topic | Wiki section |
| ----- | ------------ |
| `maxHistoryLength` and its validation | [Configuration Options](https://github.com/greydragon888/real-router/wiki/memory-plugin#3-configuration-options) |
| `back()`, `forward()`, `go()`, `canGoBack()`, `canGoForward()` | [Router Extensions](https://github.com/greydragon888/real-router/wiki/memory-plugin#5-router-extensions) |
| Guards that block a back or forward step | [Guard Interaction](https://github.com/greydragon888/real-router/wiki/memory-plugin#guard-interaction) |
| Push, replace, forward truncation, trimming | [History Management](https://github.com/greydragon888/real-router/wiki/memory-plugin#6-history-management) |
| React Native, testing and benchmark setups | [Usage Examples](https://github.com/greydragon888/real-router/wiki/memory-plugin#7-usage-examples) |
| `state.context.memory` | [State Context](https://github.com/greydragon888/real-router/wiki/memory-plugin#7a-state-context-statecontextmemory) |
| Memory, browser and hash plugins side by side | [Comparison with Other Plugins](https://github.com/greydragon888/real-router/wiki/memory-plugin#8-comparison-with-other-plugins) |

## Related Packages

| Package                                                                                  | Description                            |
| ---------------------------------------------------------------------------------------- | -------------------------------------- |
| [@real-router/core](https://www.npmjs.com/package/@real-router/core)                     | Core router (required peer dependency) |
| [@real-router/browser-plugin](https://www.npmjs.com/package/@real-router/browser-plugin) | Browser History API integration        |
| [@real-router/hash-plugin](https://www.npmjs.com/package/@real-router/hash-plugin)       | Hash-based routing (`#/path`)          |

## Contributing

See [contributing guidelines](../../CONTRIBUTING.md) for development setup and PR process.

## License

[MIT](../../LICENSE) © [Oleg Ivanov](https://github.com/greydragon888)
