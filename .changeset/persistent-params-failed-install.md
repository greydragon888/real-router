---
"@real-router/persistent-params-plugin": patch
---

Leave the root path to core when the installation fails (#2572)

`usePlugin` throws `[@real-router/persistent-params-plugin] Failed to initialize: …` when a route holds a tracked key in its `defaultParams` and does not bind it in its path. Core refuses the new root path before it changes anything, so the plugin no longer puts the old one back. The router keeps its root path and its routes, as before.

With the core of this release it also throws when a static `forwardTo` takes a tracked key to a route that does not have it in its path: with `lang` tracked, a route `/:lang/home` that forwards to `/`. Opening that route failed before. Return the value in `search` from its `decodeParams`.
