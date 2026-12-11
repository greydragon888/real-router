# @real-router/persistent-params-plugin

[![npm](https://img.shields.io/npm/v/@real-router/persistent-params-plugin.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/persistent-params-plugin)
[![npm downloads](https://img.shields.io/npm/dm/@real-router/persistent-params-plugin.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/persistent-params-plugin)
[![bundle size](https://deno.bundlejs.com/?q=@real-router/persistent-params-plugin&treeshake=[*]&badge=detailed)](https://bundlejs.com/?q=@real-router/persistent-params-plugin&treeshake=[*])
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square)](../../LICENSE)

> Automatically persist query parameters across all navigation transitions in [Real-Router](https://github.com/greydragon888/real-router).

## Installation

```bash
npm install @real-router/persistent-params-plugin
```

**Peer dependency:** `@real-router/core`

## Quick Start

```typescript
import { createRouter } from "@real-router/core";
import { persistentParamsPluginFactory } from "@real-router/persistent-params-plugin";

const router = createRouter(routes);

// lang and theme start unset; a navigation that carries one stores it
router.usePlugin(persistentParamsPluginFactory(["lang", "theme"]));

// or, with defaults — one registration per router:
// router.usePlugin(persistentParamsPluginFactory({ lang: "en", theme: "light" }));
```

## Documentation

The API reference lives on the wiki: [persistent-params-plugin](https://github.com/greydragon888/real-router/wiki/persistent-params-plugin).

| Topic | Wiki section |
| ----- | ------------ |
| The config and the values the plugin stores | [Configuration Options](https://github.com/greydragon888/real-router/wiki/persistent-params-plugin#3-configuration-options) |
| When a value is stored and when it is cleared | [Lifecycle Hooks](https://github.com/greydragon888/real-router/wiki/persistent-params-plugin#4-lifecycle-hooks) |
| The `forwardState` interceptor and `rootPath` | [Router Interaction](https://github.com/greydragon888/real-router/wiki/persistent-params-plugin#5-router-interaction) |
| `state.context.persistentParams` | [State Context](https://github.com/greydragon888/real-router/wiki/persistent-params-plugin#5a-state-context-statecontextpersistentparams) |
| Order with `search-schema-plugin` and the URL plugins | [Integration with Other Plugins](https://github.com/greydragon888/real-router/wiki/persistent-params-plugin#7-integration-with-other-plugins) |
| Edge cases and guarantees | [Behavior](https://github.com/greydragon888/real-router/wiki/persistent-params-plugin#8-behavior) |
| Limitations | [Limitations and Known Issues](https://github.com/greydragon888/real-router/wiki/persistent-params-plugin#9-limitations-and-known-issues) |
| Removal, Back/Forward, not-found routes, examples | [Usage Examples](https://github.com/greydragon888/real-router/wiki/persistent-params-plugin#10-usage-examples) |

## Related Packages

| Package | Description |
|---------|-------------|
| [@real-router/core](https://www.npmjs.com/package/@real-router/core) | Core router (required peer dependency) |
| [@real-router/browser-plugin](https://www.npmjs.com/package/@real-router/browser-plugin) | Browser History API integration |

## Contributing

See [contributing guidelines](../../CONTRIBUTING.md) for development setup and PR process.

## License

[MIT](../../LICENSE) © [Oleg Ivanov](https://github.com/greydragon888)
