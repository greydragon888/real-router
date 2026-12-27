---
"@real-router/solid": minor
---

The adapter is for Solid 2 ([#512](https://github.com/greydragon888/real-router/issues/512))

**Breaking Change:** the peer dependencies are `solid-js` and `@solidjs/web`, both `>=2.0.5 <3.0.0`. For Solid 1, install `@real-router/solid@0.29`. The package holds ES modules only, as `solid-js` 2 does.

**Migration:** move the application to Solid 2, then turn the directive into a `ref`. All exports keep their names.

```diff
- <a use:link={{ routeName: "users" }}>Users</a>
+ <a ref={link({ routeName: "users" })}>Users</a>
```

What to look at in an application:

- The page changes in the microtask after a navigation, not during it. A test that reads the DOM right after `router.navigate()` needs `await`, or `flush()` of `solid-js`.
- A page that waits for its data or for a `lazy()` chunk keeps the page before it on screen, and `useRoute()` and the active links with it. The `fallback` of `<RouteView.Match>` shows at once, as before. A `<Loading>` around `<RouteView>` shows its own on a navigation only with `on={route().route.name}`. The announcement, the focus, the scroll position and the scroll spy wait for the page; a view transition does not.
- An error thrown by a page, by a `useRouteEnter` handler or by `onError` of `<RouterErrorBoundary>` stops the whole application when no `<Errored>` is above it. With one around `<RouteView>`, the next navigation brings its page.
- An effect that reads `store.route.params` of `useRouteStore()` as a whole does not run when only its `id` changes. Read `store.route.params.id`.
- The stores show a class instance through a proxy: a method that reads a `#private` field throws, and a write through the store is ignored. Publish `markRaw(instance)`, and the store gives the instance itself.
- Give `navigate()` plain data, as `{ ...snapshot(store.route.search), page: "2" }`. A list of a store changes in the router's state together with the store.
- Of two navigations in one task only the last page is mounted. `useRouteEnter` runs once, for it, and the `useRouteExit` handler of the page that is left hears both. Of two refusals in one task `<RouterErrorBoundary>` shows and reports the last.
- `isTransitioning` of `useRouterTransition()` stays `false` for a navigation that waits for nothing.

What works now:

- `router.navigate()` in a `useRouteEnter` handler opens its page. It threw `REENTRANT_NAVIGATION`.
- A page that is left no longer hears `useRouteEnter` for the page that takes its place.
- Back to a long page from a shorter one restores its scroll position, which was lost.
- `<RouterErrorBoundary>` shows another `fallback` as soon as the prop changes, and does not call a changed `onError` again for the same error.
- A frozen menu whose items have a `parent` no longer stops the store.
