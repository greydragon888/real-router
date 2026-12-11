# @real-router/preload-plugin

[![npm](https://img.shields.io/npm/v/@real-router/preload-plugin.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/preload-plugin)
[![npm downloads](https://img.shields.io/npm/dm/@real-router/preload-plugin.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/preload-plugin)
[![bundle size](https://deno.bundlejs.com/?q=@real-router/preload-plugin&treeshake=[*]&badge=detailed)](https://bundlejs.com/?q=@real-router/preload-plugin&treeshake=[*])
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square)](../../LICENSE)

> Preload on navigation intent for [Real-Router](https://github.com/greydragon888/real-router). Trigger data preloading when users hover over or touch links — before they click.

## Installation

```bash
npm install @real-router/preload-plugin
```

**Peer dependency:** `@real-router/core`

**Needs a URL plugin:** `@real-router/browser-plugin`, `@real-router/hash-plugin` or `@real-router/navigation-plugin`. The plugin resolves a link's URL with the `router.matchUrl` that plugin adds.

## Quick Start

```typescript
import { createRouter } from "@real-router/core";
import { browserPluginFactory } from "@real-router/browser-plugin";
import { preloadPluginFactory } from "@real-router/preload-plugin";
import type { Route } from "@real-router/core";

const routes: Route[] = [
  {
    name: "users",
    path: "/users",
    children: [
      {
        name: "profile",
        path: "/:id",
        preload:
          () =>
          async ({ params }) => {
            await queryClient.prefetchQuery({
              queryKey: ["user", params.id],
              queryFn: () => fetchUser(params.id),
            });
          },
      },
    ],
  },
  {
    name: "products",
    path: "/products",
    children: [
      {
        name: "detail",
        path: "/:slug",
        preload:
          () =>
          async ({ params }) => {
            await productStore.prefetch(params.slug);
          },
      },
    ],
  },
];

const router = createRouter(routes);
router.usePlugin(browserPluginFactory(), preloadPluginFactory());

await router.start();
```

## Documentation

The API reference lives on the wiki: [preload-plugin](https://github.com/greydragon888/real-router/wiki/preload-plugin).

| Topic | Wiki section |
| ----- | ------------ |
| Setup and the URL plugin it needs | [Installation and Setup](https://github.com/greydragon888/real-router/wiki/preload-plugin#2-installation-and-setup) |
| Options, types and `preload` as a factory | [Configuration](https://github.com/greydragon888/real-router/wiki/preload-plugin#3-configuration) |
| `getPreloadSettings`, `getPreloadedState`, route resolution | [Router Interaction](https://github.com/greydragon888/real-router/wiki/preload-plugin#5-router-interaction) |
| Hover, touch, network awareness, per-link opt-out, edge cases | [Behavior](https://github.com/greydragon888/real-router/wiki/preload-plugin#6-behavior) |
| Order with other plugins | [Integration with Other Plugins](https://github.com/greydragon888/real-router/wiki/preload-plugin#7-integration-with-other-plugins) |
| TanStack Query, stores, several preloads at once | [Usage Examples](https://github.com/greydragon888/real-router/wiki/preload-plugin#8-usage-examples) |
| A faster click from the hovered state | [Recipe: Pre-resolved State](https://github.com/greydragon888/real-router/wiki/preload-plugin#9-recipe-pre-resolved-state-for-faster-click--commit) |

## Related Packages

| Package                                                                                      | Description                            |
| -------------------------------------------------------------------------------------------- | -------------------------------------- |
| [@real-router/core](https://www.npmjs.com/package/@real-router/core)                         | Core router (required peer dependency) |
| [@real-router/browser-plugin](https://www.npmjs.com/package/@real-router/browser-plugin)     | One of the URL plugins that provide `matchUrl` |
| [@real-router/lifecycle-plugin](https://www.npmjs.com/package/@real-router/lifecycle-plugin) | Route-level lifecycle hooks            |

## Contributing

See [contributing guidelines](../../CONTRIBUTING.md) for development setup and PR process.

## License

[MIT](../../LICENSE) © [Oleg Ivanov](https://github.com/greydragon888)
