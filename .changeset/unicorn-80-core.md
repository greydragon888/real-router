---
"@real-router/core": patch
---

Rewrite three internal conditions for `eslint-plugin-unicorn` 80; behavior is unchanged (#3085)

The route-tree builder states its leading-slash condition without negations, and the query-separator scan and the logger-config key check compare through `.includes()`.
