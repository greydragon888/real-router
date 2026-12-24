---
"@real-router/react": patch
---

`<Link>` opens no route for a click that a handler has prevented, also when it has no `onClick` of its own (#3328)

- `preventDefault()` in a handler of something inside the link, such as an "Add to cart" button, keeps the route closed. `<Link>` read the call only if it had an `onClick`, and opened the route without one.
- So does a listener that prevents the click before React hears it, such as Bootstrap's for `data-bs-dismiss` and `data-bs-toggle` on a link. Drop the attribute there and close the panel from the link's `onClick`.
- Of two `<Link>`s that open in this tab, one inside the other, only the inner one opens its route. Both did, the outer one last, unless the outer one had an `onClick`.
