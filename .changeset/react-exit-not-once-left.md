---
"@real-router/react": patch
---

`useRouteExit` does not run for a page that has left (#3375)

A page opened and sent the visitor on from its `useLayoutEffect`, as in "no access, go to login". The exit handler of the page before it ran once more, after React had set its refs to `null`. A handler that reads its element threw there, the router refused the redirect, and the visitor stayed on the page in between. The same happened without a redirect: the next page was loading under a `<Suspense>` around `<RouteView>`, and the visitor clicked on a third link.

- The handler runs until React removes its component. That covers the page that the next one replaces, in a `<RouteView>` and in a `switch` of your own.
- When a `<RouteView>` goes from one `<RouteView.Match>` to another, the page of the first, hidden with `keepAlive` or under a `<Suspense>` around the view, does not run its handler as the visitor leaves the next page.
- A page that shows its fallback again, its own or one around the view, still hears its exit.
- Elsewhere the hook cannot tell that a hidden page has left, and its handler can still run again: in a `switch` of your own under a `<Suspense>`, under an `<Activity>` of your own, and with two pages inside one `<RouteView.Match>`, or inside two of the same segment. Compare `route.name` in the handler, or `route.params` where both pages have one route.
- No exit handler runs as the router goes to a 404. When the page of the 404 redirected from its `useLayoutEffect`, the handler of the page before it ran late, for that redirect. Now it does not, so save a draft before you call `replace()` or `navigateToNotFound()`.
- A component that another exit handler removes at once, with `flushSync`, does not run its handler for that navigation.
- When a component navigates from its layout effect, the components around it run the handler of the same render. Until now they ran the handler of the render before it.
- On a React 18 server the hook no longer brings React's warning about `useLayoutEffect`.

With `/legacy` on React 18.1 to 19.1 one case stays: the page that is left is showing its fallback, and the page that opens redirects from its layout effect. The handler of the page that is left runs once more there.
