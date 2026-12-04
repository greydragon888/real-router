---
"@real-router/validation-plugin": patch
---

Build the list of top-level routes with `Array.from` for `eslint-plugin-unicorn` 80; behavior is unchanged (#3085)

The list the retrospective pass reads is mapped from the tree's top-level names in one `Array.from` call instead of a push loop.
