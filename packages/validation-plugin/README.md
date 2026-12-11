# @real-router/validation-plugin

[![npm](https://img.shields.io/npm/v/@real-router/validation-plugin.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/validation-plugin)
[![npm downloads](https://img.shields.io/npm/dm/@real-router/validation-plugin.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/validation-plugin)
[![bundle size](https://deno.bundlejs.com/?q=@real-router/validation-plugin&treeshake=[*]&badge=detailed)](https://bundlejs.com/?q=@real-router/validation-plugin&treeshake=[*])
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square)](../../LICENSE)

> Runtime validation plugin for [Real-Router](https://github.com/greydragon888/real-router). Activates descriptive type errors and argument checks across all router operations.

## Installation

```bash
npm install @real-router/validation-plugin
```

**Peer dependency:** `@real-router/core`

## Quick Start

```typescript
import { createRouter } from "@real-router/core";
import { validationPlugin } from "@real-router/validation-plugin";

const router = createRouter(routes);

// Register before start()
router.usePlugin(validationPlugin());

await router.start("/");
```

## Documentation

The API reference lives on the wiki: [validation-plugin](https://github.com/greydragon888/real-router/wiki/validation-plugin).

| Topic | Wiki section |
| ----- | ------------ |
| This plugin beside `search-schema-plugin` | [Overview](https://github.com/greydragon888/real-router/wiki/validation-plugin#1-overview) |
| Setup, and leaving it out of production | [Installation and Setup](https://github.com/greydragon888/real-router/wiki/validation-plugin#2-installation-and-setup) |
| What each namespace checks | [What It Validates](https://github.com/greydragon888/real-router/wiki/validation-plugin#3-what-it-validates) |
| Message prefixes and error types | [Error Message Format](https://github.com/greydragon888/real-router/wiki/validation-plugin#4-error-message-format) |
| The pass that runs at registration | [Retrospective Validation](https://github.com/greydragon888/real-router/wiki/validation-plugin#5-retrospective-validation) |
| What core checks without this plugin | [Core Invariant Guards](https://github.com/greydragon888/real-router/wiki/validation-plugin#6-core-invariant-guards) |
| The dropped-query-key warning | [The mode gate's diagnostic](https://github.com/greydragon888/real-router/wiki/validation-plugin#6a-the-mode-gates-diagnostic) |
| The codec round-trip warning | [The codec round-trip diagnostic](https://github.com/greydragon888/real-router/wiki/validation-plugin#6b-the-codec-round-trip-diagnostic) |
| `validationPlugin()`, its two refusals, clones | [API](https://github.com/greydragon888/real-router/wiki/validation-plugin#7-api) |

## Related Packages

| Package                                                                                  | Description                                  |
| ---------------------------------------------------------------------------------------- | -------------------------------------------- |
| [@real-router/core](https://www.npmjs.com/package/@real-router/core)                     | Core router (required peer dependency)       |
| [@real-router/logger-plugin](https://www.npmjs.com/package/@real-router/logger-plugin)   | Development logging with transition tracking |
| [@real-router/browser-plugin](https://www.npmjs.com/package/@real-router/browser-plugin) | Browser History API integration              |

## Contributing

See [contributing guidelines](../../CONTRIBUTING.md) for development setup and PR process.

## License

[MIT](../../LICENSE) © [Oleg Ivanov](https://github.com/greydragon888)
