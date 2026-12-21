---
"@real-router/validation-plugin": patch
---

Refuse a `queryParams` key that only `Object.prototype` answers to, and remove checks no input through the plugin reaches (#3290)

- The retrospective pass at `usePlugin` refuses a `queryParams` key such as `toString` or `constructor` as an unknown option, as it refuses any other key `QueryParamsOptions` does not declare: `Invalid "queryParams.toString": unknown option`. It accepted such a key before, because the check asked the prototype chain as well as the bag's own keys.

The removed checks each sat behind a refusal that runs first, so the plugin refuses the same inputs with the same messages as before:

- The retrospective pass no longer checks route names and paths, `forwardTo` cycles and chain depth, or a `forwardTo` target a second time. Core refuses each of these at every door that populates the route table.
- The options checks no longer judge the options bag itself, or the prototype of a `limits`, `defaultParams` or `defaultSearch` bag: core stores its own plain copy of each. A limit that is a non-integer number is refused, as before, by the check of the resolved limits that runs earlier in the same pass.
- The batch checks of `add` and `replace` no longer repeat the route-object, parent and guard-function checks that refuse before them.
