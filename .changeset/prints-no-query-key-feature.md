---
"@real-router/core": minor
---

Add `printsNoQueryKey` to `@real-router/core/validation`: whether the query string prints no key for a value (#3037)

`printsNoQueryKey(key, value, queryParams?)` answers `true` when core's query-string build prints no key for `key` holding `value` under the `queryParams` format: an empty array in every `arrayFormat`, `null` under `nullFormat: "hidden"`, an array of only nulls under `nullFormat: "hidden"`, or `undefined`. It asks the build itself, so a package that compares a built URL with the values it was built from reads the rule the URL is printed by rather than a copy of it. `@real-router/validation-plugin` and `@real-router/ssr-utils` read it there.

- `queryParams` may be partial, as `getPluginApi(router).getOptions().queryParams` returns it for a router created with a partial bag: the defaults fill the rest.
- A value the build refuses, such as an object or a `Date` inside an array, answers `false`: it is refused, not erased. An unknown `arrayFormat` or `nullFormat` still throws.
