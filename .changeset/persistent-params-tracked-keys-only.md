---
"@real-router/persistent-params-plugin": minor
---

Check and store only the tracked keys, and read their values from the query channel alone (#2939)

The plugin checked every key of the path bag as a URL primitive, and read a tracked key from `state.params` when `state.search` lacked it. With the plugin installed, a route whose params hold a `Date`, an object, an array, `null`, `NaN` or `±Infinity` — such as a path slot its codec decodes, or app data under a key the route declares nowhere — made `start`, `navigate` and `navigateToDefault` reject, `buildPath` and the plugin API's `buildNavigationState`, `matchPath` and `forwardState` throw, and `canNavigateTo` answer `false`. A path slot named like a tracked key (`/orgs/:org` with `["org"]` tracked) was stored as the query value and printed on every later URL.

- Path-bag keys the plugin does not track are no longer checked: every door accepts them as it does without the plugin, and the plugin still injects the stored values into `search`. A tracked key's value in the query channel is still refused unless it is a string, a finite number or a boolean; `undefined` removes it.
- On a route with no path slot under a tracked name, `buildPath` ignores a value under that name in the path bag and prints the stored value, as it did for a string; it threw for `null`, an object, an array, a `Date`, `NaN` or `±Infinity`. An `undefined` there still removes the key.
- A path slot named like a tracked key is the route's own value: it is neither checked nor stored, and a removal spelled in `search` on its route removes the key.

**Breaking Change:**

- A tracked key's committed value is read from `state.search` only. A state handed to `navigateToState` carries the persisted values in `search`: a value in `params` is not adopted, and a `search` without a stored key retires it, as on every other matched route.
- On a route whose path slot under a tracked name has a default, `{ name: undefined }` in the path bag resets that slot to its default and no longer drops the tracked key from that navigation's `search` and URL.

**Migration:** spell a removal in the query channel — `router.navigate(route, params, { lang: undefined })`.
