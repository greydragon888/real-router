---
"@real-router/ssr-utils": minor
---

`completeHydration()` rejects for an address that cannot be read, also when the application has left the server's page (#3017)

An application can navigate before the step runs, by a redirect to sign in, for one. The step then moved nothing and resolved, so an address the route's `decodeParams` refuses went unnoticed. It now reads the address and rejects with the error the callback threw. `onTransitionError` hears it, and the router logs it once as `Unexpected navigation error`. The router stays where the application took it.

**Breaking Change:**

- A `completeHydration()` that resolved after such a navigation can now reject. The adapters call it without waiting, and nothing changes there. A call of your own that awaits it should catch the error.
- An adapter's `RouterErrorBoundary` shows its fallback for this error over the page the application went to, until the next navigation or a reset. Throw `noMatch()` from `decodeParams` for a value that is not the route's: the address then matches no route, and the step resolves.

When the address can be read, the step resolves as before. The callbacks of its route run one more time than they did.
