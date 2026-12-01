---
"@real-router/navigation-plugin": minor
---

`traverseToLast()` skips the history entries of the page the router shows (#3048)

`router.traverseToLast(name)` goes to the last history entry of `name` that is not the page the router shows. Besides the current entry, it now skips every entry whose navigation builds the path of that page, which core refuses as `SAME_STATES`: the same page with another fragment, or the same URL visited earlier. Such an entry was selected before, and the browser stayed. A "previous product" button on a product page whose tabs push fragment entries now reaches the previous product.

A page whose URL keeps a trailing slash under `trailingSlash: "preserve"` is not at the path its navigation builds: the navigation to an earlier entry at `/products/2/` builds `/products/2`, which core does not refuse, so that entry is still a destination, as before.

**Breaking Change:** INVARIANTS.md B7 said the lookup returns the last entry of the route other than the current one. With history `[home, users.list, users.view, users.list]` and the current entry the last `users.list`, the earlier `users.list` is now skipped, and `traverseToLast("users.list")` rejects with the plain `Error` `No history entry for route "users.list"`, thrown before any navigation starts. It rejected with a `RouterError` whose code is `SAME_STATES`, and core emitted `TRANSITION_ERROR` for it, which `RouterErrorBoundary`, logger-plugin and `events$` received.

**Migration:** code that checks `error.code === "SAME_STATES"` on a rejection of `traverseToLast()` handles the `No history entry for route` error instead: it carries no `code`, and no `TRANSITION_ERROR` announces it.
