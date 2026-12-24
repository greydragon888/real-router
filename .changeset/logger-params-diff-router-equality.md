---
"@real-router/logger-plugin": minor
---

List a param as changed only when the router tells its two values apart (#3171)

On a navigation that stays on its route, the `params` and `search` lines compared the old and the new value of each key with `!==`. A new array of the same elements, or `page: "1"` after the `1` parsed from the URL, was listed under `Changed`. The lines now compare values as `router.areStatesEqual(from, to, false)` does, by the rule the plugin imports from `@real-router/core/validation`:

- Arrays compare element by element, plain objects by their JSON text, dates by time. A number or a boolean equals its text, and an array of one element equals that element.
- A channel with no other difference prints no line, as on a `reload` with the same filters.

**Breaking Change:** the documentation called the comparison shallow, and it no longer is. A key whose value changed only its form — `1` → `"1"`, `"a"` → `["a"]`, a new plain object of the same JSON text, a new `Date` of the same time — is not listed, even where the two forms print different URLs, for example `?tags=a` and `?tags[]=a` under `arrayFormat: "brackets"`.

**Migration:** code that reads such a change from the log takes it from the second argument of the `Transition:` call, `{ from, to }`, whose states hold the raw values. In text captured from Node, an array or an object inside them prints as `[Array]` or `[Object]`.
