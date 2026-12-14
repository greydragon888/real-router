---
"@real-router/svelte": patch
---

`RouterProvider` completes hydration after its first render (#3234)

- In an `$effect` that runs after the first render, and after the announcer and view transitions it sets up, `RouterProvider` calls `router.completeHydration?.()`. `@real-router/ssr-utils`' `hydrateRouter` adds that member when the address shows another state than the server rendered, and the call moves the router to the state the address shows. A router without it is not affected.
- The announcer and view transitions treat the commit that completes hydration on the server's page as part of the page load: it is neither announced nor animated. A step to another page is announced and animated as any navigation is.
- Scroll restoration captures no position on the commit that completes hydration: the position on screen belongs to the entry the browser opened. Until then, a navigation away from the state the server rendered, and a `pagehide`, save the position under that entry as well as under the server's path.
