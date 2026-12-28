---
"@real-router/svelte": patch
---

`<RouteView>` gives way when its page calls `router.navigateToNotFound()`, or sends the visitor on while it renders (#2946)

The router went to the not-found page at the same URL, and the screen kept the page that had found no record. A page of a nested `<RouteView>` went, and left its layout empty. At the URL the application opens at, a page also stayed after a `navigate()` or a `navigateToNotFound()` from its `<script>` or `$effect.pre`: Svelte does not run a block again for a change made during the block's first run. Now the next page, or `notFound`, opens a few microtasks after the page has mounted.

- Such a page is mounted first, on every visit: its `onMount` and its effects run, and their clean-up after them. That was so for the first page of a view alone.
- A test waits for the next page, with `findBy…` or `await userEvent.click(…)`. `flushSync()`, and at times one `await tick()`, still shows the page that sends the visitor on.
- Two pages that send the visitor to each other from their `<script>` stop after a hundred in a row: the view is empty until the next navigation, and an error names the route. When one of the two waits first, for an `await` or an async guard, nothing stops them.
- An `{#if}` or a `{#key}` of your own around `<RouteView>` does not run again either, so at the URL the application opens at, the next page opens in the layout of the first one. Call the router from `$effect`, `onMount` or a guard there.
- A `<RouteView>` without `notFound` is empty when its page asks for the 404, as at any URL the router does not know.
- A `<RouteView>` whose `nodeName` follows the route, `route.current.name.split(".")[0]` under a `{#key}`, shows `notFound` on a 404. It threw `Segment contains invalid characters`, and at an unknown URL the application did not mount.
- An answer that comes after the visitor has left the page opens the 404 over the next one, where it went unseen before. Compare `router.getState()?.path` with the path of the request before calling `navigateToNotFound()`.
- After `force: true` onto the page shown and after `replace()` of the route table, `useRoute()` updates, as after any other navigation, and `useRouteEnter()` with `skipSameRoute: false` runs for the `force`. An effect that reads `route.current` and itself makes such a call no longer stops: let it read `route.current.path` through a `$derived`.
- A `replace()` of the route table that drops the route of the page shown puts `notFound` on the screen until the next navigation lands. To keep the page, leave its route in the new table.
- After `force: true` onto the page shown, what a loader of `@real-router/ssr-data-plugin` published in `route.current.context` is gone until it runs again, as after a `reload`. Call `invalidate(router, "data")` ahead of the navigation.
- Each page has two comment nodes more ahead of it, in the HTML of the server too. Stored snapshots need an update.
