# @real-router/logger-plugin

[![Mutation Score](https://img.shields.io/endpoint?style=flat-square&url=https%3A%2F%2Fbadge-api.stryker-mutator.io%2Fgithub.com%2Fgreydragon888%2Freal-router%2Fmaster%3Fmodule%3Dlogger-plugin)](https://dashboard.stryker-mutator.io/reports/github.com/greydragon888/real-router/master?module=logger-plugin)
[![npm](https://img.shields.io/npm/v/@real-router/logger-plugin.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/logger-plugin)
[![npm downloads](https://img.shields.io/npm/dm/@real-router/logger-plugin.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/logger-plugin)
[![bundle size](https://deno.bundlejs.com/?q=@real-router/logger-plugin&treeshake=[*]&badge=detailed)](https://bundlejs.com/?q=@real-router/logger-plugin&treeshake=[*])
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square)](../../LICENSE)

> Development logging plugin for [Real-Router](https://github.com/greydragon888/real-router). Transition timing, parameter diffs, Performance API marks, and log grouping.

## Installation

```bash
npm install @real-router/logger-plugin
```

**Peer dependency:** `@real-router/core`

## Quick Start

```typescript
import { createRouter } from "@real-router/core";
import { loggerPluginFactory } from "@real-router/logger-plugin";

const router = createRouter(routes);
router.usePlugin(loggerPluginFactory());
```

## Documentation

The API reference lives on the wiki: [logger-plugin](https://github.com/greydragon888/real-router/wiki/logger-plugin).

| Topic | Wiki section |
| ----- | ------------ |
| Options and log levels | [Configuration Options](https://github.com/greydragon888/real-router/wiki/logger-plugin#3-configuration-options) |
| What each hook logs and marks | [Lifecycle Hooks](https://github.com/greydragon888/real-router/wiki/logger-plugin#4-lifecycle-hooks) |
| Timing format, params diff, edge cases | [Behavior](https://github.com/greydragon888/real-router/wiki/logger-plugin#8-behavior) |
| Production use and limits | [Limitations and Known Issues](https://github.com/greydragon888/real-router/wiki/logger-plugin#9-limitations-and-known-issues) |
| Performance API marks and measures | [Performance Marks and Measures](https://github.com/greydragon888/real-router/wiki/logger-plugin#10-performance-marks-and-measures) |
| Examples with their console output | [Usage Examples](https://github.com/greydragon888/real-router/wiki/logger-plugin#11-usage-examples) |

## Related Packages

| Package | Description |
|---------|-------------|
| [@real-router/core](https://www.npmjs.com/package/@real-router/core) | Core router (required peer dependency) |
| [@real-router/browser-plugin](https://www.npmjs.com/package/@real-router/browser-plugin) | Browser History API integration |

## Contributing

See [contributing guidelines](../../CONTRIBUTING.md) for development setup and PR process.

## License

[MIT](../../LICENSE) © [Oleg Ivanov](https://github.com/greydragon888)
