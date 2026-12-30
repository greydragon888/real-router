# @real-router/vue

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square)](../../LICENSE)

> Vue 3 integration for [Real-Router](https://github.com/greydragon888/real-router) — composables, components, and context providers.

## Installation

```bash
npm install @real-router/vue @real-router/core @real-router/browser-plugin
```

**Peer dependencies:** `@real-router/core`, `vue` >= 3.5.45

## Quick Start

```typescript
import { createRouter } from "@real-router/core";
import { browserPluginFactory } from "@real-router/browser-plugin";
import { RouterProvider, RouteView, Link } from "@real-router/vue";
import { defineComponent, h } from "vue";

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

const App = defineComponent({
  setup() {
    return () =>
      h(
        RouterProvider,
        { router },
        {
          default: () => [
            h("nav", [
              h(Link, { routeName: "home" }, { default: () => "Home" }),
              h(Link, { routeName: "users" }, { default: () => "Users" }),
            ]),
            h(
              RouteView,
              { nodeName: "" },
              {
                default: () => [
                  h(
                    RouteView.Match,
                    { segment: "home" },
                    { default: () => h(HomePage) },
                  ),
                  h(
                    RouteView.Match,
                    { segment: "users" },
                    { default: () => h(UsersPage) },
                  ),
                  h(RouteView.NotFound, null, {
                    default: () => h(NotFoundPage),
                  }),
                ],
              },
            ),
          ],
        },
      );
  },
});
```

## Documentation

The API reference lives on the wiki: [Vue-Integration](https://github.com/greydragon888/real-router/wiki/Vue-Integration).

| Topic | Wiki section |
| ----- | ------------ |
| The quick start in an SFC template | [Quick Start](https://github.com/greydragon888/real-router/wiki/Vue-Integration#quick-start) |
| Refs, contexts and the other differences from React | [Key Differences from React / Preact / Solid](https://github.com/greydragon888/real-router/wiki/Vue-Integration#key-differences-from-react--preact--solid) |
| Composables and what each returns | [Composables](https://github.com/greydragon888/real-router/wiki/Vue-Integration#composables) |
| Injection keys and types | [Contexts](https://github.com/greydragon888/real-router/wiki/Vue-Integration#contexts) · [Types](https://github.com/greydragon888/real-router/wiki/Vue-Integration#types) |
| `RouterProvider` and its options | [RouterProvider](https://github.com/greydragon888/real-router/wiki/RouterProvider) |
| Installing with `app.use()` | [`createRouterPlugin`](https://github.com/greydragon888/real-router/wiki/Vue-Integration#createrouterplugin--plugin-installation) |
| `<Link>`: props, active state, `hash`, `to` | [Link](https://github.com/greydragon888/real-router/wiki/Link) |
| The `v-link` directive | [`v-link` Directive](https://github.com/greydragon888/real-router/wiki/Vue-Integration#v-link-directive) |
| `<RouteView>`: `Match`, `Self`, `NotFound`, `keepAlive`, lazy `fallback` | [RouteView](https://github.com/greydragon888/real-router/wiki/Vue-Integration#routeview-vnode-type-checking) · [Lazy Loading with Suspense](https://github.com/greydragon888/real-router/wiki/Vue-Integration#lazy-loading-with-suspense) |
| Navigation errors | [RouterErrorBoundary](https://github.com/greydragon888/real-router/wiki/RouterErrorBoundary) |
| Work on leaving and entering a route | [useRouteExit](https://github.com/greydragon888/real-router/wiki/useRouteExit) · [useRouteEnter](https://github.com/greydragon888/real-router/wiki/useRouteEnter) |
| A handler's throw or rejection | [Handler Errors](https://github.com/greydragon888/real-router/wiki/Vue-Integration#handler-errors) |
| SSR: `/ssr` components, deferred data, HTTP status | [Two Entry Points](https://github.com/greydragon888/real-router/wiki/Vue-Integration#two-entry-points-main--ssr) · [Server-Side Rendering](https://github.com/greydragon888/real-router/wiki/Vue-Integration#server-side-rendering) |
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
