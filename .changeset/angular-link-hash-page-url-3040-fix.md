---
"@real-router/angular": minor
---

Move the fragment when an `<a realLink [hash]>` prints the page's URL with other values (#3040)

An `<a realLink [hash]>` to the page the router shows, asking for another fragment without `force: true` or `reload: true` in `routeOptions`, did not move the fragment when its values differed from the page's but printed the same URL — for example an empty array under any `arrayFormat`, `null` under `nullFormat: "hidden"`, a query key a plugin injects such as a persistent param, or the parent of an index route at the page's URL. Core refused the navigation as `SAME_STATES`: `RealLink` swallowed the rejection, and only error observers saw it — `RouterErrorBoundary` rendered its fallback, a plugin's `onTransitionError` received it. Such a click now re-commits the page with the new fragment and `force: true, hashChange: true`, and reports no error.

**BREAKING CHANGE:** the bypass on such a click commits the page's name, params and query, not the link's. Before this change a bypass always carried the query the link was checked against. Nothing to migrate: the click was refused before.

- Unchanged: a link whose values match the page, a link whose `routeOptions` carry `force: true` or `reload: true`, and a link on a 404 page.
- `force` and `hashChange` are defined on the navigation options as `hash` is (#2141), so an accessor on `Object.prototype` can neither swallow them nor make the click throw.
