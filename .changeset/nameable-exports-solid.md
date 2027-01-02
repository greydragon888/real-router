---
"@real-router/solid": minor
---

Export every type that the components and the hooks show (#3454)

A library that emits declarations (`declaration: true`) can put any export of the package under a name of its own, or wrap it: `export const AppRouter = withTheme(RouterProvider)`. TypeScript refused that wrapper and `export const AppView = RouteView` with TS4023, and, under pnpm, `export const useUtils = () => useRouteUtils()` with TS2883, because a type inside them had no name to import.

New types:

- `RouterProviderProps`, and the options it takes: `RouteAnnouncerOptions`, `ScrollRestorationOptions`, `ScrollSpyOptions`
- `RouteUtils`, which `useRouteUtils()` returns

Such a library lists `@real-router/core` in its `dependencies` or `peerDependencies`, beside the adapter: types of core stand in its declarations.
