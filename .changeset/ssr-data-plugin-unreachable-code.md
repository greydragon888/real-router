---
"@real-router/ssr-data-plugin": patch
---

Remove code no use of the plugin reaches (#3290)

- `ssrDataPluginFactory` hands the loader plugin it shares with `@real-router/rsc-server-plugin` its deferred channel as one setting, so the check that the channel's two namespaces were set together goes: the factory always sets both. The plugin claims, writes and releases the same four namespaces.
- The client registry of deferred values always receives the plugin that asks it for a key, and no longer checks for a request without one. A key two routers on one page share warns as before.
