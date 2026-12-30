---
"@real-router/svelte": patch
---

`useRouteExit` runs only for a page that has mounted (#3376)

A page that calls `useRouteExit` and sends the visitor on from its `<script>`, as in "not signed in, go to login", ran its own exit handler before Svelte had set `bind:this`. A handler that reads its element threw there, the router refused the redirect, and the visitor stayed on the page.

- The handler now listens from an `$effect` of its component on. A page that is left earlier runs nothing, so its handler no longer refuses or delays the redirect. That covers a redirect from the `<script>` of the page, from an `$effect.pre`, from an `$effect` or `onMount` above the call and from a component inside the page as it mounts, and a page left while its `<script>` waits for an `await`.
- A layout that opens together with its page, at the URL the app opens at or in a section that a link opens, mounts after the page. It does not hear a redirect that the page makes as it mounts, not from `onMount` either.
- Of components that mount together, the inner one now runs its handler first. It was the outer one.
- When a component inside the page throws in its `onMount`, with no `<svelte:boundary>` around it, Svelte holds back the `$effect`s and the `onMount` of the page, and of a layout that mounts with it, until their state changes. The exit handlers wait with them.
- A test that calls `mount()` or `hydrate()` and leaves the page in the same task calls `flushSync()` in between.
