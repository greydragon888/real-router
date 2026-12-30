---
"@real-router/svelte": patch
---

`useRouteExit` runs for the exit from its own page alone (#3463)

A page opened and sent the visitor on from its `<script>`, as in "not signed in, go to login". The exit handler of the page before it, which the visitor had already left, ran once more for that redirect. A handler that waits for an animation of its page got no second end there, and the app stayed on the page in between, with nothing in the console. The same happened while the page before was still playing its `out:`, when the visitor clicked on or the new page redirected from its `onMount`.

- The handler of a page runs for the navigation that leaves the page, and not for those that leave the pages after it: in a `<RouteView>`, and under an `{#if}` of your own. In a header or a layout, which stay on the screen, it runs for each navigation, as before.
- While Svelte opens a page under an `{#if}` of your own, or the first page of a `<RouteView>`, it may not say until the next microtask whether the page before and the components behind the new one stay. An exit handler in one of them runs only then, and `navigate()` in the `<script>` of the new page waits for it: as the call returns, the router is still on the new page.
- An `$effect` of yours that calls `navigate()` does not run again for what an exit handler reads. A handler that counts the saves under way in a `$state`, up as one starts and down as it ends, made it run again and again.
