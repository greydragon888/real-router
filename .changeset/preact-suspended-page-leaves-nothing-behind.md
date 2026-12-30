---
"@real-router/preact": patch
---

A page that suspends can be left again, and nothing of it stays in memory (#3470)

When a component throws a promise on its first render, as `use()` of Preact 11 and `useSuspenseQuery()` of TanStack Query do, Preact runs the layout effects of that render later and never cleans them up. The adapter subscribed in such effects. A page behind `lazy()` was not affected.

- **The page could not be left** when its `useRouteExit` handler reads its own element, as an exit animation does: the router refused every navigation with a `TypeError`, by a link and by Back. Any other handler ran twice as the page was left, and once more at each later navigation. This came with 0.26.2.
- **Every visit stayed in memory** when the page itself calls `useRouteNode` or `useRouterTransition`. This came with 0.27.2.
- **On Preact 10, a page that suspends while it hydrates** and sets a state of its own in a `useEffect`, such as a `mounted` flag, could stay on the route it was hydrated with (since 0.27.2), and its exit handler did not run (since 0.26.2).

`useRouteExit` listens from the `useEffect` of its component on again, as before 0.26.2 and as in `@real-router/react`. Preact runs that effect after the paint, so:

- A page that is left earlier runs no exit handler, and the router does not wait for one: a page that redirects from its `useLayoutEffect`, or the page in between when an app navigates twice within a frame.
- A layout that opens together with its page does not hear a redirect that the page makes as it mounts.
- A test that mounts with `render()` of `preact` and leaves the page at once puts the mount into `act()`. `render()` of `@testing-library/preact` does that itself.
