---
"@real-router/solid": patch
---

`use:link` opens its route after the handlers of the link and of what is inside it, and neither it nor `<Link>` opens one for a click that they have prevented (#3328)

- The `onClick` of a `use:link`, and of what is inside it, runs before the navigation, so `preventDefault()` there keeps the route closed. It ran after the navigation had started, and the call came too late. `router.getState()` there now gives the route that the click was made on. If the handler calls `router.navigate()` itself, call `preventDefault()` too, or the link navigates after it.
- `<Link>` read the call only if it had an `onClick` of its own. A handler of something inside it now keeps the route closed too, and so does a library that prevents the click before the link hears it, as Bootstrap does for `data-bs-dismiss`. Drop the attribute there and close the panel from the link's `onClick`.
- An `onClick` inside a `use:link` that calls `stopPropagation()`, such as the one of a checkbox in a row, keeps the route closed. Inside an `<a href>` that is not enough, because the browser follows the `href`: call `preventDefault()`.
- An `on:click` inside an `<a use:link>`, or written after `use:link` on it, can take the link off the page: the route opens in the app. Before, the browser loaded the page.
- Of two links that open in this tab, one inside the other, only the inner one opens its route. An `<a target="_blank">` inside a `use:link` opens its tab and nothing else.
- A click that passes an `onClick`, of the `use:link` or of something inside it, comes to a native listener around the link before the route opens, and one that prevents it keeps the route closed. Where the route has to open first, write the handler as `on:click`, before `use:link`.
- In a test, such a click opens the route only if the link is in `document`, where Solid calls these handlers from. Render into `document.body`.
