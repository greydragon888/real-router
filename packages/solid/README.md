# @real-router/solid

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square)](../../LICENSE)

> Solid.js integration for [Real-Router](https://github.com/greydragon888/real-router) — hooks, components, and context providers.

## Installation

```bash
npm install @real-router/solid @real-router/core @real-router/browser-plugin
```

For Solid 1, install the 0.29 adapter:

```bash
npm install @real-router/solid@0.29 @real-router/core @real-router/browser-plugin
```

**Peer dependencies:** `@real-router/core`, `solid-js` and `@solidjs/web` >= 2.0.5 < 3.0.0; `@real-router/solid@0.29` works with `solid-js` >= 1.7.0 < 2.0.0. [Solid 1 and Solid 2](https://github.com/greydragon888/real-router/wiki/Solid-Integration#solid-1-and-solid-2) lists what changes.

## Quick Start

```tsx
import { createRouter } from "@real-router/core";
import { browserPluginFactory } from "@real-router/browser-plugin";
import { RouterProvider, RouteView, Link } from "@real-router/solid";

const router = createRouter([
  { name: "home", path: "/" },
  {
    name: "users",
    path: "/users",
    children: [{ name: "profile", path: "/:id" }],
  },
]);

router.usePlugin(browserPluginFactory());
await router.start();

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

The API reference lives on the wiki: [Solid-Integration](https://github.com/greydragon888/real-router/wiki/Solid-Integration).

| Topic | Wiki section |
| ----- | ------------ |
| Accessors, props and the other differences from React | [Key Differences from React / Preact](https://github.com/greydragon888/real-router/wiki/Solid-Integration#key-differences-from-react--preact) |
| Hooks and what each returns | [Hooks](https://github.com/greydragon888/real-router/wiki/Solid-Integration#hooks) |
| Store hooks: `useRouteStore`, `useRouteNodeStore` | [Store-Based Granular Route State](https://github.com/greydragon888/real-router/wiki/Solid-Integration#store-based-granular-route-state) |
| Typed params with `useRoute<P>` | [Typed Route Params](https://github.com/greydragon888/real-router/wiki/Solid-Integration#typed-route-params-via-generic-useroutep) |
| Contexts and types | [Contexts](https://github.com/greydragon888/real-router/wiki/Solid-Integration#contexts) · [Types](https://github.com/greydragon888/real-router/wiki/Solid-Integration#types) |
| `RouterProvider` and its options | [RouterProvider](https://github.com/greydragon888/real-router/wiki/RouterProvider) |
| `<Link>`: props, active state, `hash`, `to` | [Link](https://github.com/greydragon888/real-router/wiki/Link) · [Active Route Detection](https://github.com/greydragon888/real-router/wiki/Solid-Integration#active-route-detection) |
| `ref={link(…)}`: an element of your own as a link | [`link()`](https://github.com/greydragon888/real-router/wiki/Solid-Integration#link-directive) |
| `<RouteView>`: `Match`, `Self`, `NotFound`, lazy `fallback` | [RouteView](https://github.com/greydragon888/real-router/wiki/Solid-Integration#routeview-marker-object-pattern) · [Lazy Loading](https://github.com/greydragon888/real-router/wiki/Solid-Integration#lazy-loading-with-loading) |
| Navigation errors | [RouterErrorBoundary](https://github.com/greydragon888/real-router/wiki/RouterErrorBoundary) |
| Work on leaving and entering a route | [useRouteExit](https://github.com/greydragon888/real-router/wiki/useRouteExit) · [useRouteEnter](https://github.com/greydragon888/real-router/wiki/useRouteEnter) |
| SSR: `/ssr` components, deferred data, HTTP status | [SSR Components & Utilities](https://github.com/greydragon888/real-router/wiki/Solid-Integration#ssr-components--utilities-real-routersolidssr) · [Server-Side Rendering](https://github.com/greydragon888/real-router/wiki/Solid-Integration#server-side-rendering) |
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
