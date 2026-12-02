---
"@real-router/core": minor
---

Remove `getInternals` and `RouterInternals` from `@real-router/core/validation` (#2386)

**Breaking Change:** `@real-router/core/validation` no longer exports the
`getInternals` function or the `RouterInternals` type, and no entry of
`@real-router/core` hands out the router's internals bag. The subpath keeps
`findMisChanneledKey`, `areParamValuesEqual`, `validateRoute`,
`buildParamMeta`, `printsNoQueryKey` and the `Matcher` and `RouteTree` types.

**Upgrade these packages together with core.** Their released versions import
`getInternals` from this subpath, and their peer ranges admit this release: an
ES module fails to link (`does not provide an export named 'getInternals'`), a
bundler refuses the missing export, CommonJS throws a `TypeError` when the
package calls it, and type-check reports TS2305.

- `@real-router/validation-plugin` 0.43.0 and earlier
- `@real-router/ssr-utils` 0.2.5 and earlier
- `@real-router/ssr-data-plugin` 0.5.11 and earlier
- `@real-router/rsc-server-plugin` 0.3.11 and earlier

**Migration:** reach the router through the `@real-router/core/api`
factories. `getPluginApi(router).matchPath(path)` replaces
`getInternals(router).matchPath(path, options)` and matches under the router's
own options; dependencies are read through `getDependenciesApi(router)`.
