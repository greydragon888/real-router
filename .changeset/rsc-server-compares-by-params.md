---
"@real-router/rsc-server-plugin": minor
---

Work with a core that has no `getUrlParams` (#2578)

Update this plugin together with `@real-router/core`: the released one calls that method in `completeHydration()`.

**Breaking Change:** `completeHydration()` keeps the nodes of the server's page where the route, its `params` and the query keys that count are the same. A key counts when the route declares it, or when it is named like a param of the state. It was a param of the path. For a route whose `decodeParams` moves a path param into `search`, leave the param in `params` as well.
