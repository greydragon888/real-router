---
"@real-router/rsc-server-plugin": patch
---

Consume the thenable an async `getResult` or loader factory answers with (#3113)

- `rscActionPluginFactory(getResult)`: a thenable `getResult` answers with — a
  promise of any realm, or any object, array or function with a callable `then`
  — is adopted by core's `adoptThenable`, consumed, and refused with
  `getResult must return an RscActionResult object or undefined (got Promise/thenable — wire your action result synchronously)`.
  Its rejection was unhandled, and a function or an array with a callable
  `then` was refused as `(got function)` or `(got array)` without its `then`
  being called.
- A loader entry takes a factory. An `async` function written there is refused
  at `usePlugin()` with
  `[@real-router/rsc-server-plugin] Async loader factories are not supported: the factory for route "<name>" returned a thenable. …`,
  where it was `factory for route "<name>" must return a function`, and its
  promise is consumed instead of leaving its rejection unhandled. A function the
  factory returns is the loader, and the plugin does not read it.
