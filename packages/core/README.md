# @real-router/core

[![Mutation Score](https://img.shields.io/endpoint?style=flat-square&url=https%3A%2F%2Fbadge-api.stryker-mutator.io%2Fgithub.com%2Fgreydragon888%2Freal-router%2Fmaster%3Fmodule%3Dcore)](https://dashboard.stryker-mutator.io/reports/github.com/greydragon888/real-router/master?module=core)
[![npm](https://img.shields.io/npm/v/@real-router/core.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/core)
[![npm downloads](https://img.shields.io/npm/dm/@real-router/core.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/core)
[![bundle size](https://deno.bundlejs.com/?q=@real-router/core&treeshake=[{createRouter}]&badge=detailed)](https://bundlejs.com/?q=@real-router/core&treeshake=[{createRouter}])
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square)](../../LICENSE)

> Simple, powerful, view-agnostic, modular and extensible router for JavaScript applications.

This is the core package of the [Real-Router](https://github.com/greydragon888/real-router) monorepo. It provides the router implementation, lifecycle management, navigation pipeline, and tree-shakeable standalone API modules.

## Installation

```bash
npm install @real-router/core @real-router/browser-plugin
```

## Quick Start

```typescript
import { createRouter } from "@real-router/core";
import { browserPluginFactory } from "@real-router/browser-plugin";

const routes = [
  { name: "home", path: "/" },
  {
    name: "users",
    path: "/users",
    children: [{ name: "profile", path: "/:id" }],
  },
];

const router = createRouter(routes);
router.usePlugin(browserPluginFactory());

await router.start("/");
await router.navigate("users.profile", { id: "123" });
```

## Documentation

The API reference lives on the wiki, a page per method; its sidebar lists them all: [Real-Router wiki](https://github.com/greydragon888/real-router/wiki).

| Topic                                                              | Wiki page                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Routes, state, transitions and the router's lifecycle              | [Core Concepts](https://github.com/greydragon888/real-router/wiki/core-concepts)                                                                                                                                                                                                                                 |
| What a navigation runs, step by step                               | [Navigation Lifecycle](https://github.com/greydragon888/real-router/wiki/navigation-lifecycle)                                                                                                                                                                                                                   |
| `createRouter`, its options and dependency map                     | [createRouter](https://github.com/greydragon888/real-router/wiki/createRouter), [RouterOptions](https://github.com/greydragon888/real-router/wiki/RouterOptions)                                                                                                                                                 |
| Route definitions: path syntax, defaults, `forwardTo`, codecs      | [Route](https://github.com/greydragon888/real-router/wiki/Route), [Custom Parameter Serialization](https://github.com/greydragon888/real-router/wiki/recipes#custom-parameter-serialization)                                                                                                                     |
| `start`, `stop`, `dispose`, `isActive`                             | [start](https://github.com/greydragon888/real-router/wiki/start), [stop](https://github.com/greydragon888/real-router/wiki/stop), [isActive](https://github.com/greydragon888/real-router/wiki/isActive)                                                                                                         |
| `navigate`, its call forms and options                             | [navigate](https://github.com/greydragon888/real-router/wiki/navigate), [NavigationOptions](https://github.com/greydragon888/real-router/wiki/NavigationOptions)                                                                                                                                                 |
| What a value becomes in the URL and in the state                   | [Params Contract](https://github.com/greydragon888/real-router/wiki/navigate#params-contract)                                                                                                                                                                                                                    |
| The state object and the questions asked of it                     | [State](https://github.com/greydragon888/real-router/wiki/State), [areStatesEqual](https://github.com/greydragon888/real-router/wiki/areStatesEqual), [isActiveRoute](https://github.com/greydragon888/real-router/wiki/isActiveRoute), [buildPath](https://github.com/greydragon888/real-router/wiki/buildPath) |
| Guards, and asking them without navigating                         | [Guards](https://github.com/greydragon888/real-router/wiki/guards), [canNavigateTo](https://github.com/greydragon888/real-router/wiki/canNavigateTo)                                                                                                                                                             |
| Transitions and approved departures                                | [subscribe](https://github.com/greydragon888/real-router/wiki/subscribe), [subscribeLeave](https://github.com/greydragon888/real-router/wiki/leave)                                                                                                                                                              |
| The read-only surface for view layers                              | [getNavigator](https://github.com/greydragon888/real-router/wiki/getNavigator)                                                                                                                                                                                                                                   |
| Route CRUD, dependencies, guards at runtime, plugin infrastructure | [Standalone API](https://github.com/greydragon888/real-router/wiki/Home#standalone-api)                                                                                                                                                                                                                          |
| SSR: a router per request                                          | [cloneRouter](https://github.com/greydragon888/real-router/wiki/clone)                                                                                                                                                                                                                                           |
| Writing a plugin, and `@real-router/core/utils`                    | [Plugin Architecture](https://github.com/greydragon888/real-router/wiki/plugin-architecture)                                                                                                                                                                                                                     |
| Errors and their codes                                             | [RouterError](https://github.com/greydragon888/real-router/wiki/RouterError), [Error Codes](https://github.com/greydragon888/real-router/wiki/error-codes)                                                                                                                                                       |

## Related Packages

| Package                                                                                                      | Description                                                               |
| ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| [@real-router/react](https://www.npmjs.com/package/@real-router/react)                                       | React integration (`RouterProvider`, hooks, `Link`, `RouteView`)          |
| [@real-router/browser-plugin](https://www.npmjs.com/package/@real-router/browser-plugin)                     | Browser History API and URL synchronization                               |
| [@real-router/hash-plugin](https://www.npmjs.com/package/@real-router/hash-plugin)                           | Hash-based routing                                                        |
| [@real-router/rx](https://www.npmjs.com/package/@real-router/rx)                                             | Observable API (`state$`, `events$`, TC39 Observable)                     |
| [@real-router/logger-plugin](https://www.npmjs.com/package/@real-router/logger-plugin)                       | Development logging                                                       |
| [@real-router/persistent-params-plugin](https://www.npmjs.com/package/@real-router/persistent-params-plugin) | Parameter persistence                                                     |
| [@real-router/route-utils](https://www.npmjs.com/package/@real-router/route-utils)                           | Route tree queries and segment testing                                    |
| [@real-router/ssr-utils](https://www.npmjs.com/package/@real-router/ssr-utils)                               | Router-level SSR/SSG/hydration helpers (serialize, hydrate, static paths) |
| [@real-router/validation-plugin](https://www.npmjs.com/package/@real-router/validation-plugin)               | Runtime argument validation for development builds                        |

## Contributing

See [contributing guidelines](../../CONTRIBUTING.md) for development setup and PR process.

## License

[MIT](../../LICENSE) © [Oleg Ivanov](https://github.com/greydragon888)
