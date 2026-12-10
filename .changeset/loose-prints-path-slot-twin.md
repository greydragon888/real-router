---
"@real-router/core": minor
---

Print a query key named like a path param under `queryParamsMode: "loose"` (#2892)

Under `loose`, the default, an undeclared query key named like a path param — of the route, of an ancestor or of the root path that `setRootPath` sets — entered `state.search` and was never printed: `state.search` held a key that `state.path` did not show, and a reload of the URL lost it. Such a key now prints like any other undeclared key, and the path param keeps its own value.

- On a route `/u/:id`, `navigate("u", { id: "2" }, { id: "x" })` commits `"/u/2?id=x"`, where it committed `"/u/2"`, and `buildPath` prints the key too.
- `start("/u/1?id=x")` commits `"/u/1?id=x"` with `params` `{ id: "1" }` and `search` `{ id: "x" }`, so `@real-router/browser-plugin` no longer rewrites the address bar to `/u/1`.
- A `defaultSearch` entry named like a path param, on the route or in the router options, prints too: `navigate("d", { id: "1" })` on `{ name: "d", path: "/d/:id", defaultSearch: { id: "dflt" } }` commits `"/d/1?id=dflt"`.
- Code that passes one object as both `params` and `search` prints its path params into the query string: `navigate("u", bag, bag)` with `bag` `{ id: "1" }` commits `"/u/1?id=1"`.
- A value the query format refuses — a `Symbol`, an array holding an object — now makes `buildPath` throw a `TypeError` under such a key and `navigate` reject with it, as under any other key, and `canNavigateTo` answers `false`.
- `@real-router/ssr-utils`' `getStaticPaths` keeps such a key in the paths it lists: on `/:slug`, the entry `{ params: { slug: "blog" }, search: { slug: "x" } }` gives `"/blog?slug=x"`, where it gave `"/blog"`. Its check looks a key up by name in both channels, so such a key now hides a path param the URL loses, and the entry is no longer refused (#3160): beside a static `/about`, which takes the URL `/:slug` builds for `about`, `{ params: { slug: "about" }, search: { slug: "x" } }` lists `"/about?slug=x"` where it threw, and a path param the route's `decodeParams` drops is hidden the same way. Leave a key named like the path param out of such an entry's `search`.
- `@real-router/validation-plugin` no longer warns that the route's codec drops such a key from `state.search`.
- `default` and `strict` are unchanged.

**Breaking change (pre-1.0).** The wiki and core's INVARIANTS described such a key as kept in `state.search` and not printed. A navigation that changes only such a key now commits instead of rejecting with `SAME_STATES` — `subscribe` listeners and `@real-router/lifecycle-plugin`'s `onStay` / `onNavigate` run, and `browser-plugin` pushes a history entry. For a path param of the route or of an ancestor, it also re-enters the route from the segment that declares the path param: the guards of that segment and of the segments below it run, as when the path param itself changes. A path param of the root path belongs to no segment, so a change of a key named like it re-enters nothing. A query key renamed away from the path param's name still prints, and a navigation that changes only it commits without re-entering, as with any undeclared key named like no path param. To keep the key out of the URL as well, stop passing it — drop it from `defaultSearch`, or pass a `search` of its own instead of the `params` object — or set `queryParamsMode: "default"`, which drops every undeclared key.
