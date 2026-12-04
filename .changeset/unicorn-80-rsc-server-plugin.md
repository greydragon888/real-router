---
"@real-router/rsc-server-plugin": patch
---

Rewrite an internal condition of the shared SSR loader factory for `eslint-plugin-unicorn` 80; behavior is unchanged (#3085)

`createSsrLoaderPlugin` states its deferred-channel condition without negations.
