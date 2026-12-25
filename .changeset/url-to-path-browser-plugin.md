---
"@real-router/browser-plugin": minor
---

Add `router.urlToPath(url)`: the router path of a link the application prints (#3017)

`urlToPath()` takes a URL, such as `anchor.href`, and answers the path the router knows it by, with `base` removed: `/app/users/1?tab=posts` is `/users/1?tab=posts` under `base: "/app"`. For a URL of another origin or outside `base` it answers `undefined`. It matches no route and runs none of its callbacks, so it does not throw.

`matchUrl()` is unchanged. It reads the path of any URL, one of another site included, and throws what a callback of the route throws.

`@real-router/preload-plugin` reads links with the new method from this release on. Update the two together.
