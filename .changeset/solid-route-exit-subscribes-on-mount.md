---
"@real-router/solid": patch
---

`useRouteExit` runs only for a page whose `onMount` has run (#3138)

- The subscription starts in `onMount` and ends in `onCleanup`, so a page left while the nearest `<Suspense>` shows its fallback runs no exit handler.
- A page left before its `onMount` — from an ancestor's `onMount` or a descendant's body at the first render — runs no exit handler either, and none runs while a `lazy()` chunk started during `hydrate()` is loading: Solid holds every `onMount` until then.
- The server no longer subscribes: Solid runs no `onMount` there.
- A resolved `<Suspense>` under one that still shows its fallback does not hold `onMount`, so a page under it can be left.
- Leave listeners registered in a component body or in `RouterProvider`'s `onMount` now run before the hooks'; among the hooks the order is unchanged.
