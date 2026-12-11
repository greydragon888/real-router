# @real-router/react

[![npm](https://img.shields.io/npm/v/@real-router/react.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/react)
[![npm downloads](https://img.shields.io/npm/dm/@real-router/react.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/react)
[![bundle size](https://deno.bundlejs.com/?q=@real-router/react&treeshake=[*]&badge=detailed)](https://bundlejs.com/?q=@real-router/react&treeshake=[*])
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square)](../../LICENSE)

> React integration for [Real-Router](https://github.com/greydragon888/real-router) — hooks, components, and context providers.

## Installation

```bash
npm install @real-router/react @real-router/core @real-router/browser-plugin
```

**Peer dependencies:** `@real-router/core`, `react-dom` beside `react`, and `@types/react` and `@types/react-dom` >= 18.0.0; the main entry requires `react` >= 19.2.0 (uses `<Activity>`); `@real-router/react/legacy` works with `react` >= 18.0.0; `@real-router/react/ink` requires `react` >= 19.2 **and** `ink` >= 7.0.0 (Ink v7 itself pins React 19.2+).

## Quick Start

```tsx
import { createRouter } from "@real-router/core";
import { browserPluginFactory } from "@real-router/browser-plugin";
import { RouterProvider, RouteView, Link } from "@real-router/react";

const router = createRouter([
  { name: "home", path: "/" },
  {
    name: "users",
    path: "/users",
    children: [{ name: "profile", path: "/:id" }],
  },
]);

router.usePlugin(browserPluginFactory());
router.start();

function App() {
  return (
    <RouterProvider router={router}>
      <nav>
        <Link routeName="home">Home</Link>
        <Link routeName="users">Users</Link>
      </nav>
      <RouteView nodeName="">
        <RouteView.Match segment="home">
          <HomePage />
        </RouteView.Match>
        <RouteView.Match segment="users">
          <UsersPage />
        </RouteView.Match>
        <RouteView.NotFound>
          <NotFoundPage />
        </RouteView.NotFound>
      </RouteView>
    </RouterProvider>
  );
}
```

## Documentation

The API reference lives on the wiki: [React-Integration](https://github.com/greydragon888/real-router/wiki/React-Integration).

| Topic | Wiki section |
| ----- | ------------ |
| Entry points: main, `/ssr`, `/legacy`, `/legacy/ssr`, `/ink`, `react-server` | [Entry Points](https://github.com/greydragon888/real-router/wiki/React-Integration#entry-points) |
| React 18: what `/legacy` leaves out | [Moving to React 18](https://github.com/greydragon888/real-router/wiki/React-Integration#moving-to-react-18-legacy) |
| Hooks and what each returns | [Hooks](https://github.com/greydragon888/real-router/wiki/React-Integration#hooks) |
| `RouterProvider` and its options | [RouterProvider](https://github.com/greydragon888/real-router/wiki/RouterProvider) |
| `<Link>`: props, active state, `hash`, `to` | [Link](https://github.com/greydragon888/real-router/wiki/Link) |
| `<RouteView>`: `Match`, `Self`, `NotFound`, `keepAlive`, lazy `fallback` | [RouteView](https://github.com/greydragon888/real-router/wiki/RouteView) |
| Navigation errors | [RouterErrorBoundary](https://github.com/greydragon888/real-router/wiki/RouterErrorBoundary) |
| Work on leaving and entering a route | [useRouteExit](https://github.com/greydragon888/real-router/wiki/useRouteExit) · [useRouteEnter](https://github.com/greydragon888/real-router/wiki/useRouteEnter) |
| SSR: `<ClientOnly>`, `<ServerOnly>`, `<HttpStatusCode>` | [SSR](https://github.com/greydragon888/real-router/wiki/React-Integration#ssr) |
| Deferred data: `<Streamed>`, `<Await>`, `useDeferred` | [Streaming SSR](https://github.com/greydragon888/real-router/wiki/Streaming-SSR) |
| Server Components | [RSC Integration](https://github.com/greydragon888/real-router/wiki/RSC-Integration) |
| Terminal UIs: `InkRouterProvider`, `InkLink` | [Ink Integration](https://github.com/greydragon888/real-router/wiki/Ink-Integration) |
| Screen reader announcements | [Accessibility](https://github.com/greydragon888/real-router/wiki/Accessibility) |
| Scroll restoration and scroll spy | [Scroll Restoration](https://github.com/greydragon888/real-router/wiki/Scroll-Restoration) · [Scroll Spy](https://github.com/greydragon888/real-router/wiki/Scroll-Spy) |
| View transitions and the direction tracker | [View Transitions](https://github.com/greydragon888/real-router/wiki/View-Transitions) · [Direction tracker](https://github.com/greydragon888/real-router/wiki/Routing-Animations#direction-tracker) |

## Related Packages

| Package                                                                                  | Description                                                   |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| [@real-router/core](https://www.npmjs.com/package/@real-router/core)                     | Core router (required peer dependency)                        |
| [@real-router/browser-plugin](https://www.npmjs.com/package/@real-router/browser-plugin) | Browser History API integration                               |
| [@real-router/sources](https://www.npmjs.com/package/@real-router/sources)               | Subscription layer (used internally)                          |
| [@real-router/route-utils](https://www.npmjs.com/package/@real-router/route-utils)       | Route tree queries (`useRouteUtils`)                          |
| [@real-router/ssr-utils](https://www.npmjs.com/package/@real-router/ssr-utils)           | SSR helpers: serialize, hydrate, request scope, loader errors |

## Contributing

See [contributing guidelines](../../CONTRIBUTING.md) for development setup and PR process.

## License

[MIT](../../LICENSE) © [Oleg Ivanov](https://github.com/greydragon888)
