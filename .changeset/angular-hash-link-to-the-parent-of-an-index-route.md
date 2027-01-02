---
"@real-router/angular": minor
---

Open the parent of an index route from an `<a realLink [hash]>` (#3320)

An index route and its parent have one URL under the default `trailingSlash`, and `@real-router/core` takes them for two pages now. On the page of `users.index`, `<a realLink [routeName]="'users'" [hash]="'team'">` opens `users` at `#team`. Without `force: true` or `reload: true` in its `routeOptions`, it moved the fragment of `users.index`.

On a 404, a `realLink` to the route of its URL opens that page. Without these options core refused it with `SAME_STATES`.

**Breaking Change:** to move the fragment of an index route, name that route: `<a realLink [routeName]="'users.index'" [hash]="'team'">`.

`createDirectionTracker` takes the address of a 404 page from the URL plugin. Under `browser-plugin` it could label a Back from the 404 `"forward"`. Under `hash-plugin`, or with a `base`, it could label `"back"` the first `navigate()` after a Back had closed a dialog over the 404.
