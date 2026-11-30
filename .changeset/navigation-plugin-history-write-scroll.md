---
"@real-router/navigation-plugin": minor
---

Leave the page where it is on a History API write that keeps the path and the query (#3036)

`history.pushState()` and `replaceState()` whose URL keeps the path and the query of the current entry — the state of a history-backed modal, the fragment a scroll-spy writes — are intercepted with `scroll: "manual"`, and the plugin calls no `event.scroll()` for them, as under the History API and `@real-router/browser-plugin`. The browser scrolled such a write to the top or to the fragment.

- A link, `location.hash`, and a write to another path or query keep the browser's scroll.
- `location.href = location.href` and `navigation.navigate(location.href)` at a URL with a fragment report what a write reports, and get no scroll either.

**Breaking Change:** `history.pushState()` or `replaceState()` on the path and the query the page shows no longer moves the page to the top or to the fragment.

**Migration:** scroll in the application after such a write: `window.scrollTo(0, 0)`, or `element.scrollIntoView()` for a fragment.
