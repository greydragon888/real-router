# @real-router/preact

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square)](../../LICENSE)

> Preact integration for [Real-Router](https://github.com/greydragon888/real-router) — hooks, components, and context providers.

## Installation

```bash
npm install @real-router/preact @real-router/core
```

`@real-router/core` is the entry-point dependency the API revolves around;
`@real-router/route-utils` and `@real-router/sources` are pulled in automatically
as transitive deps (used internally by `useRouteUtils` / hook subscriptions).
Add `@real-router/browser-plugin` (or `hash-plugin` / `navigation-plugin`) when
you need History API integration — the Quick Start below uses it.

**Peer dependencies:** `@real-router/core`, and `preact` >= 10.28.0 (Preact 10) or ^11.0.0-0 (Preact 11 beta and later). The adapter imports DOM types (`HTMLAttributes`, `TargetedMouseEvent`) from the top-level `preact` namespace, which preact exports since 10.27.2; Preact 11's JSX-namespace restructure preserves the same imports. Preact 11 ships ES modules only, so with it `require("@real-router/preact")` needs a Node.js that can `require()` an ES module: 20.19, 22.12 or later.

## Quick Start

```tsx
import { createRouter } from "@real-router/core";
import { browserPluginFactory } from "@real-router/browser-plugin";
import { RouterProvider, RouteView, Link } from "@real-router/preact";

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

The API reference lives on the wiki: [Preact-Integration](https://github.com/greydragon888/real-router/wiki/Preact-Integration).

| Topic | Wiki section |
| ----- | ------------ |
| How it differs from the React adapter | [Key Differences from React](https://github.com/greydragon888/real-router/wiki/Preact-Integration#key-differences-from-react) |
| Hooks and what each returns | [Hooks](https://github.com/greydragon888/real-router/wiki/Preact-Integration#hooks) |
| Contexts and types | [Contexts](https://github.com/greydragon888/real-router/wiki/Preact-Integration#contexts) · [Types](https://github.com/greydragon888/real-router/wiki/Preact-Integration#types) |
| `RouterProvider` and its options | [RouterProvider](https://github.com/greydragon888/real-router/wiki/RouterProvider) |
| `<Link>`: props, active state, `hash`, `to` | [Link](https://github.com/greydragon888/real-router/wiki/Link) |
| `<RouteView>`: `Match`, `Self`, `NotFound` | [RouteView](https://github.com/greydragon888/real-router/wiki/Preact-Integration#routeview-same-pattern-as-react) · [RouteView page](https://github.com/greydragon888/real-router/wiki/RouteView) |
| Lazy loading with `fallback` | [Lazy Loading with Suspense](https://github.com/greydragon888/real-router/wiki/Preact-Integration#lazy-loading-with-suspense) |
| Navigation errors | [RouterErrorBoundary](https://github.com/greydragon888/real-router/wiki/RouterErrorBoundary) |
| Work on leaving and entering a route | [useRouteExit](https://github.com/greydragon888/real-router/wiki/useRouteExit) · [useRouteEnter](https://github.com/greydragon888/real-router/wiki/useRouteEnter) |
| SSR: `/ssr` components, deferred data, HTTP status | [SSR Feature Surface](https://github.com/greydragon888/real-router/wiki/Preact-Integration#ssr-feature-surface--real-routerpreactssr) |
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
