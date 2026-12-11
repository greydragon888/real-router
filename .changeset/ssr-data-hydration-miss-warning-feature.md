---
"@real-router/ssr-data-plugin": minor
---

Report a hydration payload the plugin does not use (#2911)

During `hydrateRouter`, a payload that names another route, whose `params` or `search` disagree with what its `path` commits, that carries no `context`, or whose `context` carries no `data` falls through to the route's loader, and `start()` waits for it. The plugin now says so before the loader runs: one `warn` on the router's logger, under the `ssr-data-plugin` context, naming the route and every reason. Its argument carries the payload's and the committed state's `name`, `params` and `search`.

**Breaking Change:** the fall-through is no longer silent, as the wiki documented it. What decides it is unchanged: the same payloads are reused, and the same ones run the loader.

**Migration:** the router's `logger` options decide where the warning goes. `level: "error-only"` drops it; a `callback` with `callbackIgnoresLevel: true` receives it at any level. A loader that answers `undefined` ships no `data`, because JSON drops the key, so the client runs it again and warns on every hydration: answer `null` for "nothing", and the client reuses it.
