---
"@real-router/angular": patch
---

A page that the router has left runs for no other route, and `navigateToNotFound()` from a page shows `routeNotFound` (#2946)

The router went to the not-found page at the same URL, and the screen kept the page that had found no record. A page of a nested `<route-view>` went, and left its layout empty. And when the visitor left a page, Angular ran its effects once more for the route of the next one: a page that looks its record up by `id` looked up the `id` of the next page, and sent the router to the not-found page if there was none. Now `<route-view>` stops a page as soon as the router leaves it, and opens the next one in a microtask behind the announcement of the navigation.

- **A page keeps the route it was shown for** until it is gone: `injectRoute()` and `injectRouteNode()` answer with it in `ngOnDestroy`, and with the page's own route in its constructor.
- **A page may send the visitor on as it opens**, from its constructor, `ngOnInit`, an effect or an `injectRouteEnter` handler. On a page that a link had opened, core refused that with `REENTRANT_NAVIGATION`. A component that stays on the screen, such as a layout or a page whose `id` has changed, still defers the call: `queueMicrotask(() => router.navigate("login"))`.
- **On a server** a page that asks for the 404 is answered with the not-found page and the status of its `<http-status-code>`. The answer was 200 with the page itself, or with an empty layout where the page was in a nested `<route-view>`.
- A page that redirects from its constructor at the URL the application opens at no longer stays beside the next one, and a page whose `ngOnDestroy` throws no longer keeps the next one from opening.
- `injectRouteEnter()` no longer depends on what else reads the route. It runs for the navigation that opened the page, and in a component created on the page later, such as a dialog, as that one is created.
- A `<route-view>` whose `[routeNode]` follows the route shows `routeNotFound` on a 404, or `routeSelf` if it has one. The page of the section stayed there under `Segment contains invalid characters`.
- Two pages that send the visitor to each other as they open stop after thirty redirects in a row: the view is empty until the next navigation, and an error names the route. At the URL the application opens at, Angular itself ends them, with `NG0103`. When one of the two waits first, for an `await` or an async guard, nothing stops them.

What an application or its tests may have to change:

- Straight after `router.navigate()` returns, a view that changes its page is empty. Read the DOM after `await router.navigate(…)`, and what a page starts as it opens, such as the answer of a mocked request, after `await fixture.whenStable()`.
- A `router.subscribe()` listener that reads the DOM finds the page before or an empty view, and `document.title` is still that of the page before. Let it wait for a microtask, and one added ahead of `provideRealRouter` for a task.
- An effect of a page that has not run yet when the visitor leaves does not run. Save a draft in the handler, not in the effect.
- A `<route-view>` without `routeNotFound` is empty when its page asks for the 404, as at any URL the router does not know.
- An answer that comes after the visitor has left the page opens the 404 over the next one, where it went unseen before. Compare `router.getState()?.path` with the path of the request before calling `navigateToNotFound()`.
- After `force: true` onto the page shown and after `replace()` of the route table, `injectRoute()` updates, as after any other navigation, and `injectRouteEnter()` with `skipSameRoute: false` runs for the `force`. An effect that reads the route and itself makes such a call no longer stops: let it read the path through a `computed`.
- A `replace()` of the route table that drops the route of the page shown puts `routeNotFound` on the screen until the next navigation lands. To keep the page, leave its route in the new table.
- After `force: true` onto the page shown, what a loader of `@real-router/ssr-data-plugin` published in `routeState().route.context` is gone until it runs again, as after a `reload`. Call `invalidate(router, "data")` ahead of the navigation.
- A page shown by an `@if` or `@switch` of your own can run once more for the route of the next page, when it reads the route from another source than the condition does. The 404 it asks for then covers the next page, where it went unseen before. Read both from one source, or show the page with `<route-view>`.
- A handler that runs in the injection context of its own component, `runInInjectionContext(this.injector, …)`, and both navigates and aborts a request there, navigates outside of it.
