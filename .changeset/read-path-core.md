---
"@real-router/core": minor
---

Add `PluginApi.readPath()` for a plugin that reads an address, and remove `PluginApi.emitTransitionError()` (#3017)

`getPluginApi(router).readPath(path)` reads an address the way `router.start()` reads its own, and answers `{ state, refused, navigate(options) }` before anything moves:

- `state` is what the address shows: the matched state, or the not-found page under `allowNotFound`.
- `refused` is what reading the address failed with: an error a callback threw, the route's `decodeParams` for one, or the refusal of a state that does not print. A plugin that only looks, as a preload does, needs no `catch`; `matchPath()` throws the same error.
- `navigate()` commits `state`. Without one it rejects, with `refused` or with `ROUTE_NOT_FOUND`, and `onTransitionError` hears the rejection, as it hears a failed `router.navigate()`.

**Breaking Change:** `emitTransitionError()` is gone. A plugin called it to report a URL no route matches, after it had matched the URL itself. Navigate the reading instead:

```diff
- const state = api.matchPath(path);
-
- if (state) {
-   await api.navigateToState(state, options);
- } else if (api.getOptions().allowNotFound) {
-   router.navigateToNotFound(path);
- } else {
-   api.emitTransitionError(new RouterError(errorCodes.ROUTE_NOT_FOUND, { path }));
- }
+ await api.readPath(path).navigate(options);
```

- `navigate(options)` rejects where `emitTransitionError()` only reported, so catch what it rejects with.
- Without options, the not-found page is committed as `router.navigateToNotFound()` commits it, and one already shown at this address stays. With options it is a transition, as for any other state: it rejects with `SAME_STATES` at the address already shown, and a URL plugin pushes a history entry unless the options say `replace: true`.
- An error of the plugin's own no longer reaches `onTransitionError`. Write it to `api.logger`.

Update `@real-router/browser-plugin`, `@real-router/hash-plugin` and `@real-router/navigation-plugin` along with core: under `allowNotFound: false` their earlier versions call the removed method for a URL no route matches.
