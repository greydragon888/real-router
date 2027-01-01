---
"@real-router/core": minor
---

Log about the routes of a call once core has accepted it (#2577)

Core logged two lines in the middle of a call, so a call that it then refused had logged them too:

- `createRouter`, `add` and `replace`: `Route "old" has both forwardTo and canActivate`, or `canDeactivate`.
- `update` during a navigation: `Updating route "old" while navigation is in progress`.

A call that core refuses logs neither of them now, with one exception. `createRouter` runs the guard factories after it has logged, so a factory that throws or makes no guard still leaves the line in the log.

**Breaking Change:** the line of `add`, `replace`, `update` and `remove` is the last thing that the call does. It follows the handlers of `subscribeChanges`, and in `replace` the page that the new table gives. It came before them. So a `logger.callback` finds the call done, and a test that expects the line before the event needs the other order.
