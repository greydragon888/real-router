---
"@real-router/logger-plugin": minor
---

Time and measure a transition only from the start the plugin heard, and name a revalidation in the log (#3194)

The plugin took every success for the end of the last transition it had heard start. A success also comes with no start before it: from `getRoutesApi(router).replace()`, which announces the state it revalidated, from `navigateToNotFound()`, and from a `start()`, a Back or a Forward that opens a not-found page. With `usePerformanceMarks: true` each of these printed `Failed to create performance measure: router:transition:` and made a `router:transition-end:` mark with no route in its name.

An event now belongs to a transition only when its state carries the `context` that the start carried. Any other end is one line in the console, with no time, mark or measure:

- A revalidation is logged as `State revalidated: {from} → {to}`, with both states. It was logged as `Transition success`.
- A not-found page is logged as `Transition success`, as before.
- A plugin registered on a running router makes no mark and no measure for the navigation in flight, and neither `router:stop` nor `router:lifetime` at the next `stop()`. It warned at the success of that navigation and at the `stop()`. Removed and registered again, it measured the lifetime from the mark it had left.
- A `replace()` made in the `onTransitionError` or `onTransitionCancel` of a plugin registered earlier leaves the navigation to its own end. The failed or cancelled navigation was logged and measured as a success.

The plugin now keeps the marks of an interval, and does not find them by name alone:

- Two routers of one page that run the same transition at once each get a measure of their own length. The first of them to end could get a shorter one, and the other got a warning and none.
- A mark that the application clears with `performance.clearMarks()` costs no measure. It cost the measure and a warning.
- A plugin removed from a running router clears the marks it has left open.
- The marks need `performance.getEntriesByName`. Where a stand-in for `performance` has none, the plugin makes no marks.

**Breaking Change:** `replace()` does not log `Transition success`. A plugin that has not heard the router start, for instance because it was registered or registered again after `start()`, makes neither the `router:stop` mark nor the `router:lifetime` measure.

**Migration:** look for `State revalidated` after a `replace()`. To get the lifetime of the router, register the plugin before `start()` and keep it until `stop()`.
