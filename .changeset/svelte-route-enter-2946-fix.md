---
"@real-router/svelte": patch
---

`useRouteEnter()` runs for the navigation that opened the page when nothing else in the application reads the route (#2946)

`RouterProvider` now listens to the router for as long as it is mounted. The listener used to come with the first component that read the route, after the navigation that opened its page, so `useRouteEnter()` never ran there, and `useRoute().previousRoute` was `undefined`.

A listener that a component adds with `router.subscribe()` in its `<script>` finds the new route in `useRoute()`, as one added in `onMount` did. It found the route before when that component was the first to read the route. Code that relied on it, `if (next.name !== route.current.name) close()`, compares `next` with the `previousRoute` that the listener is given.
