---
"@real-router/core": minor
---

`getRoutesApi(router).get(name)` and the `subscribeChanges` payloads hand back the codec the application registered, not the router's wrapper (#2348)

- `get()`, a clone's `get()` and the routes of the `add`, `replace`, `remove` and `clear` payloads carry the `decodeParams` / `encodeParams` function you registered; `update`'s `patch` already did. The router keeps calling the codec through its wrapper — the channels stay when a codec answers nothing, and a thenable answer is refused (#3111) — and the `CODEC_ROUND_TRIP` diagnostic still hands its listener that wrapper.
- A codec read from `get()` or a payload and called directly is your function: an async one returns its promise, and one that answers nothing returns `undefined`.

**BREAKING CHANGE:** `@real-router/validation-plugin` reads routes through `get()`, so its retrospective pass at `usePlugin` now judges the codec you registered. An async codec registered before `usePlugin` is refused, as `add`, `replace` and `update` refuse it once the plugin is installed — and so is a synchronous codec whose own source names `__awaiter` (TypeScript output below ES2017 with an `async` function inside the codec). Compile such a codec for ES2017 or later, or move the async work out of it.
