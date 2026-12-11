# @real-router/search-schema-plugin

[![npm](https://img.shields.io/npm/v/@real-router/search-schema-plugin.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/search-schema-plugin)
[![npm downloads](https://img.shields.io/npm/dm/@real-router/search-schema-plugin.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/search-schema-plugin)
[![bundle size](https://deno.bundlejs.com/?q=@real-router/search-schema-plugin&treeshake=[*]&badge=detailed)](https://bundlejs.com/?q=@real-router/search-schema-plugin&treeshake=[*])
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square)](../../LICENSE)

> Validate and sanitize route search parameters at runtime using any [Standard Schema V1](https://github.com/standard-schema/standard-schema)-compatible library in [Real-Router](https://github.com/greydragon888/real-router).

## Installation

```bash
npm install @real-router/search-schema-plugin
```

**Peer dependency:** `@real-router/core`. The plugin depends on no schema library: install the [Standard Schema V1](https://github.com/standard-schema/standard-schema) library you use — Zod 3.24+, Valibot 1.0+, ArkType — separately.

## Quick Start

```typescript
import { createRouter } from "@real-router/core";
import { searchSchemaPlugin } from "@real-router/search-schema-plugin";
import { z } from "zod"; // any Standard Schema V1 library — Zod 3.24+, Valibot 1.0+, ArkType

const routes = [
  {
    name: "products",
    path: "/products?page&limit&sortBy",
    defaultSearch: { page: 1, limit: 20, sortBy: "price" },
    searchSchema: z.object({
      page: z.number().int().positive(),
      limit: z.number().int().min(1).max(100),
      sortBy: z.enum(["price", "name", "date"]),
    }),
  },
];

const router = createRouter(routes, {
  queryParams: { numberFormat: "auto" },
});
router.usePlugin(searchSchemaPlugin({ mode: "development" }));
```

## Documentation

The API reference lives on the wiki: [search-schema-plugin](https://github.com/greydragon888/real-router/wiki/search-schema-plugin).

| Topic | Wiki section |
| ----- | ------------ |
| Options and their validation | [Configuration Options](https://github.com/greydragon888/real-router/wiki/search-schema-plugin#4-configuration-options) |
| Zod, Valibot, ArkType | [Alternative Schema Libraries](https://github.com/greydragon888/real-router/wiki/search-schema-plugin#alternative-schema-libraries) |
| `searchSchemaPlugin()` and the exported types | [API](https://github.com/greydragon888/real-router/wiki/search-schema-plugin#5-api) |
| Validation on navigation, on a URL and in `buildPath()` | [Validation Pipeline](https://github.com/greydragon888/real-router/wiki/search-schema-plugin#7-validation-pipeline) |
| Aligning the schema with the `queryParams` formats | [Schema ↔ Format Coercion](https://github.com/greydragon888/real-router/wiki/search-schema-plugin#schema--format-coercion) |
| A rejected number or boolean is tried as text | [Numbers and booleans are tried as text](https://github.com/greydragon888/real-router/wiki/search-schema-plugin#numbers-and-booleans-are-tried-as-text) |
| Rejected params: the report, the repair, `onError` | [Error Recovery](https://github.com/greydragon888/real-router/wiki/search-schema-plugin#8-error-recovery) |
| Unknown params | [`strict` Mode](https://github.com/greydragon888/real-router/wiki/search-schema-plugin#9-strict-mode) |
| `defaultSearch` and its dev-time check | [`defaultSearch` Integration](https://github.com/greydragon888/real-router/wiki/search-schema-plugin#10-defaultsearch-integration), [Dev-Time Validation](https://github.com/greydragon888/real-router/wiki/search-schema-plugin#11-dev-time-validation) |
| Routes added or replaced at runtime | [Dynamic Routes](https://github.com/greydragon888/real-router/wiki/search-schema-plugin#12-dynamic-routes) |
| Order with `persistent-params-plugin` | [Interaction with Other Plugins](https://github.com/greydragon888/real-router/wiki/search-schema-plugin#13-interaction-with-other-plugins) |
| `searchSchema` on the `Route` type | [Module Augmentation](https://github.com/greydragon888/real-router/wiki/search-schema-plugin#15-module-augmentation) |

## Related Packages

| Package                                                                                                      | Description                                 |
| ------------------------------------------------------------------------------------------------------------ | ------------------------------------------- |
| [@real-router/core](https://www.npmjs.com/package/@real-router/core)                                         | Core router (required peer dependency)      |
| [@real-router/persistent-params-plugin](https://www.npmjs.com/package/@real-router/persistent-params-plugin) | Persist query parameters across navigations |
| [@real-router/validation-plugin](https://www.npmjs.com/package/@real-router/validation-plugin)               | Runtime argument validation for development |

## Contributing

See [contributing guidelines](../../CONTRIBUTING.md) for development setup and PR process.

## License

[MIT](../../LICENSE) © [Oleg Ivanov](https://github.com/greydragon888)
