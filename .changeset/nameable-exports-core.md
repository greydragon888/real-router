---
"@real-router/core": minor
---

Export the types of `cloneRouter`, `raiser`, `internalDefect` and `validateRoute` (#3454)

A library or a plugin can name these types, and so put the functions under names of its own and emit declarations (`declaration: true`). TypeScript refused `export const at = raiser("router", "navigate")` with TS2883, because the type of `at` had no name to import.

- `@real-router/core/api`: `CloneOptions`, the third argument of `cloneRouter`
- `@real-router/core/utils`: `Raiser`, which `raiser()` returns, `Receiver`, its first argument, and `InternalDefect`, the type of `internalDefect`
- `@real-router/core/validation`: `RouteDefinition`, which `validateRoute` asserts that a route is

The options of `printsNoQueryKey` in `@real-router/core/validation` are typed by the public `QueryParamsOptions`. They are the same four fields as before.
