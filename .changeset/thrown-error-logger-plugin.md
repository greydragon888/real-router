---
"@real-router/logger-plugin": minor
---

Label an error that has no string `code` with its name, not with `undefined` (#3088)

The error line printed `Transition error: undefined` for an error of the application, such as a `TypeError` a `subscribeLeave` listener throws: only the router's own errors are sure to carry a `code`. It now reads `Transition error: TypeError`. An error with a string `code`, the application's own included, keeps it as its label.

`@real-router/core` now hands on what was thrown, so a guard's own error is labelled by the same rule, where its line read `Transition error: CANNOT_ACTIVATE`. A navigation that fails before its transition starts, as when a `forwardTo` callback throws, has a line too.

**Breaking Change:** a number is no longer a label. An `AbortError`, a `DOMException` whose `code` is `20`, was labelled `20` and is labelled `AbortError`. Change a log filter or an alert that matches the number, `undefined`, or `CANNOT_ACTIVATE` for a guard that throws: match the error's `code` or name.
