---
"@real-router/core": minor
---

Remove `getUrlParams` from `PluginApi` (#2578)

**Breaking Change:** `getPluginApi(router).getUrlParams(name)` is gone. Update `@real-router/persistent-params-plugin`, `@real-router/ssr-data-plugin` and `@real-router/rsc-server-plugin` together with core. npm does not ask for that, because their released versions accept this core. Over it they throw `getUrlParams is not a function`:

- `persistent-params-plugin` in `navigate` and `buildPath`, on `{ lang: undefined }` in the path params. `canNavigateTo` answers `false` there.
- `ssr-data-plugin` and `rsc-server-plugin` in `completeHydration()`, where the address differs from the page of the server in the query alone.

A plugin of your own can ask `getDeclaredQueryNames(name)` which names the route takes in `search`. The default path params of the route are in `makeState(name, {}, {}, "/").params`.
