---
"@real-router/hash-plugin": minor
---

Keep one history entry for the two pages of a URL (#3320)

Two pages can stand at one URL: an index route and its parent, for example, or a page and the 404 that it showed in its own place with `navigateToNotFound()`. `@real-router/core` opens the one from the other now, and the two share a history entry:

- `navigate()` from one to the other replaces the entry, as a click on a link to the current URL does in a browser, and Back goes to the entry before it. From an index route to its parent, or back, a non-empty `hash` adds an entry, though the plugin ignores the option. With `replace: true` or `reload: true` it adds none.
- A Back or a Forward that stays at the URL keeps the page shown, whichever of the two the entry recorded: the Back that closes a dialog over a 404, for one. Onto an entry that recorded a route other than the one shown, such a step reported `SAME_STATES` to `onTransitionError`. It reports nothing now.
- In Chromium and WebKit, a click on a plain `<a href="#/…">` to the URL opens the page of the URL over the other one. It ended in `SAME_STATES`. Firefox fires no event for such a click, and the page shown stays.

**Breaking Change:**

- With `force: true`, `navigate()` from an index route to its parent, or back, added an entry, so Back stayed at the URL. It adds none now, with `replace: false` too. `state.transition.replace` is not set for it: a subscriber that counts entries tells it by the two routes, another `name` at the same `path`.
- Under `allowNotFound: true`, Back onto an entry that recorded a 404 showed that 404. At the URL of the page shown, this page stays now. To show the 404 again, call `navigateToNotFound()`.
- At the URL of the page shown, a Back or a Forward onto an entry with a `null` state kept this page. It opens the page of the URL now, as a click on a link does, which leaves such an entry. Give the entry of a dialog a state of its own: `history.pushState({ dialog: true }, "")`.

Not covered: `navigate()` from one page to the other while a guard or a leave animation holds a Back. It replaces the entry that the Back has reached.
