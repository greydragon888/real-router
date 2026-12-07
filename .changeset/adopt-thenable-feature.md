---
"@real-router/core": minor
---

Publish `adoptThenable` from `@real-router/core/utils` (#3110)

A plugin that calls application code — a hook from route config, a loader, a
schema — may get back a thenable whatever the callback's type declares, and its
rejection is that callback failing. `adoptThenable(value)` is the function core
takes such a value with:

- it answers `undefined` for a value that is not an object or a function, or
  whose `then` is not callable;
- otherwise it reads `then` once, calls the function it read before it returns,
  and hands back a promise that settles as the thenable does; a throw from `then`
  before it calls `resolve` or `reject` rejects that promise;
- a read of `then` that throws — a getter, a `Proxy` trap — throws out of the
  call, so the `try` that catches the callback's synchronous throw catches it too.

```typescript
import { adoptThenable } from "@real-router/core/utils";

try {
  adoptThenable(hook(state))?.catch(report);
} catch (error) {
  report(error);
}
```
