---
"@real-router/core": patch
---

`navigate()` and `navigateToState()` reject, rather than throw, when reading your object throws (#3199)

`router.navigate()` read the `name`, `params` and `search` of a descriptor (`navigate({ name, params, search })`), and `getPluginApi(router).navigateToState()` the `name` and `params` of the `State` it was given, before the point where the method turns a failure into a rejection. A getter or `Proxy` that threw there left the method synchronously, past the caller's `.catch()`. It now rejects the promise with that error, unchanged, and the logger writes `Unexpected navigation error` once, as it already did for a getter that throws inside the `params`, `search` or `opts` bag. A call left without `await` raises no unhandled rejection.

- The channel check, which refuses a declared query key in `params`, no longer throws when it cannot ask the bag whether it holds a key: a `Proxy` whose `getOwnPropertyDescriptor` trap throws, on a route that declares query params. It reports nothing, as it already did when reading a value throws, and the copy of the bag decides: a key whose read throws there rejects with that error, and a bag that lists no keys navigates as an empty one. `canNavigateTo()` answers for such a bag instead of throwing, and `findMisChanneledKey` (`@real-router/core/validation`) returns `undefined`.
- `navigateToState(undefined)` and `navigateToState(null)` without `@real-router/validation-plugin` reject with their `TypeError` instead of throwing it.
- Unchanged, and still synchronous: `navigate()` with a readable `params` bag carrying a declared query key (`TypeError`), `REENTRANT_NAVIGATION`, `DISPOSED`, and the refusals of `@real-router/validation-plugin`'s entry checks, which include an argument they cannot read (#3240).
