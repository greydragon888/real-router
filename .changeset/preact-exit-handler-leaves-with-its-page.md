---
"@real-router/preact": patch
---

On Preact 11, a page that has already left no longer makes the router reject the next navigation (#2659)

- `useRouteExit` now unsubscribes while its page unmounts. Preact 11 delays the cleanup of a `useEffect` until after the next paint, so a navigation that started before that paint called the handler of a page that was gone. A handler that reads its own element through a ref found `null` there and threw, and the router rejected the navigation. This could happen when an app awaited `navigate()` and navigated again at once, when it called `history.back()` twice within 10 ms, and when the new page navigated from its own `useLayoutEffect`.
- On Preact 10 and 11, a page that the app leaves before its first paint now hears its exit. Its handler was not subscribed yet, so the exit went past it. If the handler returns a promise, as an exit animation does, the router now waits for it there too.
