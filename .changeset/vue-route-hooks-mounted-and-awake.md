---
"@real-router/vue": minor
---

`useRouteEnter` fires for the navigation that mounts its component, and both route hooks run only while the component is mounted and awake under `<KeepAlive>` (#3138)

**Breaking Change:** three documented behaviours change.

- A `useRouteEnter` handler error reaches `onErrorCaptured` / `app.config.errorHandler` with the info `"mounted hook"` at mount and `"activated hook"` at a first wake; only the calls after that keep `"watcher callback"`. In production the info is Vue's error-reference link, ending in `#runtime-m`, `#runtime-a` and `#runtime-3`. An error handler that branches on the info matches all three.
- With `createRouterPlugin`, a navigation made between `app.use()` and `app.mount()` is the one the first render's components fire `useRouteEnter` for; under `<RouterProvider>` they see no `previousRoute` and fire nothing. Start the router on that state instead (`router.start(path)`) if the first render must not fire for it.
- `useRouteExit` runs once the component's own `onMounted` has run. A page left before then runs nothing: while a `<Suspense>` holds its mount back; in the flush that mounts it, from a post-flush watcher or an `onMounted` that runs first (a child's, a sibling's that Vue mounts first, or its own registered before the call); on the server. Nor does a kept-alive page left in the flush that wakes it, before its `onActivated` runs. React's `useRouteExit`, which subscribes in an effect, does the same for a page left before that effect runs. Release what a page acquires in `setup()` in `onScopeDispose`, not only in its exit handler.

`useRouteEnter`:

- A component that a navigation mounts fires at its mount, once its DOM is rendered: for the navigation it was rendered for, before `router.navigate()` settles, or, when a `<Suspense>` held the mount back, at resolve for the last navigation that landed meanwhile. This includes a component that a kept-alive branch mounts as it wakes, and a `<Suspense>` fallback. A component mounted without a navigation (a `v-if` toggle) fires once, for the route the router shows, unless that is the router's first state.
- For a navigation that lands while the component stays shown, the handler runs after the navigation's DOM is patched, still before `router.navigate()` settles. Navigations that land inside one flush pass give one call, with the last navigation's pair. State the handler writes into a ref reaches the render one pass later: derive render state from `useRoute()`.
- The navigation that replaces a component no longer fires its entry: one that unmounts it, puts it to sleep under `<KeepAlive>`, or makes a `<Suspense>` load the next page in its place.
- A component that mounts inside a sleeping kept-alive branch stays silent while it sleeps, then fires once when the branch first wakes: for the navigation that wakes it or, when local state wakes it, for the last navigation that landed.
- A synchronous throw no longer cuts the render short in a development build; it is reported as a rejection, a microtask later.

`useRouteExit`:

- A kept-alive page left by a navigation no longer runs its exit a second time for a redirect that lands before Vue marks it deactivated, so a hidden page's async or rejecting exit no longer delays or fails that redirect.
- A component that mounts inside a sleeping kept-alive branch runs no exit while it sleeps, nor for a redirect in the flush that first shows it.

Both hooks:

- They belong in `setup()`: called from a lifecycle hook of a mounted component, they no longer run their handler.
- A Vue limitation: Vue can skip the `onMounted` of a component that mounts inside a `<Suspense>` while that `<Suspense>` waits for a page to load, or, with `<KeepAlive>` around the `<Suspense>` under `<Transition mode="out-in">`, while the leave in front of its page runs, when a navigation makes the `<Suspense>` render a different component before that load or leave ends. If the component stays mounted (its page is the one shown, or `<KeepAlive>` keeps it), it runs neither hook while it does. The previous release ran both there.
