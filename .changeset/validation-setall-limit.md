---
"@real-router/validation-plugin": minor
---

Count for `maxDependencies` only what `setAll` stores (#3279)

Core stores no key whose value is `undefined`. This plugin counted it, and refused a bag that fits:

```ts
const router = createRouter(routes, { limits: { maxDependencies: 1 } });

router.usePlugin(validationPlugin());
getDependenciesApi(router).setAll({ api, cache: undefined });
// was: [router.setDependencies] Dependency limit exceeded (1). Current: 0, this batch adds 2.
```

Now core asks about each new key before it stores the first one, and this plugin refuses the key that does not fit. A refused call stores nothing, as before. Update core together with this plugin: an older core asks one key at a time, and keeps the keys before the refused one.

**Breaking Change:** the message says `this batch adds at least 3` where it said `this batch adds 4`. The number counts the new keys up to the one that does not fit.
