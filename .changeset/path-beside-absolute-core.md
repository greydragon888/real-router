---
"@real-router/core": patch
---

Accept a path beside an absolute one that reads the same (#2570)

With `@real-router/validation-plugin` installed, `add` refused `/x` where `~/x` was registered at the same level: `[router.addRoute] Path "/x" is already defined`. Under `setRootPath("/app")` the two are different URLs, `/app/x` and `/x`, and so they are under a parent with a path. Both are accepted now, as they are without the plugin.

Where the two are one URL the route is still refused, with `[router] Duplicate route path: …`.
