# @real-router/hash-plugin

[![npm](https://img.shields.io/npm/v/@real-router/hash-plugin.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/hash-plugin)
[![npm downloads](https://img.shields.io/npm/dm/@real-router/hash-plugin.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/hash-plugin)
[![bundle size](https://deno.bundlejs.com/?q=@real-router/hash-plugin&treeshake=[*]&badge=detailed)](https://bundlejs.com/?q=@real-router/hash-plugin&treeshake=[*])
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square)](../../LICENSE)

> Hash-based routing plugin for [Real-Router](https://github.com/greydragon888/real-router). Uses URL hash fragment (`#/path`) for navigation — no server configuration needed.

Works on static hosting (GitHub Pages, S3, Netlify) without redirect rules. Tradeoff: URLs include `#` (`example.com/#/users` vs `example.com/users`).

> **Looking for clean URLs?** Use [`@real-router/browser-plugin`](https://www.npmjs.com/package/@real-router/browser-plugin) (History API).

## Installation

```bash
npm install @real-router/hash-plugin
```

**Peer dependency:** `@real-router/core`

## Quick Start

```typescript
import { createRouter } from "@real-router/core";
import { hashPluginFactory } from "@real-router/hash-plugin";

const router = createRouter([
  { name: "home", path: "/" },
  { name: "users", path: "/users/:id" },
]);

router.usePlugin(hashPluginFactory());
await router.start(); // reads hash from browser location
```

## Documentation

The API reference lives on the wiki: [hash-plugin](https://github.com/greydragon888/real-router/wiki/hash-plugin).

| Topic | Wiki section |
| ----- | ------------ |
| Options and their validation | [Configuration Options](https://github.com/greydragon888/real-router/wiki/hash-plugin#3-configuration-options) |
| `buildUrl`, `matchUrl`, `urlToPath`, `getLocation`, `holdAddress`, `replaceHistoryState` and `start()` | [Router Interaction](https://github.com/greydragon888/real-router/wiki/hash-plugin#5-router-interaction) |
| `isState` and the exported types | [Additional Exports](https://github.com/greydragon888/real-router/wiki/hash-plugin#5a-additional-exports) |
| History writes and SSR | [Side Effects](https://github.com/greydragon888/real-router/wiki/hash-plugin#6-side-effects) |
| Back/forward, guards, unmatched URLs, query precedence | [Behavior](https://github.com/greydragon888/real-router/wiki/hash-plugin#8-behavior) |
| URL fragments and other limits | [Limitations and Known Issues](https://github.com/greydragon888/real-router/wiki/hash-plugin#9-limitations-and-known-issues) |
| Examples | [Usage Examples](https://github.com/greydragon888/real-router/wiki/hash-plugin#10-usage-examples) |
| URL fragments under the other URL plugins | [Hash Fragment Support](https://github.com/greydragon888/real-router/wiki/Hash) |

## Related Packages

| Package                                                                                  | Description                            |
| ---------------------------------------------------------------------------------------- | -------------------------------------- |
| [@real-router/core](https://www.npmjs.com/package/@real-router/core)                     | Core router (required peer dependency) |
| [@real-router/browser-plugin](https://www.npmjs.com/package/@real-router/browser-plugin) | History API routing (clean URLs)       |
| [@real-router/react](https://www.npmjs.com/package/@real-router/react)                   | React integration                      |

## Contributing

See [contributing guidelines](../../CONTRIBUTING.md) for development setup and PR process.

## License

[MIT](../../LICENSE) © [Oleg Ivanov](https://github.com/greydragon888)
