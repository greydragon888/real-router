---
"@real-router/ssr-data-plugin": minor
---

Refuse an async loader factory as one, and adopt deferred values by core's `adoptThenable` (#3113)

- A loader entry takes a factory, `(router, getDependency) => loader`. An
  `async` function written there is refused at `usePlugin()` with
  `[@real-router/ssr-data-plugin] Async loader factories are not supported: the factory for route "<name>" returned a thenable. A loader factory returns its loader synchronously; an async loader is the function it returns.`,
  and its promise is consumed; its rejection was unhandled. TypeScript rejects
  that form. A function the factory returns is the loader, and the plugin does
  not read it.
- `defer()` reads a deferred value's `then` once and calls what it read. A
  `then` that answered no function on its second read made `defer()` throw a
  `TypeError` and left the value's rejection unhandled.
- `injectDeferredScripts` adopts each deferred value through the same function.
  A promise whose `constructor` getter throws settles as `__rrDeferError__`,
  where the stream errored. An already-settled promise's settle script can land
  after the first HTML chunk rather than before it; the order between deferred
  entries is unchanged.

**Breaking Change:** the refusal of an async loader factory changes its
message, from `[@real-router/ssr-data-plugin] factory for route "<name>" must return a function`
to the `Async loader factories are not supported` message above. Update a test
that matched the old message for that input to the new one.
