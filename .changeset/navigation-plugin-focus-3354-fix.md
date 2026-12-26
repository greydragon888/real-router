---
"@real-router/navigation-plugin": patch
---

The focus stays where it is after a navigation, as under browser-plugin (#3354)

By default the browser resets the focus after a navigation the plugin intercepts: to the first element with `autofocus`, or to the `<body>`. So a search field that navigates on every input kept "c" of "cart" in Chromium and Firefox, and a `<select>` that navigates lost the focus at each choice.

The focus now stays after `router.navigate()`, `replaceHistoryState()`, `traverseToLast()`, a Back or a Forward, and another script's `history.pushState()` and `replaceState()`, refused ones included. It also stays on a link to a fragment no element has, such as `href="#"` used as a button. A plain `<a href>` to a page, a GET form, `location.assign()` and `navigation.navigate()` keep the reset, because browser-plugin loads a document for them. So does a write that ends one of them early, such as a guard's redirect. Where the browser scrolls to a fragment, the focus still goes along.

What an app may notice:

- `autofocus` on a page the router opens works as under browser-plugin: once per document, and in Chromium and Firefox only while nothing else has the focus. Focus the element when the page mounts instead, as React does for its `autoFocus`.
- A field that navigates and stays gets no `blur`, so validation or saving on `blur` does not run then.
- A menu that closes when it loses the focus stays open after a navigation from inside it. Close it when the route changes.
- A page that focuses its heading only when the focus is on the `<body>` leaves it on the router link the user followed, if that link is still on the page. Focus the heading without that check.
- A `navigate` listener that calls `event.intercept({ focusReset: "manual" })` to keep the focus can go. It also keeps the browser from loading the page of a link no route matches.
