---
"@real-router/core": patch
---

Clone a router whose root path keeps two routes apart (#2570)

`cloneRouter` threw on routes the router itself holds when two paths meet only without the root path: `~/login` beside `/login` under `setRootPath("/app")`, a landing page at `~/` beside `/`, or `~/legal/:lang` beside `/legal/:section` under `setRootPath("/:lang")`. The clone now holds the same routes and opens the same page on each URL.

Server rendering clones the router for every request, through `createRequestScope` of `@real-router/ssr-utils` or `startServerRouter` of `@real-router/angular/ssr`, so every request of such an application failed.

- A clone under a root path builds its route table once instead of twice.
