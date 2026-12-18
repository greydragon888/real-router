---
"@real-router/core": minor
---

`cloneRouter` takes `opts.dependencyOverrides`: dependencies the clone carries over the `dependencies` argument and the base's (#2891)

- They pass core's dependency door, as the `dependencies` argument does: a `Map`, an array, a class instance or an own getter throws the router's `TypeError`. No check position receives them, so `validation-plugin` does not judge their shape: with it installed, a refused bag gets core's message where the `dependencies` argument gets the plugin's.
- They are in place before the clone runs the base's plugin and guard factories again, so a factory reads them through `getDependency`.
- Code that forwards an application's bag as `dependencies` and adds keys of its own leaves that bag for the door to judge as the caller passed it: `createRequestScope` of `@real-router/ssr-utils` and `startServerRouter` of `@real-router/angular/ssr` add the request's `signal` as `abortSignal` this way.
- Typed as a `Partial` of the router's dependency map.
