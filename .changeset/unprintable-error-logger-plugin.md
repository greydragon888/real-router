---
"@real-router/logger-plugin": patch
---

Close the group of a transition whose error Node's console cannot print (#3244)

In Node, `console.error` throws when it is handed an error it cannot print, such as an `Error` whose `cause` is a revoked `Proxy`. The plugin's line about the failed transition threw with it and left the transition's console group open, so everything logged until the next transition ended was indented under it. The group now closes with the transition that failed.
