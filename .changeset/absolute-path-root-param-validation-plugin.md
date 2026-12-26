---
"@real-router/validation-plugin": patch
---

Accept an absolute path that repeats the param of the root path (#2570)

Under a root path with a param, such as `setRootPath("/:lang")`, `add` and `replace` refused every absolute (`~`) path, `~/login/:lang` included. That route works, and it is accepted now.

A `~` path that leaves `:lang` out is still refused, by `@real-router/core` and with its words: an `Error` that begins with `[router] Path "~/login" of route "login" drops ':lang'`, where this plugin threw a `TypeError`.
