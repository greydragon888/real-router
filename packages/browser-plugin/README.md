# @real-router/browser-plugin

[![npm](https://img.shields.io/npm/v/@real-router/browser-plugin.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/browser-plugin)
[![npm downloads](https://img.shields.io/npm/dm/@real-router/browser-plugin.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/browser-plugin)
[![bundle size](https://deno.bundlejs.com/?q=@real-router/browser-plugin&treeshake=[*]&badge=detailed)](https://bundlejs.com/?q=@real-router/browser-plugin&treeshake=[*])
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square)](../../LICENSE)

> Browser History API integration for [Real-Router](https://github.com/greydragon888/real-router). Synchronizes router state with browser URL and handles back/forward navigation.

> **Hash routing?** Use [`@real-router/hash-plugin`](https://www.npmjs.com/package/@real-router/hash-plugin) instead.

## Installation

```bash
npm install @real-router/browser-plugin
```

**Peer dependency:** `@real-router/core`

## Quick Start

```typescript
import { createRouter } from "@real-router/core";
import { browserPluginFactory } from "@real-router/browser-plugin";

const router = createRouter([
  { name: "home", path: "/" },
  { name: "users", path: "/users/:id" },
]);

router.usePlugin(browserPluginFactory());
await router.start(); // path inferred from browser location
```

## Documentation

The API reference lives on the wiki: [browser-plugin](https://github.com/greydragon888/real-router/wiki/browser-plugin).

| Topic | Wiki section |
| ----- | ------------ |
| Options and their validation | [Configuration Options](https://github.com/greydragon888/real-router/wiki/browser-plugin#3-configuration-options) |
| `buildUrl`, `matchUrl`, `urlToPath`, `getLocation`, `holdAddress`, `replaceHistoryState` and `start()` | [Router Interaction](https://github.com/greydragon888/real-router/wiki/browser-plugin#5-router-interaction) |
| Navigation source and direction | [`state.context.browser`](https://github.com/greydragon888/real-router/wiki/browser-plugin#5a-state-context-statecontextbrowser) |
| URL fragments | [`state.context.url`](https://github.com/greydragon888/real-router/wiki/browser-plugin#5b-state-context-statecontexturl) |
| `isState` and the exported types | [Additional Exports](https://github.com/greydragon888/real-router/wiki/browser-plugin#5c-additional-exports) |
| History writes and SSR | [Side Effects](https://github.com/greydragon888/real-router/wiki/browser-plugin#6-side-effects) |
| Back/forward, guards, unmatched URLs | [Behavior](https://github.com/greydragon888/real-router/wiki/browser-plugin#8-behavior) |
| Server configuration and other limits | [Limitations and Known Issues](https://github.com/greydragon888/real-router/wiki/browser-plugin#9-limitations-and-known-issues) |
| Examples | [Usage Examples](https://github.com/greydragon888/real-router/wiki/browser-plugin#10-usage-examples) |
| URL fragments in full: encoding, reload, active state | [Hash Fragment Support](https://github.com/greydragon888/real-router/wiki/Hash) |

## Related Packages

| Package                                                                                | Description                            |
| -------------------------------------------------------------------------------------- | -------------------------------------- |
| [@real-router/core](https://www.npmjs.com/package/@real-router/core)                   | Core router (required peer dependency) |
| [@real-router/hash-plugin](https://www.npmjs.com/package/@real-router/hash-plugin)     | Hash-based routing (`#/path`)          |
| [@real-router/react](https://www.npmjs.com/package/@real-router/react)                 | React integration                      |
| [@real-router/logger-plugin](https://www.npmjs.com/package/@real-router/logger-plugin) | Development logging                    |

## Contributing

See [contributing guidelines](../../CONTRIBUTING.md) for development setup and PR process.

## License

[MIT](../../LICENSE) © [Oleg Ivanov](https://github.com/greydragon888)
