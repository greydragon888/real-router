# @real-router/svelte

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square)](../../LICENSE)

> Svelte 5 integration for [Real-Router](https://github.com/greydragon888/real-router) — composables, components, and context providers.

## Installation

```bash
npm install @real-router/svelte @real-router/core @real-router/browser-plugin
```

**Peer dependencies:** `@real-router/core`, `svelte` >= 5.63.0

## Quick Start

```svelte
<!-- App.svelte -->
<script lang="ts">
  import { createRouter } from "@real-router/core";
  import { browserPluginFactory } from "@real-router/browser-plugin";
  import { RouterProvider, RouteView, Link } from "@real-router/svelte";
  import HomePage from "./HomePage.svelte";
  import UsersPage from "./UsersPage.svelte";
  import NotFoundPage from "./NotFoundPage.svelte";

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
</script>

<RouterProvider {router}>
  <nav>
    <Link routeName="home">Home</Link>
    <Link routeName="users">Users</Link>
  </nav>

  <RouteView nodeName="">
    {#snippet home()}
      <HomePage />
    {/snippet}
    {#snippet users()}
      <UsersPage />
    {/snippet}
    {#snippet notFound()}
      <NotFoundPage />
    {/snippet}
  </RouteView>
</RouterProvider>
```

## Documentation

The API reference lives on the wiki: [Svelte-Integration](https://github.com/greydragon888/real-router/wiki/Svelte-Integration).

| Topic | Wiki section |
| ----- | ------------ |
| `{ current }` objects, init-time calls and the other differences from React | [Key Differences from React / Preact / Vue / Solid](https://github.com/greydragon888/real-router/wiki/Svelte-Integration#key-differences-from-react--preact--vue--solid) |
| Composables and what each returns | [Composables](https://github.com/greydragon888/real-router/wiki/Svelte-Integration#composables) |
| Context keys and types | [Contexts](https://github.com/greydragon888/real-router/wiki/Svelte-Integration#contexts) · [Types](https://github.com/greydragon888/real-router/wiki/Svelte-Integration#types) |
| `RouterProvider` and its options | [RouterProvider](https://github.com/greydragon888/real-router/wiki/RouterProvider) |
| `<Link>`: props, active state, `hash`, `to` | [Link](https://github.com/greydragon888/real-router/wiki/Link) |
| A link on an element of your own: `{@attach link(…)}` | [`link` Attachment](https://github.com/greydragon888/real-router/wiki/Svelte-Integration#link-attachment) |
| `<RouteView>` snippets: segments, `self`, `notFound` | [RouteView Uses Snippets](https://github.com/greydragon888/real-router/wiki/Svelte-Integration#6-routeview-uses-snippets-not-compound-components) |
| `<Lazy>` | [Lazy Loading](https://github.com/greydragon888/real-router/wiki/Svelte-Integration#lazy-loading) · [Lazy](https://github.com/greydragon888/real-router/wiki/Lazy) |
| Navigation errors | [RouterErrorBoundary](https://github.com/greydragon888/real-router/wiki/RouterErrorBoundary) |
| Work on leaving and entering a route | [useRouteExit](https://github.com/greydragon888/real-router/wiki/useRouteExit) · [useRouteEnter](https://github.com/greydragon888/real-router/wiki/useRouteEnter) |
| SSR: `/ssr` components, deferred data, HTTP status | [Two Entry Points](https://github.com/greydragon888/real-router/wiki/Svelte-Integration#two-entry-points-main--ssr) · [Server-Side Rendering](https://github.com/greydragon888/real-router/wiki/Svelte-Integration#server-side-rendering) |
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
