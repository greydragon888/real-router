---
"@real-router/react": minor
---

`announceNavigation` announces new pages only, and the field that the user is changing keeps the focus (#3349)

It took each navigation for a new page: the first `<h1>` got the focus, unless its text had just been announced. A search field that writes `?q=` as the user types kept the "c" of "cart", a `<select>` that sorts a list lost the focus, and a hash that `scrollSpy` wrote took it out of the field that the user was in.

- A new page is another route, or another path of the same route. It is announced, and its `<h1>` takes the focus, as before.
- When a field or a `<select>` that the user is changing opens a new page, as the search box of a header does, the page is announced and the focus stays in the field. Enter, or a click outside of it, ends the change: a page that opens after that has the focus on its `<h1>`.
- `getAnnouncementText` gets the state of the moment. A page that writes its query as it opens is announced once, with the query, and a page left within two frames is not announced.

**Breaking Change:** a navigation that changes the query or the hash alone, or goes to the page shown again with `reload` or `force`, is not announced, does not call `getAnnouncementText` and moves no focus.

- To tell of page 2, of a new order or of the number of results, write it into a `role="status"` element of your own.
- A button that goes, or gets `disabled`, together with the old content takes the focus along: "Next" on the last page, "Retry" after a failure. Move the focus to the `<h1>` yourself, or keep the button and set `aria-disabled`.
- So does the field that opened a page when its panel closes after that, and at times, in Chromium, a field that `keepAlive` hides with its page.
