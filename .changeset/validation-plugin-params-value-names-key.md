---
"@real-router/validation-plugin": minor
---

Name the key of a params value the checks refuse (#3240)

A params bag that is a plain object but holds a value the plugin refuses — `NaN`, `Infinity`, a function, a class instance, a cycle — was refused as if the bag were not a plain object: `[router.navigate] params must be a plain object, got object`. The refusal now names the key and what its value is.

- `navigate()`, `canNavigateTo()`, `buildPath()` and `buildPathResolved()`: `[router.navigate] param "id" is NaN — use a string, a boolean, a finite number, null, a Date, or an array or plain object of those.`, headed by the method called.
- `navigateToState()`: `Invalid state.params: param "id" is NaN. Expected a string, a boolean, a finite number, null, a Date, or an array or plain object of those.`; `makeState()`: `Invalid params: …`; `forwardState()`, `buildNavigationState()`, `matchPath()` (the params `decodeParams` returned) and `navigateToDefault()` (the default params): `Invalid routeParams: …`.
- `areStatesEqual()`: a state refused only for a `params` value reports `Invalid state1.params: param "id" is NaN. …` (`state2.params` for the second state) where it reported `Invalid state1: object. Expected State object.` Update a test or a log filter that matches the old text for such a state.
- A bag that is not a plain object, and one whose read throws, keeps its message. The refusal is the same `TypeError` on the same channel.
