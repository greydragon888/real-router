---
"@real-router/validation-plugin": minor
---

Reload through `PluginApi.matchPath` in the codec round-trip diagnostic, and report a reload that throws (#2386)

**Breaking Change:** two documented behaviours change.

- The codec round-trip diagnostic reloads a state's URL through
  `PluginApi.matchPath`, under the router's own options. The path is rebuilt
  as on a page load, so a route's `encodeParams` runs once more for each
  reload the diagnostic makes; under `rewritePathOnMatch: false` it does not.
- The retrospective pass at `usePlugin` no longer walks core's dependency
  record for getters, and the refusal
  `validateDependenciesStructure: dependency "<name>" must not use a getter`
  is gone: core refuses a getter at every dependency door. The pass still
  refuses a resolved limit that is not an integer.

A reload that throws is now reported, once per route and router, under the
route of the link and with the thrown value as the warning's argument; the
diagnostic swallowed it before. The navigation commits either way:

```text
[router] Route "<name>": a reload of the URL a link builds throws. The reload runs decodeParams and the forwardState interceptors over that URL; the error follows.
```

The plugin no longer imports `getInternals`, which `@real-router/core/validation`
no longer exports.

**Migration:** none is required. An encoder with side effects sees the extra
call.
