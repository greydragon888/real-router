---
"@real-router/navigation-plugin": minor
---

Keep one history entry for the two pages of a URL (#3320)

Two pages can stand at one URL: an index route and its parent, for example, or a page and the 404 that it showed in its own place with `navigateToNotFound()`. `@real-router/core` opens the one from the other now, and the two share a history entry:

- `navigate()` from one to the other replaces the entry, as a click on a link to the current URL does in a browser: `navigationType` is `"replace"` (`"reload"` with `reload: true`), `direction` is `"unknown"`, and Back goes to the entry before it. From an index route to its parent, or back, a `hash` that the page does not have makes it a push, for that is another URL, unless it carries `replace: true` or `reload: true`.
- `history.pushState()` and `replaceState()` of the URL in view, and a Back or a Forward that stays at the URL, keep the page shown: a dialog over a 404, for one. Where the URL opens the other page, `onTransitionError` heard a `SAME_STATES` for each of them, and hears none now.
- A plain link to the URL, a GET form and `location.assign()` open the page of the URL over the other one. They ended in `SAME_STATES`, and the page shown stayed. Under `browser-plugin` the browser loads the document for them. The browser decides whether one adds an entry: a GET form does.

**Breaking Change:** with `force: true`, `navigate()` from an index route to its parent, or back, published `navigationType: "push"` and `direction: "forward"`, though it added no entry. It publishes `"replace"` and `"unknown"` now, with `replace: false` too. `state.transition.replace` is not set for it.

Not covered: `navigate()` from one page to the other while a guard or a leave animation holds a Back. It takes the entry that the Back has reached.
