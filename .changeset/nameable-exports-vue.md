---
"@real-router/vue": minor
---

Export the option types of `RouterProvider`, and `RouteUtils` (#3454)

A library that emits declarations (`declaration: true`) can put any export of the package under a name of its own, or wrap it. TypeScript refused `export const AppRouter = RouterProvider` with TS4023 and, under pnpm, `export const useUtils = () => useRouteUtils()` with TS2883, because a type inside them had no name to import.

New types:

- `RouteAnnouncerOptions`, `ScrollRestorationOptions` and `ScrollSpyOptions`, which the props `announceNavigation`, `scrollRestoration` and `scrollSpy` of `RouterProvider` take
- `RouteUtils`, which `useRouteUtils()` returns

Such a library lists `@real-router/core` in its `dependencies` or `peerDependencies`, beside the adapter: types of core stand in its declarations.
