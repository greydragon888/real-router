---
"@real-router/navigation-plugin": minor
---

Add `router.urlToPath(url)`: the router path of a link inside the application (#3017)

`urlToPath()` answers the path the router knows a URL by, `base` removed, and `undefined` for a URL of another origin or outside `base`. It only reads the URL: no route is matched, no callback of a route runs, and nothing is thrown. `matchUrl()` is unchanged: it answers with a state, reads the path of any URL, and throws what a callback of the route throws.

`@real-router/preload-plugin` reads links with the new method from this release on. Update the two together.
