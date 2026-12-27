---
"@real-router/solid": patch
---

`useRouteStore()` and `useRouteNodeStore()` no longer write into the router's states (#3170)

A navigation wrote the values of the new page into the state before it: `previousRoute` showed them, an array given to `navigate()` changed, and Back could leave the store on the query of the other page. The store now holds copies of plain data, without symbol keys and keys that are not enumerable.

- `store.route.context` shows what plugins published for that page. It lagged a navigation behind, or kept the first value of an object that a plugin changes in place.
- A Solid store in `context` is no longer written into. An object with a getter whose value changes, or a menu whose items have a `parent`, no longer stops the store with an uncaught error; a frozen menu of this kind still does.
- Compare the objects of the store by `id`, not by reference: `current` and `rows[1]` of `{ rows, current: rows[1] }` are two objects, and so are `route.context.user` and `previousRoute.context.user`. Rows without an `id` keep their place in the list, not their object.
- A class instance, a Solid store, an object with a getter, a list with a class or a field of its own and an object inside itself go in as they are. When a navigation brings another one, everything that reads it re-runs, and a `<For>` over a list in it builds its rows again when they are new objects. Publish `{ rows, total }` rather than a list with a `total` of its own.
- What is written into `state.context` after the navigation was announced, such as a loader's data under `start()`, is not in the `route` of a store created before it. Mount what shows it after `start()` has resolved.
- Every call of a hook copies the state for itself: with 10,000 published rows of plain data a navigation takes 13 to 26 ms more. Call the hook once and pass the store down.
