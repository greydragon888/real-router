---
"@real-router/core": patch
---

An error that Node's console cannot print no longer breaks the call that reports it (#3244)

In Node, `console.error` throws when it is handed an error it cannot print, such as an `Error` whose `cause` is a revoked `Proxy`. The router's line about such an error threw with it:

- When a listener or a plugin hook threw the error, `navigate()` and `start()` rejected with the console's `TypeError`, `stop()` and the routes API's `add()` threw it, and the listeners after that one heard nothing, even where the navigation had committed. The same error thrown by the logger's `callback` did the same.
- When an async listener or `callback` rejected with it, or a `subscribeLeave` listener threw it, an unhandled rejection was left, which ends a Node process.

The line is now written again, with what the console threw in place of the error, and the router goes on as it does after any other error it reports.
