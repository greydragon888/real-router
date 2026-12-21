---
"@real-router/react": patch
---

Remove the defaults of the internal active-route hook that no use of the adapter reaches (#3290)

- The hook behind the active state of `<Link>` and `<InkLink>` no longer defaults its `strict` and `ignoreQueryParams` arguments. Both components default their own `activeStrict` (`false`) and `ignoreQueryParams` (`true`) props and always pass a boolean, so the active state of a link is unchanged.
