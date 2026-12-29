---
"@real-router/svelte": patch
---

`<RouteView>` no longer shows two pages at once after hydration (#2946)

A page that the server had rendered could leave the one after it on the screen: from `/users/list` of the server to `/users/1`, then to `/users`, and the page of user 1 stood beside the list. The cause is a defect of Svelte, in an `{#if}` that begins with a `{@render}`, and the view now goes round it.
