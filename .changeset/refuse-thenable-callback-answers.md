---
"@real-router/core": minor
---

Refuse a thenable where core takes a callback's answer synchronously (#3111)

Core calls a `forwardState` interceptor, the `defaultRoute` / `defaultParams` /
`defaultSearch` callbacks, a route's `decodeParams` / `encodeParams`, a
`forwardTo` callback and a guard factory synchronously, so a promise one of them
returned was taken as its answer, and the promise's rejection was left unhandled
— under Node's default policy, that ends the process. TypeScript rejects each of
these async forms; JavaScript code, an `any`-typed callback or a config
assembled at runtime reached them. Such an answer is now refused with a
`TypeError` that names the callback, the promise is consumed, and its reason is
dropped. The refusal ends the call as the callback's own throw does, and a door
that swallows that throw swallows the refusal too:

- **Option callbacks.** `navigateToDefault()` rejects with
  `[router.navigateToDefault] Async option callbacks are not supported: <option> returned a thenable. …`,
  logged as `Unexpected navigation error`, and the options after the refused one
  are not resolved. An async `defaultParams` or `defaultSearch` had its answer
  dropped: the navigation failed on a missing required param or went ahead
  without the values.
- **Guard factories.** A factory that returns a thenable — an `async` guard
  passed where the factory goes, `addActivateGuard(name, async () => true)` or a
  route's `canActivate: async () => true` — throws
  `[router.canActivate] Async guard factories are not supported: … an async guard is the function it returns.`
  (`canDeactivate` alike) wherever the factory is compiled.
- **`forwardTo` callbacks.** A callback that returns a thenable — a plain
  function; an `async` one is still refused at registration — throws
  `[router] Async forwardTo callbacks are not supported: the forwardTo of route "<name>" returned a thenable. …`,
  naming the route whose callback answered. A later hop of a chain threw
  `Route "[object Promise]" does not exist`.
- **`forwardState` interceptors.** `navigate` rejects with the `TypeError` and
  logs it; it rejected `ROUTE_NOT_FOUND` and emitted `$$error`. `matchPath`,
  `buildPath` and `buildNavigationState` throw it; they answered a state with
  no `name`, threw `'undefined' is not defined` and answered `undefined`.
  `canNavigateTo` still answers `false`, now with its warning.
- **Codecs.** An async `decodeParams` is no longer skipped: `matchPath` throws,
  `start()` on its URL rejects where it resolved with the params undecoded,
  `getRoutesApi(router).get(name).decodeParams` throws, and
  `getRoutesApi(router).replace()` throws after the swap, the state kept. An
  async `encodeParams` is no longer skipped either: `buildPath`, `makeState` and
  `buildNavigationState` throw and `navigate` rejects where they built the path
  from the input; `canNavigateTo` answers `false`, `start()` and `matchPath` keep
  the source path instead of rebuilding it, and an adapter's `<Link>` renders
  without an `href`, logging `Route "<name>" is not defined`.
- **A param value's `toString`.** One that returns a thenable compares as
  before; the thenable's `then` is called once, and its rejection is consumed.
- **`forwardTo`'s async check at registration** reads the callback's source
  through `Function.prototype.toString` captured at load, rather than through
  the callback's own `toString`, so neither that method nor a later replacement
  of the intrinsic decides whether a transpiled `async` callback is refused.

**Breaking Change:** documented behaviour changes for a thenable answer. An
async `defaultRoute` callback rejects with the `TypeError` above, which has no
`code`, instead of `RouterError(ROUTE_NOT_FOUND)`; a guard factory that returns
a thenable throws the async-factory refusal instead of
`Factory must return a function, got object`; a `forwardTo` callback that
returns a thenable throws the async-`forwardTo` refusal instead of
`forwardTo callback must return a string, got object`; and an async codec, whose
answer reached the matcher verbatim and so left both channels as handed, is
refused.

**Migration:** return the answer synchronously — load what a callback needs
before the router reads it, for example into a dependency. A guard written in
place of its factory gets the factory around it:

```diff
- lifecycle.addActivateGuard("admin", async () => isAllowed());
+ lifecycle.addActivateGuard("admin", () => async () => isAllowed());
```
