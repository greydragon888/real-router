---
"@real-router/rsc-server-plugin": patch
---

Remove code the plugin never runs (#3290)

The loader plugin this package shares with `@real-router/ssr-data-plugin` no longer checks that the two namespaces of a deferred channel are set together: this plugin sets neither, and `ssr-data-plugin` sets both. The plugin's behaviour is unchanged.
