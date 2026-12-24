---
"@real-router/vue": patch
---

`v-link` and `<Link>` open no route for a click that a handler has prevented, and a `v-link` opens its route once (#3328)

- `preventDefault()` in a handler of a `v-link`, or of something inside it, keeps the route closed, for a click and for <kbd>Enter</kbd>. `v-link` did not read the call, and `<Link>` read it only if it had a `@click` of its own. Take `.prevent` off a link whose route is to open, such as `<a href="#" v-link="…" @click.prevent>`, and off the root of a component that carries a `v-link`. A button in a form can have `type="button"` in its place.
- So does a library that prevents the click before the link hears it, as Bootstrap does for `data-bs-dismiss` on a link. Drop the attribute there and close the panel from the link's `@click`.
- The `@click` of a `v-link` can close the menu that the link is in: the route opens. Before, the browser loaded the page of an `<a href>`, and nothing opened for a `<button>`.
- An `<a href>` with `v-link` that a handler inside it takes off the page, or that a `<Transition>` plays out, opens its route in the app. Before, the browser loaded the page.
- <kbd>Enter</kbd> on an `<a href>` with `v-link`, on a `<summary>`, or on a button inside a link navigated twice, by the key and by the click that the browser makes of it, and an async guard ran twice. It navigates once now, and with <kbd>Ctrl</kbd> or <kbd>Cmd</kbd> it only opens the tab. In a field inside a link it no longer opens the link.
- Of two links that open in this tab, one inside the other, only the inner one opens its route, also when each navigates a router of its own: the inner one needs no `.stop` for that. An `<a target="_blank">` inside a `v-link` opens its tab and nothing else.
- In a test, `keydown` of <kbd>Enter</kbd> alone opens nothing on an `<a href>` with `v-link`, because the browser is the one that makes a click of it. Click the link, or send `{Enter}` with `user-event`.
