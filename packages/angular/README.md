# @real-router/angular

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square)](../../LICENSE)

> Angular 22 integration for [Real-Router](https://github.com/greydragon888/real-router) — inject functions, components, and directives.

## Installation

```bash
npm install @real-router/angular @real-router/core @real-router/browser-plugin
```

**Peer dependencies:** `@real-router/core`, `@angular/core` >= 22.0.0, `@angular/common` >= 22.0.0, and, optional, `@angular/ssr` >= 22.2.6 for server-side rendering. Angular's full set of fixes for a client that closes its request early is `@angular/ssr` 22.3.1 with `@angular/core` 22.3.2.

## Quick Start

Bootstrap a standalone Angular application with `provideRealRouter`:

```typescript
import { bootstrapApplication } from "@angular/platform-browser";
import { createRouter } from "@real-router/core";
import { browserPluginFactory } from "@real-router/browser-plugin";
import { provideRealRouter } from "@real-router/angular";
import { AppComponent } from "./app.component";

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

bootstrapApplication(AppComponent, {
  providers: [provideRealRouter(router)],
});
```

> **Lifecycle:** `provideRealRouter(router)` expects a router that has already been started — `await router.start()` MUST run before `bootstrapApplication`. For SSR / SSG, the `/ssr` entry provides the router from a non-started `baseRouter` instead: [`startServerRouter`](https://github.com/greydragon888/real-router/wiki/Angular-Integration#server-side-rendering) in `main.server.ts` starts the router of each server-side render before the app exists, and `provideClientRouter` in `main.ts` provides the browser's.

Then use `injectRoute` and `RouteView` in your root component:

```typescript
import { Component } from "@angular/core";
import {
  injectRoute,
  RouteView,
  RouteMatch,
  RouteNotFound,
  RealLink,
} from "@real-router/angular";

import { UsersLayoutComponent } from "./users-layout.component";

@Component({
  selector: "app-root",
  imports: [RouteView, RouteMatch, RouteNotFound, RealLink, UsersLayoutComponent],
  template: `
    <nav>
      <a realLink routeName="home">Home</a>
      <a realLink routeName="users">Users</a>
    </nav>

    <route-view [routeNode]="''">
      <ng-template routeMatch="home">
        <app-home />
      </ng-template>
      <ng-template routeMatch="users">
        <app-users-layout />
      </ng-template>
      <ng-template routeNotFound>
        <app-not-found />
      </ng-template>
    </route-view>
  `,
})
export class AppComponent {
  readonly route = injectRoute();
}
```

For nested children (e.g., `users.profile`), place another `<route-view>` inside the parent layout and set `routeNode` to the parent's name:

```typescript
@Component({
  selector: "app-users-layout",
  imports: [RouteView, RouteMatch],
  template: `
    <h1>Users</h1>
    <route-view [routeNode]="'users'">
      <ng-template routeMatch="profile">
        <app-user-profile />
      </ng-template>
    </route-view>
  `,
})
export class UsersLayoutComponent {}
```

## Documentation

The API reference lives on the wiki: [Angular-Integration](https://github.com/greydragon888/real-router/wiki/Angular-Integration).

| Topic | Wiki section |
| ----- | ------------ |
| `inject*` functions, directives and the other differences from React | [Key Differences from React / Preact / Solid / Vue](https://github.com/greydragon888/real-router/wiki/Angular-Integration#key-differences-from-react--preact--solid--vue) |
| `provideRealRouter` and its options | [Provider](https://github.com/greydragon888/real-router/wiki/Angular-Integration#provider) · [RouterProvider](https://github.com/greydragon888/real-router/wiki/RouterProvider) |
| `inject*` functions and what each returns | [Functions](https://github.com/greydragon888/real-router/wiki/Angular-Integration#functions) |
| Injection tokens and types | [Injection Tokens](https://github.com/greydragon888/real-router/wiki/Angular-Integration#injection-tokens) · [Types](https://github.com/greydragon888/real-router/wiki/Angular-Integration#types) |
| `realLink` and `[realLinkActive]` | [Directives](https://github.com/greydragon888/real-router/wiki/Angular-Integration#directives) · [Link](https://github.com/greydragon888/real-router/wiki/Link) |
| `<route-view>`: `routeMatch`, `routeSelf`, `routeNotFound` | [RouteView](https://github.com/greydragon888/real-router/wiki/Angular-Integration#routeview-ng-template-structural-directives) |
| Navigation errors | [RouterErrorBoundary](https://github.com/greydragon888/real-router/wiki/Angular-Integration#routererrorboundary) |
| Work on leaving and entering a route | [useRouteExit](https://github.com/greydragon888/real-router/wiki/useRouteExit) · [useRouteEnter](https://github.com/greydragon888/real-router/wiki/useRouteEnter) |
| Injection context, `DestroyRef`, zoneless, `effect()` setup | [Angular-Specific Patterns](https://github.com/greydragon888/real-router/wiki/Angular-Integration#angular-specific-patterns) |
| SSR: `startServerRouter`, `provideClientRouter`, the `/ssr` entry, HTTP status | [Server-Side Rendering](https://github.com/greydragon888/real-router/wiki/Angular-Integration#server-side-rendering) · [Two Entry Points](https://github.com/greydragon888/real-router/wiki/Angular-Integration#two-entry-points-main--ssr) |
| `<navigation-announcer>` | [Accessibility](https://github.com/greydragon888/real-router/wiki/Accessibility) |
| Scroll restoration and scroll spy | [Scroll Restoration](https://github.com/greydragon888/real-router/wiki/Scroll-Restoration) · [Scroll Spy](https://github.com/greydragon888/real-router/wiki/Scroll-Spy) |
| View transitions and the direction tracker | [View Transitions](https://github.com/greydragon888/real-router/wiki/View-Transitions) · [Direction tracker](https://github.com/greydragon888/real-router/wiki/Routing-Animations#direction-tracker) |

## Related Packages

| Package                                                                                  | Description                                                   |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| [@real-router/core](https://www.npmjs.com/package/@real-router/core)                     | Core router (required peer dependency)                        |
| [@real-router/browser-plugin](https://www.npmjs.com/package/@real-router/browser-plugin) | Browser History API integration                               |
| [@real-router/sources](https://www.npmjs.com/package/@real-router/sources)               | Subscription layer (used internally)                          |
| [@real-router/route-utils](https://www.npmjs.com/package/@real-router/route-utils)       | Route tree queries (`injectRouteUtils`)                       |
| [@real-router/ssr-utils](https://www.npmjs.com/package/@real-router/ssr-utils)           | SSR helpers: serialize, hydrate, request scope, loader errors |

## Contributing

See [contributing guidelines](../../CONTRIBUTING.md) for development setup and PR process.

## License

[MIT](../../LICENSE) © [Oleg Ivanov](https://github.com/greydragon888)
