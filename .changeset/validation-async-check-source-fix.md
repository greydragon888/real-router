---
"@real-router/validation-plugin": patch
---

Read a callback's source through the intrinsic `Function.prototype.toString` in the async checks (#3113)

The checks that refuse an async `decodeParams`, `encodeParams` or `forwardTo` —
at `add`, `replace`, `update` and in the retrospective pass at `usePlugin` —
and an async `canActivate` or `canDeactivate` factory at `update` read a
function's source through `Function.prototype.toString` captured when
the plugin loads, as core's `forwardTo` check does, instead of calling the
function's own `toString`, which is application code. A wrapper whose own
`toString` reports another function's source, such as a mimic-fn style
memoizer around a transpiled `async` function, is judged by its own source and
accepted; core refuses the async function inside it at its first call.
