---
"@real-router/solid": minor
---

A page of a `<RouteView>` runs its `useRouteExit` handler once when the visitor is sent on before the next page is shown (#3484)

The router moves on at once, and Solid shows the next page a moment later. A redirect may come in between: an `onEnter` of `lifecycle-plugin`, or a `router.subscribe()` listener added before the app renders, sends a signed-out visitor from `/admin` to the login page with `queueMicrotask(() => router.navigate("login"))`. The page that the visitor had left was still on the screen, and its exit handler ran once more, for the exit from `/admin`. When the handler waits for `animationend`, the app stayed on `/admin`, with nothing in the console. With such a handler it stayed on the 404 after a log-out that takes routes away and navigates in the same task.

- A page of a `<RouteView>` that has had its exit does not run the handler for the exit from a page that has not been shown. When the visitor is sent back to it, the handler runs for that, and for the next exit from its route.
- In a header or a layout, and on a page that a `<Switch>` or a `<Show>` of your own shows, the handler runs for each navigation, as before.
- As long as the route that is left has not been shown, the router waits for a handler no longer than its component is on the page.

**Breaking Change:** two things are different for the exit from a route that has not been shown.

- A page of a `<RouteView>` that has had its exit does not run its handler for it any more. So of two navigations in one task the page on the screen hears the first alone, and not both. When a handler returns a promise, the second navigation cancels the first, and the page hears both, as before. A handler that has to run for each navigation goes into a component around the `<RouteView>`.
- The router does not wait any more for a handler whose component has gone, and an error that comes later does not refuse the navigation. Work that the navigation has to wait for, or that may refuse it, goes into a component that stays on the page.
