---
"@real-router/core": minor
---

Remove `getForwardMap`, `resolveForwardChain` and `buildParamMeta` (#2577)

`@real-router/validation-plugin` alone used them. It does not any more, because core refuses by itself a `forwardTo` that names no route or closes a circle.

**Breaking Change:** these are gone:

- `getForwardMap()` of `PluginApi`. For the `forwardTo` of one route, call `getRoutesApi(router).get(name)`.
- `resolveForwardChain` of `@real-router/core`. For the route that a name leads to, call `getPluginApi(router).forwardState(name, {})`.
- `buildParamMeta` of `@real-router/core/validation`.

Update `@real-router/validation-plugin` together with core. npm does not ask for that, because its released versions accept this core. Over it their ES module does not load, and their CommonJS one throws `getForwardMap is not a function`: 0.49.0 in `add` and `update`, 0.48 in `usePlugin` already.
