---
"@real-router/angular": patch
---

Complete hydration after the application's first render (#3234)

- `provideRealRouter` and `provideRealRouterFactory` call `router.completeHydration?.()` after the first render, in `afterNextRender`. `@real-router/ssr-utils`' `hydrateRouter` adds that member when the address shows another state than the server rendered, and the call moves the router to the state the address shows. The step's body runs a microtask after the call, so a commit which triggers `appRef.tick()` does not run inside the render pass (NG0101). A router without the member is not affected, and on the server the callback does not run.
- `NavigationAnnouncer` and the view transitions treat the commit that completes hydration on the server's page as part of the page load: it is neither announced nor animated. A step to another page is announced and animated as any navigation is.
- Scroll restoration captures no position on the commit that completes hydration: the position on screen belongs to the entry the browser opened. Until then, a navigation away from the state the server rendered, and a `pagehide`, save the position under that entry as well as under the server's path.
