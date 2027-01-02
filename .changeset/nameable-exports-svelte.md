---
"@real-router/svelte": minor
---

Export every type that the components and the composables show (#3454)

A library that emits declarations (`declaration: true`) can put any export of the package under a name of its own, or wrap it: `export const AppRouter = RouterProvider`. TypeScript refused `RouterProvider`, `RouterErrorBoundary`, the six components of `/ssr` and, under pnpm, `useRouteUtils` there, with TS4023 or TS2883, because a type inside them had no name to import.

New types of `@real-router/svelte`:

- `RouteAnnouncerOptions`, `ScrollRestorationOptions` and `ScrollSpyOptions`, which the props `announceNavigation`, `scrollRestoration` and `scrollSpy` of `RouterProvider` take
- `RouterErrorBoundaryProps`
- `RouteUtils`, which `useRouteUtils()` returns

New types of `@real-router/svelte/ssr`:

- the props of each component: `ClientOnlyProps`, `ServerOnlyProps`, `AwaitProps<T>`, `StreamedProps<T>`, `HttpStatusCodeProps`, `HttpStatusProviderProps`
- `AwaitComponent` and `StreamedComponent`, the types of `Await` and `Streamed` themselves

Such a library lists `@real-router/core` in its `dependencies` or `peerDependencies`, beside the adapter: types of core stand in its declarations.
