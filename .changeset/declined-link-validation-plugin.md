---
"@real-router/validation-plugin": minor
---

Warn about a link whose URL its own route declines with `noMatch()` (#3017)

`router.navigate("user", { id: "abc" })` opens the page even when the `decodeParams` of `user` answers `noMatch()` for `/users/abc`: a navigation by name runs no decoder. A reload of that page is a 404. The plugin now says so, once per route:

```text
[router] Route "user": its decodeParams answers noMatch() for "/users/abc", the URL a link builds, so a reload of that URL matches no route. Navigate with params whose URL decodeParams takes, or have it take every URL a link to the route builds.
```

With a catch-all route the warning names the route the reload opens. A URL that another route takes, as `/users/new` beside `/users/:id`, is not reported, as before.
