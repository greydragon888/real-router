---
"@real-router/hash-plugin": minor
---

Add `router.urlToPath(url)`: the router path a link's fragment holds (#3017)

`urlToPath()` takes a URL, such as `anchor.href`, and answers the path after the `#` and the `hashPrefix`: `/users/1` for `https://app.example/#!/users/1` under `hashPrefix: "!"`. It answers `undefined` for a URL of another origin, and for one whose fragment is no path: a link without a fragment, or an anchor of the page such as `#section`. It matches no route and runs none of its callbacks, so it does not throw.

The path before the `#` is not compared, as `matchUrl()` compares none. A link to another hash application of the same origin, `/admin/#/users/1`, answers `/users/1`.

`@real-router/preload-plugin` reads links with the new method from this release on. Update the two together.
