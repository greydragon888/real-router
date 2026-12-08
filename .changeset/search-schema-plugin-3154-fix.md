---
"@real-router/search-schema-plugin": minor
---

The schema is handed the query channel alone, `search`, and the params bag passes through untouched (#3154).

The schema was handed every key of the params bag that names no path slot — the application's own data, a `forwardTo` hop's `defaultParams` — and its verdict was written back there. So `strict: true` deleted application data from `state.params`, and a strict schema (`z.strictObject`) rejected the whole query over a key the router never prints as a query (#1553).

**Breaking:** a schema no longer validates or rewrites keys of the params bag. Pass query values in `search`: the third argument of `navigate()` and `buildPath()`, `routeSearch` on a link.

- The schema and `onError` are handed the query alone, and what they return is the query: a key `onError` adds is written to `search`, never to `params`.
- `strict: true` keeps every key of `state.params`, and a name in both bags keeps its own value in each.
- A schema's `.default()` for a key the application passes only in the params bag now fills the query: `state.search` and the URL carry it under the default `queryParamsMode: "loose"`. A schema that requires such a key rejects the query. The same holds for `buildPath(name, { …, q })` with `q` declared as a query param, the retired single-bag spelling: the href prints the schema's default, or the restored `defaultSearch` value, for `q`.
- A removal marker (`{ q: undefined }`) in the params bag no longer makes the router throw a `TypeError` when the schema defaults `q`: the default fills the query, as it does for the same marker in `search`, and `navigate()` and `buildPath()` agree.
- A query param of the target route in the params bag — from a `forwardTo` hop's `defaultParams`, from the caller of a `forwardTo` route, from an inner `forwardState` interceptor, or from a plugin's own `PluginApi.forwardState` call — is refused whatever the schema answers, as it is without this plugin: the router throws its `TypeError`, and `canNavigateTo` answers `false`. The plugin used to drop such a key first when the schema rejected its value, or under `strict: true` when the schema does not output it.
- With `persistent-params-plugin` registered after this plugin and `strict: true`, a value in the params bag that plugin refuses, such as `null`, an object or an array, now reaches it and throws its `TypeError`, as without this plugin.
