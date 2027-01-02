---
"@real-router/browser-plugin": minor
---

Keep one history entry for the two pages of a URL (#3320)

Two pages can stand at one URL: an index route and its parent, for example, or a page and the 404 that it showed in its own place with `navigateToNotFound()`. `@real-router/core` opens the one from the other now, and the two share a history entry:

- `navigate()` from one to the other replaces the entry, as a click on a link to the current URL does in a browser, and Back goes to the entry before it. From an index route to its parent, or back, a `hash` that the page does not have adds an entry, for that is another URL. With `replace: true` or `reload: true` it adds none.
- A Back or a Forward that stays at the URL keeps the page shown, whichever of the two the entry recorded: the Back that closes a dialog over a 404, for one. Onto an entry that recorded a route other than the one shown, such a step reported `SAME_STATES` to `onTransitionError`. It reports nothing now.

**Breaking Change:**

- With `force: true`, `navigate()` from an index route to its parent, or back, added an entry, so Back stayed at the URL. It adds none now, with `replace: false` too. `state.transition.replace` is not set for it: a subscriber that counts entries tells it by the two routes, another `name` at the same `path`, with no new `hash`.
- Under `allowNotFound: true`, Back onto an entry that recorded a 404 showed that 404. At the URL of the page shown, this page stays now. To show the 404 again, call `navigateToNotFound()`.

Not covered: `navigate()` from one page to the other while a guard or a leave animation holds a Back. It replaces the entry that the Back has reached.
