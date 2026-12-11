---
"@real-router/rsc-server-plugin": minor
---

Report a hydration payload the plugin does not use (#2911)

During `hydrateRouter`, a payload that names another route, whose `params` or `search` disagree with what its `path` commits, that carries no `context`, or whose `context` carries no `rsc` falls through to the route's loader, and `start()` waits for it. The plugin now says so before the loader runs: one `warn` on the router's logger, under the `rsc-server-plugin` context, naming the route and every reason. Its argument carries the payload's and the committed state's `name`, `params` and `search`.

Under the recommended `serializeRouterState(state, { excludeContext: ["rsc"] })` the client has no `rsc` to reuse, so register this plugin on the server only: registered on the client as well, it runs the route's loader during hydration and now warns.
