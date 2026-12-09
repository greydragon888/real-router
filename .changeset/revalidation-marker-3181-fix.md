---
"@real-router/core": patch
---

`replace()`'s revalidation marks its `TRANSITION_SUCCESS` with `revalidate: true` on every arm (#3181)

`getRoutesApi(router).replace(...)` revalidates the current state against the new tree and announces the result with `TRANSITION_SUCCESS`. A revalidation that committed a route — the same one, or the path's new owner once its guards allowed it — announced `{ replace: true, revalidate: true }`. One that landed on `UNKNOWN_ROUTE` — no route matched the path any more, or the path's new owner refused — announced `{ replace: true }`, exactly what a `navigateToNotFound()` call announces, so a plugin's `onTransitionSuccess` read it as one.

- Every revalidation `TRANSITION_SUCCESS` now carries `{ replace: true, revalidate: true }`, whichever state it lands on: the marker names the operation, not its outcome. Plugin hooks and `TRANSITION_SUCCESS` listeners receive the same frozen object on every arm.
- This reverses a boundary that 0.90.0 recorded as deliberate (#1753), where a plugin's `onTransitionSuccess` "sees a plain 404 rather than a revalidation". That entry is about a third exit, removed in 0.131.0 — a commit refused because route-CRUD inside the revalidation window changed which route owns the URL — and the "other two arms" it mentions are the two this change marks.
- Unchanged: a direct `navigateToNotFound()` still announces `{ replace: true }`; the revalidation still does not ask the departing route's `canDeactivate` on any arm; the committed state and its `transition` are the same as before.
- A plugin that special-cases `opts.revalidate` and also reports 404s should check `toState.name === UNKNOWN_ROUTE` first: a revalidation that lands there now arrives marked too. No package of this repository branches on the marker.
