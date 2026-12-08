---
"@real-router/lifecycle-plugin": patch
---

Refuse an async function written in place of a hook factory, and consume its promise (#3113)

A hook field takes a factory, `(router, getDependency) => hook`. An `async`
function written there returned a promise, which the plugin cached as the hook:
every matching transition logged `hook is not a function`, and the promise's
rejection was unhandled. TypeScript rejects that form; JavaScript code or an
`any`-typed factory reached it.

The compile now throws
`[@real-router/lifecycle-plugin] Async hook factories are not supported: the <hook> factory of route "<name>" returned a thenable. A hook factory returns its hook synchronously; an async hook is the function it returns.`,
logged as `Error in <hook> hook of route "<name>":`, as every failed compile
is. The promise is consumed and its reason dropped. A failed compile is not
cached, so the factory runs again on every transition that fires the hook, as a
throwing factory does. A function the factory returns is the hook, and the
plugin does not read it.
