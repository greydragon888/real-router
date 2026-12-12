---
"@real-router/validation-plugin": patch
---

Refuse an argument the checks cannot read with the plugin's own `TypeError` (#3240)

A check that reads an object you passed runs your code — a getter, a `Proxy` trap — and a revoked proxy throws on any read. A throw there left the check as the read's own error. It is now refused like any invalid argument: synchronously, as a `TypeError` naming the operation and the argument, with the read's error as its `cause` — `[router.navigate] options cannot be read`.

- The arguments: the options of `navigate()`, `navigateToState()` and `navigateToDefault()`; the `name`, `params` and `path` of the `State` passed to `navigateToState()`; the shape of a `params` bag at `navigate()`, `canNavigateTo()`, `isActiveRoute()` and `buildPath()`, and of a `search` bag at those four and at `buildPathResolved()`, `forwardState()`, `makeState()` and `buildNavigationState()`; the states `areStatesEqual()` compares; the dependencies passed to `getDependenciesApi(router).setAll()` and `cloneRouter()`; the patch of `getRoutesApi(router).update()`; and the object a plugin factory returns to `usePlugin()`.
- A readable argument gets the same verdict as before, and the refusal of a readable invalid one carries no `cause`.
- The check of `navigateToState()` reads each field of the `State` once, so its refusal describes the value it judged.
