---
"@real-router/core": patch
---

Reorder relative imports for `eslint-plugin-import-x` 4.19; behavior is unchanged (#3089)

Imports from a parent directory now come before imports from the same directory, and the root entry drops three `eslint-disable` comments for `import-x/export` that the rule no longer needs.
