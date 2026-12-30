---
"@real-router/vue": minor
---

The adapter needs Vue 3.5.45 or later (#3433)

**Breaking Change:** the peer dependency is `vue` `>=3.5.45`, where it was `>=3.3.0`. On an earlier Vue a page change in a `<Transition mode="out-in">` can leave the screen empty: up to 3.5.43 when a `<RouteView>` with a `key` stands right in it, and up to 3.5.44 when the leave hook calls `done()` at once. What the adapter kept for Vue 3.3 and 3.4 is gone as well: there `createRouterPlugin` throws, for `app.onUnmount` came in 3.5.0.

**Migration:** update `vue` to 3.5.45 or later. With an earlier one npm refuses the install, pnpm and Bun warn. An application that stays on it keeps `@real-router/vue` 0.31.
