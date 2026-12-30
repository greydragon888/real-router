---
"@real-router/solid": patch
---

`useRouteExit` runs for the exit from its own page alone (#3463)

A page opened and sent the visitor on from its body, as in "not signed in, go to login". The exit handler of the page before it, which the visitor had already left, ran once more for that redirect. A handler that waits for an animation of its page got no second end there, and the app stayed on the page in between. The same happened when the next page was waiting for its data or its `lazy()` chunk and the visitor clicked on.

- The handler of a page runs for the navigation that leaves the page, and not for those that leave the pages after it: in a `<RouteView>`, and under a `<Switch>` or a `<Show>` of your own. In a header or a layout, which stay on the screen, it runs for each navigation, as before.
- While Solid opens a page under a `<Switch>` or a `<Show>` of your own, it does not say until the next microtask which components stay. An exit handler on the screen runs only then, and `navigate()` in the body of the new page waits for it: as the call returns, the router is still on the new page, which is mounted for that moment. When a `<RouteView>` goes from one page to another, there is no such wait.
- An exit handler may write a signal when a page sends the visitor on from its body. A development build refused such a redirect with `[REACTIVE_WRITE_IN_OWNED_SCOPE]`.
- An effect that calls `navigate()` in its first function does not run again for what an exit handler reads.
- While the next page waits for its data, a condition that is all of a `<RouteView.Match>`, as `{isOpen() ? <Menu /> : <List />}` is, takes effect on the page on the screen, as one beside other content does.
