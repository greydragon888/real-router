---
"@real-router/svelte": patch
---

The handler of `useRouteExit()` goes with its page when an effect of that page sends the visitor on (#2946)

Svelte calls no `onDestroy` of a page that goes in the middle of its own `$effect` or `onMount`, when the `onDestroy` stands below that effect. The handler was taken off there, so it stayed with the router and ran for every later navigation.
