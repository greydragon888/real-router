---
"@real-router/svelte": patch
---

`<RouteView>` gives way when its page calls `router.navigateToNotFound()`, or sends the visitor on while it renders (#2946)

The router went to the not-found page at the same URL, and the screen kept the page that had found no record. A page of a nested `<RouteView>` went, and left its layout empty. At the URL the application opens at, and in a section that a link has just opened, a page also stayed after a `navigate()` or a `navigateToNotFound()` from its `<script>` or `$effect.pre`: Svelte does not run a block again for a change made during the block's first run. Now the next page, or `notFound`, opens a few microtasks after the page has mounted.

- Such a page is mounted first, on every visit: its `onMount` and its effects run, and their clean-up after them. In a nested `<RouteView>` it went before it had mounted when the visitor came back to the section, and no `onDestroy` of it ran.
- A page that does so from an `$effect.pre` which reads the route is the exception. After a link it goes before it has mounted, as it would under an `{#if}` of your own, and neither its `onMount` nor its `onDestroy` runs. Return the clean-up of what its `<script>` sets up from an `$effect.pre`: Svelte always runs that one.
- A test waits for the next page, with `findBy…` or `await userEvent.click(…)`. After `flushSync()` or one `await tick()` the page that sends the visitor on may still be there.
- Two pages that send the visitor to each other from their `<script>` come to rest: the view is empty until the next navigation, and an error names the route. At the URL the application opens at, that is after a hundred pages in a row. After a link Svelte ends a loop of its own first, with `effect_update_depth_exceeded`. When one of the two waits first, for an `await` or an async guard, nothing stops them.
- An `{#if}` or a `{#key}` of your own around `<RouteView>` does not run again either, so at the URL the application opens at, the next page opens in the layout of the first one. Call the router from `$effect`, `onMount` or a guard there.
- A `<RouteView>` without `notFound` is empty when its page asks for the 404, as at any URL the router does not know.
- A `<RouteView>` whose `nodeName` follows the route, `route.current.name.split(".")[0]` under a `{#key}`, shows `notFound` on a 404, or `self` if it has one. It threw `Segment contains invalid characters`, and at an unknown URL the application did not mount.
- An answer that comes after the visitor has left the page opens the 404 over the next one, where it went unseen before. Compare `router.getState()?.path` with the path of the request before calling `navigateToNotFound()`.
- After `force: true` onto the page shown and after `replace()` of the route table, `useRoute()` updates, as after any other navigation, and `useRouteEnter()` with `skipSameRoute: false` runs for the `force`. An effect that reads `route.current` and itself makes such a call no longer stops: let it read `route.current.path` through a `$derived`.
- A `replace()` of the route table that drops the route of the page shown puts `notFound` on the screen until the next navigation lands. To keep the page, leave its route in the new table.
- After `force: true` onto the page shown, what a loader of `@real-router/ssr-data-plugin` published in `route.current.context` is gone until it runs again, as after a `reload`. Call `invalidate(router, "data")` ahead of the navigation.
- An `$effect` that reads `useRouteNode()` runs once as its page opens. It could run twice for the same route, and load the data twice.
- A page on its way out no longer plays its local `in:` again as the next page opens.
- One snippet passed for `self` and for a segment, or for a segment and `notFound`, keeps its page from one to the other, as one passed for two segments does. It was opened anew.
- A `<RouteView>` with no page for the route has one comment node more, and in the HTML of the server the nodes around a page are other ones. Stored snapshots need an update.
