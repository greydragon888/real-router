---
"@real-router/svelte": minor
---

`use:link` and `<Link>` open no route for a click that a handler has prevented, and a `use:link` opens its route once (#3328)

- `preventDefault()` in a handler of a `use:link`, or of something inside it, keeps the route closed, for a click and for <kbd>Enter</kbd>. `use:link` did not read the call, and `<Link>` read it only if it had an `onclick` of its own.
- So does a library that prevents the click before the page's handlers hear it, as Bootstrap does for `data-bs-dismiss` on a link. Drop the attribute there and close the panel from the link's `onclick`. A part of a component library that prevents <kbd>Enter</kbd> or the click to handle it itself keeps the route closed too, as `Dialog.Close` of bits-ui does for <kbd>Enter</kbd> when it is rendered as a link: close the dialog from the link's `onclick` there.
- `stopPropagation()` in the `onclick` or `onkeydown` of a `use:link`, or of an element around it, no longer keeps the route closed, nor makes the browser load the page of an `<a href>`. Where it was there to keep the link closed, call `preventDefault()` too.
- The own handler of a `use:link` can close the menu that the link is in: the route opens. Before, the browser loaded the page of an `<a href>`, and nothing opened for a `<button>`. If the handler calls `router.navigate()` itself, call `preventDefault()` there, or the link navigates after it. A handler around the link that does so calls `stopPropagation()` too.
- A click on an icon or a label inside a `<button use:link>` that closes its menu still opens nothing. Make the item an `<a href>` with `use:link`, or set `pointer-events: none` on what is inside.
- A handler inside an `<a href use:link>` that takes the link off the page no longer makes the browser load the page: the route opens in the app. Call `preventDefault()` there to keep it closed.
- A click on an `<svg>` icon in a `use:link`, on an `<a>` inside a drawing, or in an app inside an open shadow root opens the route. Before, the browser loaded the page or nothing happened.
- <kbd>Enter</kbd> on an `<a href use:link>`, or on a button inside a link, navigated twice, by the key and by the click that the browser makes of it, and an async guard ran twice. It navigates once now, and with <kbd>Ctrl</kbd> or <kbd>Cmd</kbd> it only opens the tab. In a field inside a link it no longer opens the link.
- Of two links that open in this tab, one inside the other, only the inner one opens its route. Both could open when one was a `<Link>`, or when each navigated a router of its own. An `<a target="_blank">` inside a `use:link` opens its tab and nothing else.
- In a test, `keydown` of <kbd>Enter</kbd> alone opens nothing on an `<a href use:link>`, nor on a button inside a link, because the browser is the one that makes a click of it. Click the element, or send `{Enter}` with `user-event`.

**Breaking Change:** all `use:link` elements of a page share four listeners on `document`, two for `click` and two for `keydown`. There was one of each for every router. A test that counts them needs the new number.
