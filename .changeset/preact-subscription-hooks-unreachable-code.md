---
"@real-router/preact": patch
---

Remove code in the internal subscription hooks that no use of the adapter reaches (#3290)

- The hook behind the active state of `<Link>` no longer defaults its `strict` and `ignoreQueryParams` arguments. `<Link>` defaults its own `activeStrict` (`false`) and `ignoreQueryParams` (`true`) props and always passes a boolean, so the active state of a link is unchanged.
- The `useSyncExternalStore` polyfill behind `<RouterProvider>`, `<Link>`, `<RouterErrorBoundary>`, `useRouteNode` and `useRouterTransition` no longer compares a new snapshot with `Object.is` before it sets it: Preact's state setter already skips the snapshot it holds, so an unchanged snapshot still re-renders nothing. It also drops its third parameter, a server snapshot it ignored.
