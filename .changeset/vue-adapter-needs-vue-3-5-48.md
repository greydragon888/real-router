---
"@real-router/vue": minor
---

The adapter needs Vue 3.5.48 or later (#3433)

**Breaking Change:** the peer dependency is `vue` `>=3.5.48`, where it was `>=3.3.0`. On an earlier Vue a page can fail to show as the route changes: up to 3.5.44 a `<Transition mode="out-in">` can leave the screen empty, and on 3.5.44 and 3.5.45 a page that comes back while it leaves a `<Transition>` can stay out of sight. What the adapter kept for Vue 3.3 and 3.4 is gone as well: there `createRouterPlugin` throws, for `app.onUnmount` came in 3.5.0.

**Migration:** update `vue` to 3.5.48 or later. With an earlier one npm refuses the install, pnpm and Bun warn. An application that stays on Vue 3.5 below 3.5.48 keeps `@real-router/vue` 0.31.1. On Vue 3.3 and 3.4 it keeps 0.31.0.
