---
"@real-router/react": minor
---

Export every type that the components and the hooks show (#3454)

A library that emits declarations (`declaration: true`) can put any export of the package under a name of its own, or wrap it: `export const AppRouter = RouterProvider`. TypeScript refused `RouterProvider`, `RouteView`, `useRoute`, `useRouteNode` and, under pnpm, `useRouteUtils` there, with TS4023 or TS2883, because a type inside them had no name to import.

New types of `@real-router/react`:

- `RouterProviderProps`, and the options it takes: `RouteAnnouncerOptions`, `ScrollRestorationOptions`, `ScrollSpyOptions`
- `RouteContext`, which `useRoute()` and `useRouteNode()` return
- `RouteUtils`, which `useRouteUtils()` returns

`@real-router/react/ink` exports `RouteContext` and `RouteUtils` too.

Such a library lists `@real-router/core` in its `dependencies` or `peerDependencies`, beside the adapter: types of core stand in its declarations.
