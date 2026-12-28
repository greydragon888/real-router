---
"@real-router/svelte": minor
---

The adapter needs Svelte 5.57.1 or later (#2946)

**Breaking Change:** the peer dependency is `svelte` `>=5.57.1`, where it was `>=5.29.0`. `<RouteView>` relies on when Svelte runs a block again, which has changed within Svelte 5, and it is written and tested for 5.57.1 and later.

**Migration:** update `svelte` to 5.57.1 or later, the release that SvelteKit 3.7 asks for too. An application that stays on an earlier one keeps `@real-router/svelte` 0.28.
