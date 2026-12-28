---
"@real-router/core": patch
---

A page that stays through `replace()` of the route table keeps its `transition` object (#2946)

`getRoutesApi(router).replace()` commits a new state for the page that stays. Its `transition` was an equal copy and is now the same object, so code that runs once per navigation can tell by `route.transition` that nobody entered the page again.
