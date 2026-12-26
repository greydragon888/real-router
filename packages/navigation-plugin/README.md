# @real-router/navigation-plugin

[![npm](https://img.shields.io/npm/v/@real-router/navigation-plugin.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/navigation-plugin)
[![npm downloads](https://img.shields.io/npm/dm/@real-router/navigation-plugin.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/navigation-plugin)
[![bundle size](https://deno.bundlejs.com/?q=@real-router/navigation-plugin&treeshake=[*]&badge=detailed)](https://bundlejs.com/?q=@real-router/navigation-plugin&treeshake=[*])
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square)](../../LICENSE)

> Navigation API integration for [Real-Router](https://github.com/greydragon888/real-router). Drop-in replacement for browser-plugin with route-level history access.

## Installation

```bash
npm install @real-router/navigation-plugin
```

**Peer dependency:** `@real-router/core`

## Quick Start

```typescript
import { createRouter } from "@real-router/core";
import { navigationPluginFactory } from "@real-router/navigation-plugin";

const router = createRouter([
  { name: "home", path: "/" },
  { name: "users", path: "/users/:id" },
]);

router.usePlugin(navigationPluginFactory());
await router.start(); // path inferred from browser location
```

## Documentation

The API reference lives on the wiki: [navigation-plugin](https://github.com/greydragon888/real-router/wiki/Navigation-Plugin).

| Topic | Wiki section |
| ----- | ------------ |
| Options and their validation | [Configuration Options](https://github.com/greydragon888/real-router/wiki/Navigation-Plugin#3-configuration-options) |
| What the Navigation API adds, browser support | [Why Navigation API?](https://github.com/greydragon888/real-router/wiki/Navigation-Plugin#4-why-navigation-api) · [Browser Support](https://github.com/greydragon888/real-router/wiki/Navigation-Plugin#10-browser-support) |
| `buildUrl`, `matchUrl`, `urlToPath`, `getLocation`, `holdAddress`, `replaceHistoryState` | [Router Extensions](https://github.com/greydragon888/real-router/wiki/Navigation-Plugin#6-router-extensions) |
| `peekBack`, `hasVisited`, `traverseToLast`, `canGoBack` and the rest | [Exclusive Extensions](https://github.com/greydragon888/real-router/wiki/Navigation-Plugin#exclusive-extensions-navigation-api-only) |
| URL fragments | [`state.context.url`](https://github.com/greydragon888/real-router/wiki/Navigation-Plugin#6a-state-context-statecontexturl) |
| Navigation type, direction, cross-document loads | [`state.context.navigation`](https://github.com/greydragon888/real-router/wiki/Navigation-Plugin#6b-state-context-statecontextnavigation) |
| The exported types and `PLUGIN_SYNC_INFO` | [Additional Exports](https://github.com/greydragon888/real-router/wiki/Navigation-Plugin#6c-additional-exports) |
| Falling back to browser-plugin | [Feature Detection](https://github.com/greydragon888/real-router/wiki/Navigation-Plugin#7-feature-detection) · [Migration from browser-plugin](https://github.com/greydragon888/real-router/wiki/Navigation-Plugin#11-migration-from-browser-plugin) |
| Links, forms, downloads the browser keeps | [Navigations the browser keeps](https://github.com/greydragon888/real-router/wiki/Navigation-Plugin#navigations-the-browser-keeps) |
| Refused navigations, scroll, focus, SSR, browser quirks | [Edge Cases](https://github.com/greydragon888/real-router/wiki/Navigation-Plugin#edge-cases) |
| `canDeactivate` on back/forward | [Form Protection](https://github.com/greydragon888/real-router/wiki/Navigation-Plugin#12-form-protection) |
| Examples | [Usage Examples](https://github.com/greydragon888/real-router/wiki/Navigation-Plugin#13-usage-examples) |
| URL fragments in full: encoding, reload, active state | [Hash Fragment Support](https://github.com/greydragon888/real-router/wiki/Hash) |

## Related Packages

| Package                                                                                  | Description                                    |
| ---------------------------------------------------------------------------------------- | ---------------------------------------------- |
| [@real-router/core](https://www.npmjs.com/package/@real-router/core)                     | Core router (required peer dependency)         |
| [@real-router/browser-plugin](https://www.npmjs.com/package/@real-router/browser-plugin) | History API fallback (broader browser support) |
| [@real-router/hash-plugin](https://www.npmjs.com/package/@real-router/hash-plugin)       | Hash-based routing (`#/path`)                  |
| [@real-router/react](https://www.npmjs.com/package/@real-router/react)                   | React integration                              |
| [@real-router/logger-plugin](https://www.npmjs.com/package/@real-router/logger-plugin)   | Development logging                            |

## Contributing

See [contributing guidelines](../../CONTRIBUTING.md) for development setup and PR process.

## License

[MIT](../../LICENSE) © [Oleg Ivanov](https://github.com/greydragon888)
