---
"@real-router/angular": minor
---

Export `RouteUtils` and the option types of `provideRealRouter` (#3454)

A library can put `injectRouteUtils` into a function of its own, `export const injectUtils = () => injectRouteUtils()`, and emit declarations. Under pnpm TypeScript refused that with TS2883: `RouteUtils`, which the function returns, had no name to import from the adapter.

New types:

- `RouteUtils`
- `ScrollRestorationOptions` and `ScrollSpyOptions`, which the fields `scrollRestoration` and `scrollSpy` of `RealRouterOptions` take
