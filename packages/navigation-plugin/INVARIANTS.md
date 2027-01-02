# Navigation Plugin Invariants

This document lists all invariants that must hold in `@real-router/navigation-plugin` for property-based testing. Each invariant is categorized by concern area and marked as either **PBT-testable** (property-based testing with random inputs) or **example-based** (requires specific scenarios).

## A. Bidirectional Sync Invariants

### A1. Router→Browser Sync Completeness
**Category:** Bidirectional Sync  
**Testable:** Example-based  
**Description:** After `onTransitionSuccess`, the browser URL must match the router state exactly.

**Precondition:**
- Router has completed a transition to state `S`
- `onTransitionSuccess(S, fromState, navOptions)` has been called

**Postcondition:**
- `browser.getLocation()` returns a path that matches `S.path`
- `navigation.currentEntry.getState()` contains `{ name: S.name, params: S.params, search: S.search, path: S.path }` — the entry state is two-channel since RFC-4 M2 (#1548); the recovery writer was the last one still omitting `search` (#1586)
- If `navOptions.replace === true`, history was replaced (not pushed)
- If `navOptions.replace === false`, history was pushed

**Why it matters:** Prevents URL/state desync where browser shows one URL but router thinks it's elsewhere.

---

### A2. Browser→Router Sync Completeness
**Category:** Bidirectional Sync  
**Testable:** Example-based  
**Description:** When a navigate event fires, the router must transition to the matching state.

**Precondition:**
- Browser fires a navigate event with `destination.url = "/users/123"`
- Router has a route that matches this path

**Postcondition:**
- `router.navigate()` is called with the matched route name and params
- Router transitions to the matched state
- `router.getState().path` equals the extracted path from the URL

**Why it matters:** Prevents browser-initiated navigations (back/forward, link clicks) from being ignored.

---

### A3. Roundtrip Invariant
**Category:** Bidirectional Sync  
**Testable:** PBT-testable  
**Description:** A roundtrip navigation must preserve state: `router.navigate(X) → onTransitionSuccess → browser state = X → navigate event → handler → router state = X`.

**Precondition:**
- Router is at state `S1`
- Call `router.navigate("users.view", { id: "123" })`

**Postcondition:**
- `onTransitionSuccess` fires with state `S2 = { name: "users.view", params: { id: "123" }, ... }`
- Browser URL is updated to match `S2`
- Browser history entry state is `{ name: "users.view", params: { id: "123" }, search: {}, path: "/users/123" }`
- If we simulate a navigate event from this entry, router transitions back to `S2`

**Why it matters:** Ensures no information loss during sync cycles.

---

### A4. Hash Preservation — Tri-State Contract (#532)
**Category:** Bidirectional Sync
**Testable:** Example-based
**Description:** `opts.hash` on `router.navigate` / `router.buildUrl` / `router.replaceHistoryState` follows tri-state semantics. The previous "preserve on same path, clear on cross path" heuristic was removed in plugin v0.7.0.

**Precondition:**
- Current URL is `/users#section`

**Postcondition (by `opts.hash` value):**
- `opts.hash === undefined` (or omitted) → **preserve** the current fragment, regardless of whether the target path equals the source path. `router.navigate("home")` from `/users#section` lands on `/home#section`.
- `opts.hash === ""` → **clear** the fragment. `router.navigate("home", {}, undefined, { hash: "" })` lands on `/home`.
- `opts.hash === "value"` (non-empty string) → **set** the fragment. `router.navigate("home", {}, undefined, { hash: "footer" })` lands on `/home#footer`. Decoded form (no leading `#`); the plugin encodes per RFC 3986 (`encodeHashFragment`).

`state.context.url.hashChanged` is `true` only when the resolved hash differs from the previous transition's published hash (`fromState.context.url.hash`), or when the browser brings the page the router shows another fragment than its entry has (A10). Subscribers should branch on `hashChanged`, not on the overloaded `force` flag.

**Initial transition (no `fromState`):** the plugin reads `location.hash` lazily via `getDecodedHash(browser)` in `onTransitionSuccess`, so F5 on `/page#anchor` preserves the fragment without explicit priming.

**Why it matters:** Preserves user scroll position and anchor links across **any** programmatic navigation by default. Tri-state replaces the legacy `shouldPreserveHash` heuristic — there is no longer a "hash dropped on cross-path navigation" case.

---

### A5. A Browser Navigation Leaves One Entry, at the Router's URL (#2744)
**Category:** Bidirectional Sync  
**Testable:** Example-based + PBT  
**Description:** A navigation the browser starts adds at most one entry, and the current entry carries the router's URL, also when the router rewrites the URL the browser committed.

**Precondition:**
- A push, a replace or a traversal the browser starts, to a URL the router rewrites: a `forwardTo` source, a trailing slash `trailingSlash: "never"` strips, a query `defaultSearch` adds
- The router lands on another route, or already shows that route (`SAME_STATES`), and no newer navigation aborts this one

**Postcondition:**
- A push leaves one entry after the one it started from, in place of the entries that were ahead of it; a replace or a traversal adds none
- `currentEntry.url` is the router's URL for `router.getState()`, with the fragment the navigation carried as `state.context.url.hash`

**Test:** the rewrites, arcs and fragments one by one in `tests/functional/browser-push-rewritten-url-2744.test.ts`; `tests/property/history-model.properties.ts` holds the push of a `forwardTo` source (`browserPush`) under random sequences.

**Why it matters:** The browser commits an intercepted navigation's entry before the router runs. An entry the plugin does not rewrite keeps a URL the router does not hold, and a push on top of it leaves a second entry that the first Back lands on.

---

### A6. A Browser Navigation Gets the Browser's Scroll, at the Router's URL (#2751)
**Category:** Bidirectional Sync  
**Testable:** Example-based + PBT  
**Description:** A navigation the browser starts and the router takes ends with the scroll the browser applies when a navigation finishes, also when the router rewrites the URL the navigation was given.

**Precondition:**
- A push, a replace or a traversal the browser starts, to the router's own URL or to one it rewrites — a `forwardTo` source, a trailing slash `trailingSlash: "never"` strips, a query `defaultSearch` adds, among others
- The router arrives — the transition commits, the router answers `SAME_STATES`, or `navigateToNotFound()` lands — and no newer navigation cancels this one before it does
- No other listener intercepted the navigation with `scroll: "manual"`
- For a traversal, `history.scrollRestoration` is not `"manual"` when its navigate event fires (A7)
- For a push or a replace through the History API, the URL changes the path or the query of the entry it leaves (A8)

**Postcondition:**
- The browser applies the navigation's scroll once, at the URL the document then shows: the router's, or the one an app wrote as the router landed
- In a browser with precommit handlers, a navigation that leaves the document commits the router's URL, and the plugin's write does not abort it

**Test:** the arcs, rewrites and controls in `tests/functional/rewritten-url-scroll-2751.test.ts`, on a `MockNavigation` whose `scrolls` records each scroll the browser applies; `tests/property/history-model.properties.ts` asserts it under random sequences for every `browserPush`, for every `historyPush` that changes the path or the query, and for every `back()` and `forward()` while the sequence's mode is `"auto"`.

**Why it matters:** The plugin's write of the router's URL after the transition is a navigation of its own. It aborts the browser's, and the browser skips the scroll — to the top, to the fragment, to the position a traversal restores — so the new route shows where the old page was scrolled. On a traversal, the position itself comes back in Chromium only; Firefox and WebKit end at the top (measured on Firefox 155 and WebKit 26.6).

---

### A7. A Traversal in a Page That Restores Its Own Scroll Gets None from the Browser (#3036)
**Category:** Bidirectional Sync  
**Testable:** Example-based + PBT  
**Description:** A traversal the plugin intercepts in a document whose `history.scrollRestoration` is `"manual"` gets no scroll from the browser, and the plugin asks for none: the page declared that it restores the position itself.

**Precondition:**
- A traversal the browser starts and the plugin intercepts — onto a route, onto an entry no route matches with `allowNotFound`, onto a URL the router rewrites, or onto an alias of the route it shows
- `history.scrollRestoration` is `"manual"` when its navigate event fires

**Postcondition:**
- The intercept carries `scroll: "manual"`, and the plugin calls no `event.scroll()` for it, also when a write aborts it as the router lands
- A mode the page sets after the navigate event changes neither
- A push and a replace keep the browser's scroll under either mode (A6), unless they only write the history (A8)

**Test:** `tests/functional/manual-scroll-traversal-3036.test.ts` owns the arcs, the pushes, a mode the page changes after the event fires, and a document without `history`; `tests/property/history-model.properties.ts` switches the mode between random pushes, Backs and Forwards.

**Why it matters:** Chromium and Firefox scroll an intercepted traversal whatever the mode, and Chromium does so after the page's own scroll: Back in mode `"top"` of an adapter's `scrollRestoration` ended where the page was left (measured on Chromium 153 and Firefox 157). Under the History API, `"manual"` already turns the browser's traversal scroll off.

---

### A8. A History API Write That Keeps the Path and the Query Gets No Scroll (#3036)
**Category:** Bidirectional Sync  
**Testable:** Example-based + PBT  
**Description:** `history.pushState()` or `replaceState()` at the path and the query of the entry it leaves — the state of a history-backed modal, the fragment a scroll-spy writes — gets no scroll from the browser under either mode, as under the History API.

**Precondition:**
- A push or a replace that stays in the document, is no fragment navigation (`hashChange` is `false`) and comes from no link (`sourceElement` is `null`)
- Its URL has the path and the query of the entry it leaves; the fragment may differ

**Postcondition:**
- The intercept carries `scroll: "manual"`, and the plugin calls no `event.scroll()` for it
- A fragment navigation, a link to the URL with the fragment it has, and a write that changes the path or the query keep the browser's scroll (A6)
- `location.href` or `navigation.navigate()` to the URL with the fragment it has meets the precondition as well, and gets no scroll
- A custom `NavigationBrowser` with no current entry leaves a write the browser's scroll: nothing tells the path and the query it leaves

**Test:** `tests/functional/history-write-scroll-3036.test.ts` owns the writes, the controls under both modes and a browser with no current entry; `tests/property/history-model.properties.ts` asserts no scroll for every `historyPush` that keeps the path and the query.

**Why it matters:** The History API scrolls no write, and the browser scrolls a navigation the plugin intercepts when it finishes. Without the rule, opening a history-backed modal moves the page to the top, every scroll-spy write moves it to the anchor, and in modes `"restore"` and `"top"` Back from the modal stays at the top (measured on Chromium 153, Firefox 157 and WebKit 27.2).

---

### A9. The Focus Ends Where browser-plugin Leaves It (#3354)
**Category:** Bidirectional Sync
**Testable:** Example-based + PBT
**Description:** Navigations leave the focus where it is, unless one of them would have loaded a document: then the browser resets it once, as the load does.

**Precondition:**
- The plugin intercepts the navigations: its own writes and traversals, and those the browser starts
- No listener that runs after the plugin's names `focusReset`

**Postcondition:**
- After the plugin's own write or traversal, a Back or Forward, `history.pushState()` or `replaceState()`, a link to a fragment no element has, the intercept has said `focusReset: "manual"` and the focus is where it was — also when the router refuses the navigation or no route matches it. The browser's scroll to a fragment an element has takes the focus along, whatever the option
- After a link, a GET form, `location.assign()` or `navigation.navigate()` that would load a document, or a link to a fragment an element has, the plugin has named no `focusReset`: the browser moves the focus to the first element with `autofocus`, or to the `<body>`, unless a listener that ran before the plugin's asked for `"manual"` or an element has got the focus since the navigation started
- A write that ends one of those before its reset names no `focusReset` either, whichever router of the page made it; the navigation after it does
- One of those that a traversal or a download ends, or that is cancelled, passes no reset on

**Test:** `tests/functional/focus-reset-3354.test.ts` owns the navigations of each kind, on a `MockNavigation` that resets the focus as the browser does; `tests/property/focus-reset.properties.ts` asserts the rule for random sequences of navigations that overlap, with guards that redirect, wait and refuse.

**Why it matters:** By default the browser moves the focus after every navigation a page intercepts. Then a search field that navigates on every input loses it at the first letter and keeps "c" of "cart" (measured on Chromium 159 and Firefox 159), and a `<select>` that navigates cannot be used from the keyboard.

---

### A10. A Navigation That Changes the Fragment of the Page Publishes It (#3354)
**Category:** Bidirectional Sync
**Testable:** Example-based + PBT
**Description:** A navigation of the browser that brings the page the router shows another fragment, or takes its fragment off, publishes that.

**Precondition:**
- A link, a traversal, `location.href` or `navigation.navigate()` to the router's path and query, wherever the browser stands: on the entry the router stands on, or on that of a navigation the router holds
- `history.pushState()` and `replaceState()` change the URL alone and publish nothing, so the entry the router stands on can have a fragment the router has not published

**Postcondition:**
- To another fragment than that entry has, an empty one or none included: one transition, and `state.context.url.hash` is the fragment of `currentEntry.url`, decoded
- To the fragment that entry has: no transition, and `state.context.url.hash` stays — a link to the section in view, a Back that closes a dialog

**Test:** `tests/functional/published-fragment-3354.test.ts` owns the arcs; `tests/property/published-fragment.properties.ts` asserts the rule for random sequences of links, traversals and writes over a navigation the router holds.

**Why it matters:** `event.hashChange` misses a link to the page without its fragment, in Chromium and Firefox, and a link to a part of the page while a slow page is loading. By it alone `state.context.url.hash` keeps the old fragment there, and a tab chosen by the fragment stays open at a URL that no longer names it.

---

## B. History Extensions Invariants

### B1. Entry-to-State Matching Correctness
**Category:** History Extensions  
**Testable:** PBT-testable  
**Description:** `entryToState()` must correctly match a history entry's URL to a router state.

**Precondition:**
- History entry has `url = "http://localhost/users/123?sort=name"`
- Router has route `users.view`: `{ name: "users", path: "/users", children: [{ name: "view", path: "/:id" }] }`

**Postcondition:**
- `entryToState(entry, api, base)` returns `{ name: "users.view", params: { id: "123" }, search: {}, path: "/users/123", ... }` under the default `queryParamsMode`
- If entry URL doesn't match any route, returns `undefined`
- If a callback of the entry's route throws on its URL, returns `undefined` and writes one `warn` with the error; it never throws (#3017). `noMatch()` from `decodeParams` is no match, without a line
- Base path is correctly stripped before matching
- The entry's query goes to matching with its path (#449): the default mode drops the undeclared `sort`, as above; `strict` matches no route (`undefined`); `loose`, or a route declaring `?sort`, puts it in `search` and `path`

**Why it matters:** History queries depend on accurate URL→state mapping.

---

### B2. peekBack Index Correctness
**Category:** History Extensions  
**Testable:** PBT-testable  
**Description:** `peekBack()` must return the state at `currentIndex - 1`.

**Precondition:**
- History has entries: `[home, users.list, users.view]`
- Current index is 2 (users.view)

**Postcondition:**
- `peekBack()` returns state for `users.list`
- If current index is 0, `peekBack()` returns `undefined`
- If `currentEntry` is null, `peekBack()` returns `undefined`

**Why it matters:** Enables "back button preview" UI.

---

### B3. peekForward Index Correctness
**Category:** History Extensions  
**Testable:** PBT-testable  
**Description:** `peekForward()` must return the state at `currentIndex + 1`.

**Precondition:**
- History has entries: `[home, users.list, users.view]`
- Current index is 1 (users.list)

**Postcondition:**
- `peekForward()` returns state for `users.view`
- If current index is at the end, `peekForward()` returns `undefined`
- If `currentEntry` is null, `peekForward()` returns `undefined`

**Why it matters:** Enables "forward button preview" UI.

---

### B4. hasVisited Monotonicity
**Category:** History Extensions  
**Testable:** PBT-testable  
**Description:** Once `hasVisited(routeName)` returns true, it must always return true (monotonic).

**Precondition:**
- Navigate to route `"users.view"`
- Call `hasVisited("users.view")` → returns `true`

**Postcondition:**
- All subsequent calls to `hasVisited("users.view")` return `true`
- Navigating to other routes doesn't change this
- Only `router.stop()` or history clear can reset it

**Why it matters:** Prevents false negatives in "have you visited this page?" checks.

---

### B5. getVisitedRoutes Uniqueness
**Category:** History Extensions  
**Testable:** PBT-testable  
**Description:** `getVisitedRoutes()` must return unique route names (no duplicates).

**Precondition:**
- Navigate: home → users.list → users.view → users.list → home

**Postcondition:**
- `getVisitedRoutes()` returns `["home", "users.list", "users.view"]` (or any permutation)
- No route name appears twice
- All returned names have at least one matching history entry

**Why it matters:** Prevents duplicate entries in visited routes list.

---

### B6. getRouteVisitCount Accuracy
**Category:** History Extensions  
**Testable:** PBT-testable  
**Description:** `getRouteVisitCount(routeName)` must equal the number of history entries matching the route.

**Precondition:**
- Navigate: home → users.list → users.view → users.list → home
- Count entries matching "users.list" = 2

**Postcondition:**
- `getRouteVisitCount("users.list")` returns `2`
- Count is consistent with `getVisitedRoutes()` (if route is in list, count > 0)
- Count is consistent with `hasVisited()` (if count > 0, hasVisited returns true)

**Why it matters:** Enables "visit count" analytics and UI features.

---

### B7. findLastEntryForRoute Correctness
**Category:** History Extensions  
**Testable:** PBT-testable  
**Description:** `findLastEntryForRoute()` must return the last entry matching the route that is not the page the router shows: neither the current entry nor an entry of that page. The page's path is read as an entry's URL is — `readPath`, then printed (`buildPathResolved`) — and an entry is of the page when its state prints the same path. A page that cannot be read so — no route matches its path, or a callback refuses it — keeps its own path. An entry that cannot be read is no candidate.

**Precondition:**
- History: `[/home, /users/view/1, /users/view/2, /users/view/2#reviews]`
- Current entry is the last one (index 3); the router shows `/users/view/2`
- Call `findLastEntryForRoute(entries, "users.view", ...)`

**Postcondition:**
- Returns the entry at index 1 (`/users/view/1`)
- Does NOT return the current entry (index 3), nor the entry at index 2, whose navigation builds `/users/view/2`
- If no other entry matches, returns `undefined`
- If every other matching entry is of the page, returns `undefined`: in `[/home, /users/list, /users/view/1, /users/list]` with the current entry at index 3, the entry at index 1 is skipped
- Under `trailingSlash: "preserve"`, a trailing slash does not make another page: with the router at `/users/view/2/`, an entry at `/users/view/2` or `/users/view/2/` is skipped (#3051)

**Why it matters:** Enables `traverseToLast()` to jump to the previous occurrence of a route. An entry of the page the router shows is no previous occurrence: a traversal onto it leaves the user on that page.

---

### B8. canGoBack Boundary Correctness
**Category:** History Extensions  
**Testable:** PBT-testable  
**Description:** `canGoBack()` must return true iff `currentIndex > 0`.

**Precondition:**
- History has 3 entries (indices 0, 1, 2)

**Postcondition:**
- At index 0: `canGoBack()` returns `false`
- At index 1 or 2: `canGoBack()` returns `true`
- If `currentEntry` is null: `canGoBack()` returns `false`

**Why it matters:** Prevents back button from being enabled when there's nowhere to go.

---

### B9. canGoForward Boundary Correctness
**Category:** History Extensions  
**Testable:** PBT-testable  
**Description:** `canGoForward()` must return true iff `currentIndex < entries.length - 1`.

**Precondition:**
- History has 3 entries (indices 0, 1, 2)

**Postcondition:**
- At index 0 or 1: `canGoForward()` returns `true`
- At index 2: `canGoForward()` returns `false`
- If `currentEntry` is null: `canGoForward()` returns `false`

**Why it matters:** Prevents forward button from being enabled when there's nowhere to go.

---

### B10. canGoBackTo Correctness
**Category:** History Extensions  
**Testable:** PBT-testable  
**Description:** `canGoBackTo(routeName)` must return true iff there exists an entry before current index matching the route.

**Precondition:**
- History: `[home, users.list, users.view, users.list]`
- Current index is 3 (last users.list)

**Postcondition:**
- `canGoBackTo("users.list")` returns `true` (entry at index 1)
- `canGoBackTo("users.view")` returns `true` (entry at index 2)
- `canGoBackTo("checkout")` returns `false` (no entry before current)
- At index 0, all `canGoBackTo()` calls return `false`

**Why it matters:** Enables "back to X" buttons only when X is actually in the back history.

---

### B11. traverseToLast State Consistency
**Category:** History Extensions  
**Testable:** Example-based + PBT  
**Description:** After `traverseToLast(routeName)`, the router must be at the entry B7 returns: the last entry matching the route that is not the page the router shows.

**Precondition:**
- History: `[home, users.list, users.view, users.list]`
- Current state is `users.view`
- Call `await router.traverseToLast("users.list")`

**Postcondition:**
- Router transitions to the last `users.list` entry (index 3)
- `router.getState().name === "users.list"`
- **The state that entry's URL matches is committed** — the state a Back onto that entry commits. Both channels (#1586): if its URL was `/users/list?tab=a`, then `getState().search` is `{ tab: "a" }` and `getState().path` carries the query. Under `trailingSlash: "preserve"`, the entry's trailing slash too (#3051): onto `/users/view/1/`, `getState().path` is `/users/view/1/`. The browser traverses to the entry's full URL either way, so committing only `params`, or a path rebuilt from the route, leaves the address bar and the router describing different paths.
- `router.peekBack()` returns `users.view`
- `router.peekForward()` returns `undefined`
- `state.context.navigation` has `navigationType: "traverse"` and `direction: "forward"`

**Test:** `tests/functional/traverse-to-last-entry-path-3051.test.ts` owns the entry paths; `tests/property/history-model.properties.ts` (`TraverseToLastCommand`) asserts the entry the browser reaches and `getState().path` under random sequences, trailing slashes included.

**Why it matters:** Enables jumping directly to a previous occurrence without stepping through intermediate entries.

---

### B12. traverseToLast Error Handling
**Category:** History Extensions  
**Testable:** Example-based + PBT  
**Description:** `traverseToLast()` must reject if no matching entry exists.

**Precondition:**
- History: `[home, users.list]`
- Call `await router.traverseToLast("checkout")`

**Postcondition:**
- Rejects with an `Error`, not a `RouterError`, whose message contains "No history entry for route"; nothing is thrown synchronously
- Router state is unchanged
- No record is staged: the refusal comes before `traverseToLast()` stages one
- Left unhandled, the refusal is reported once by the router's logger (`Unexpected traverseToLast error`) and is not an unhandled rejection; one handled before the calling code yields is not reported

**Test:** `tests/property/history-model.properties.ts` (`TraverseToLastCommand`) asserts the rejection and that neither the browser's entry nor `getState().path` moves, under random sequences. `tests/functional/traverse-to-last-unawaited-2848.test.ts` holds the type of the rejection, the report of an unhandled refusal and the silence of a handled one.

**Why it matters:** Prevents silent failures when trying to traverse to non-existent routes.

---

### B13. canGoBackTo Implies hasVisited
**Category:** History Extensions  
**Testable:** PBT-testable (model-based)  
**Description:** `canGoBackTo(routeName)` returning `true` implies `hasVisited(routeName)` is also `true`. The converse does not hold — a route may have been visited but only in forward history or as the current entry.

**Precondition:**
- Any navigation history sequence

**Postcondition:**
- For every route `r`: `canGoBackTo(r) === true` → `hasVisited(r) === true`

**Why it matters:** Ensures logical consistency between history query functions. A route cannot be reachable via back navigation if it was never visited.

---

### B14. getRouteVisitCount Monotonicity After Push
**Category:** History Extensions  
**Testable:** PBT-testable (model-based)  
**Description:** After a **push** navigation to route `r` (i.e., `navigationType === "push"` — no `replace`, not a no-op same-state), `getRouteVisitCount(r)` must grow by exactly 1. Replace and reload must not change the count.

**Precondition:**
- Current state: `getRouteVisitCount(r) === N`
- Model operation: `navigate(r, params)` producing a push entry

**Postcondition:**
- After the navigation: `getRouteVisitCount(r) === N + 1`
- After a `replace` navigation to `r`: count unchanged (replace overwrites the current entry, which may already match `r`)
- After a `reload` of `r` from state `r`: count unchanged (reload replaces the current entry)

**Why it matters:** Users treat `getRouteVisitCount` as an analytics counter. A push that failed to increment, or a replace that incremented, would skew all downstream metrics (session-length stats, "did the user visit X N-or-more times" guards).

---

### B15. Visit Count Sum Consistency
**Category:** History Extensions  
**Testable:** PBT-testable (model-based)  
**Description:** The sum of `getRouteVisitCount(r)` over all routes returned by `getVisitedRoutes()` must equal the number of matchable history entries — entries whose URL resolves to a route.

**Precondition:**
- Any navigation history sequence (possibly including entries with unmatchable URLs)

**Postcondition:**
- Let `M = |{ entry ∈ entries() : entryToState(entry) !== undefined }|` (matchable entries).
- Then: `∑ getRouteVisitCount(r) for r in getVisitedRoutes() === M`.

**Why it matters:** This glues the three history-query functions into one arithmetic identity. A bug in `getVisitedRoutes` (e.g., dropping routes at depth > 1) or in `getRouteVisitCount` (e.g., off-by-one on the current entry) surfaces here, not in isolated property tests. Unmatchable entries are excluded — foreign entries from other SPAs should not count.

---

## C. NavigationMeta Invariants

### C1. Meta Attachment on Success
**Category:** NavigationMeta  
**Testable:** Example-based  
**Description:** Every successful transition must have meta attached to the resulting state via `state.context.navigation`.

**Precondition:**
- Call `router.navigate("users.list")`
- Transition succeeds

**Postcondition:**
- `state.context.navigation` is a frozen `NavigationMeta` object
- Meta has `navigationType`, `userInitiated`, `direction`, and `sourceElement` fields
- Meta is written via `claim.write(state, Object.freeze(meta))`

**Why it matters:** Enables tracking navigation type and origin for every state.

---

### C2. deriveNavigationType Correctness
**Category:** NavigationMeta  
**Testable:** PBT-testable  
**Description:** `deriveNavigationType()` must correctly classify navigation type.

**Precondition:**
- Current state: `{ name: "home", path: "/" }`
- Call `router.navigate("users.list", {}, undefined, { reload: true })`

**Postcondition:**
- If `reload: true` and `toState.path === fromState.path`: `navigationType = "reload"`
- If `shouldReplaceHistory()` returns true: `navigationType = "replace"` — for another page of the same URL too, which adds no entry (#3320)
- Otherwise: `navigationType = "push"`

**Why it matters:** `state.context.navigation.navigationType` tells consumers a reload or a replace from a push. The history write does not read it: it decides with `shouldReplaceHistory`.

---

### C3. Record Lifecycle
**Category:** NavigationMeta  
**Testable:** Example-based  
**Description:** A navigation's record follows a strict lifecycle: staged for the router call → taken by the transition's `onTransitionStart`, which files it under `toState.context` and writes its metadata to `toState.context.navigation` → frozen and written again by the `onTransitionSuccess` whose committed state carries that `context`.

**Precondition:**
- A browser-initiated navigation, or `traverseToLast()`

**Postcondition:**
- Before the router call: no record is staged
- During the transition (in guards): `toState.context.navigation` holds the record's metadata, not yet frozen
- After the transition's `onTransitionSuccess`: `state.context.navigation` holds the frozen metadata, and no other success reads the record; a commit's record stays staged until its call returns

**Refused by core (#2786):** a commit an app makes during the plugin's not-found call — `navigateToNotFound()` from a `canDeactivate` guard that call consults. The slot cannot tell it from the plugin's own commit.

**Why it matters:** Prevents meta from leaking between transitions.

---

### C4. A Superseded Transition Keeps Its Record to Itself
**Category:** NavigationMeta  
**Testable:** Example-based  
**Description:** A navigation's record — its metadata and, for `traverseToLast()`, the entry to traverse to — belongs to the transition its call starts. `onTransitionSuccess` publishes the record filed under the committed state's `context`, the one that transition's start took, and no other; a superseded transition's record is never looked up.

**Precondition:**
- A `router.navigate()` or a `traverseToLast()` held by an async guard
- A navigation supersedes it: Back, `navigation.navigate()` (push or replace), `history.pushState()` to a matched or an unmatched URL, `router.navigate()`, `traverseToLast()`

**Postcondition:**
- The superseded call rejects with `TRANSITION_CANCELLED`
- The superseding navigation ends as it ends with nothing in flight: the same router URL and browser entry, the same `state.context.navigation`, the same metadata in its guards, and no `traverseTo()` but its own
- A navigation a `canActivate` guard of `traverseToLast()`'s target starts synchronously within the call takes none of its record; core refuses one the current route's `canDeactivate` starts inside `navigateToNotFound()` (#2786)
- A navigation nested in another's call — a refused one in `traverseToLast()`'s, one to a URL no route matches in the router's check of another such URL, which core refuses (#2786) — leaves the outer record in place
- A browser navigation that supersedes a held browser navigation publishes its own metadata too

**Test:** `tests/functional/transition-record-2753-2754.test.ts`

**Why it matters:** A cancel hook that retires any record takes the superseding navigation's: its guards read no metadata and its state publishes `"replace"` / `"unknown"` (#2753). A success that consumes any record sends the browser to the superseded `traverseToLast()`'s entry while the router commits the newer route (#2754).

---

### C5. A Refused or Ended Transition's Record Reaches No Other Navigation
**Category:** NavigationMeta  
**Testable:** Example-based  
**Description:** A refusal that starts no transition — `ROUTE_NOT_FOUND`, or the `SAME_STATES` of a plugin's call — leaves the transition in flight its record. (The `SAME_STATES` of an application's call ends a transition that leaves the page shown, #3513.) A transition that is refused, cancelled, or ends without core delivering its end to the plugin leaves its record to no later navigation, since no other state carries its `context`. A router restarted from code a staging call runs does not give that call's record to its start transition (`onStart` drops it).

**Precondition:**
- A transition held by an async guard — `router.navigate()`, `traverseToLast()`, a push the browser started, Back — and an unrelated call refused as `SAME_STATES` (a plugin's) or `ROUTE_NOT_FOUND`; or
- A `traverseToLast()` or a browser navigation refused by a guard — or a `traverseToLast()` whose `browser.traverseTo()` threw, or a navigation to a URL no route matches refused by `canDeactivate` — then a commit that starts no transition; or
- A transition an earlier `TRANSITION_START` listener ended before the plugin heard it start — by `router.stop()`, with or without a restart core refuses there, or by aborting a browser navigation — then a commit that starts no transition; or
- A restart core refuses inside a `TRANSITION_ERROR` listener during `traverseToLast()`'s call, then a start; or
- A router restarted from a guard of `traverseToLast()`'s transition, its start held by a guard; or a restart core refuses from the logger's callback inside its call; or
- A transition whose success an earlier `TRANSITION_SUCCESS` listener interrupts with `router.stop()` and a restart core refuses

**Postcondition:**
- The transition in flight ends with its own metadata, as it does without the refusal, and no hook of the plugin throws
- The commit or transition after the refused, ended or restarted one publishes its own metadata and traverses nowhere; the restarted router's guards read none of the record
- A transition whose success such a listener interrupts publishes its own record

**Refused by core (#2778, #2786):** a navigation an app starts from inside a router notification — a listener, the abort handler of the navigation a call supersedes — or from the logger's callback, and a restart there: `start()` throws `REENTRANT_NAVIGATION`, as the navigate family does. The cells that try a restart from a listener or the logger's callback pin the refusal.

**Test:** `tests/functional/transition-record-2753-2754.test.ts`

**Why it matters:** Prevents a refused or unrelated call from taking metadata that belongs to the transition still in flight, and a refused transition's record from reaching a later commit.

---

### C6. userInitiated Accuracy
**Category:** NavigationMeta  
**Testable:** Example-based  
**Description:** `userInitiated` must be `false` for programmatic navigation and `true` for browser-initiated navigation.

**Precondition:**
- Programmatic: `router.navigate("users.list")`
- Browser-initiated: user clicks back button

**Postcondition:**
- Programmatic: `meta.userInitiated === false`
- Browser-initiated: `meta.userInitiated === true` (from `event.userInitiated`)

**Why it matters:** Enables distinguishing user actions from programmatic navigation.

---

### C7. info Field Preservation
**Category:** NavigationMeta  
**Testable:** Example-based  
**Description:** The `info` field from navigate events must be preserved in meta.

**Precondition:**
- Browser fires navigate event with `info: { source: "link" }`

**Postcondition:**
- `meta.info === { source: "link" }`
- Info is available in guards via `toState.context.navigation`
- Info is available in subscribe callbacks via `state.context.navigation`

**Why it matters:** Enables passing context through navigate events.

---

### C8. deriveNavigationType on Initial Navigation with `reload`
**Category:** NavigationMeta  
**Testable:** PBT-testable  
**Description:** On the very first navigation (`fromState === undefined`), `deriveNavigationType` returns `"replace"` even when `navOptions.reload === true`. Reason: the `"reload"` branch requires `toState.path === fromState?.path`, which is false for `undefined?.path === undefined` vs a concrete `toState.path`. After the reload check fails, `shouldReplaceHistory` classifies the initial navigation as a replace (G4 — replace nullish + fromState undefined).

**Precondition:**
- `fromState === undefined` (first navigation)
- `navOptions.reload === true` (user requested reload semantics on start)

**Postcondition:**
- `deriveNavigationType({ reload: true }, toState, undefined) === "replace"`
- NOT `"reload"` — there is no previous state to reload

**Why it matters:** Documents a subtle asymmetry of the **pure function** `deriveNavigationType`. As of #531 the plugin no longer relies on `deriveNavigationType` alone for the first transition — it stages a record from `navigation.activation.navigationType` in the constructor (see C9). So consumers now see `"reload"` after F5 in production. C8 still pins the pure function's behavior, which serves as the legacy fallback when `navigation.activation` is absent (Chrome 102–122).

---

### C9. Activation Priming on Cross-Document Load (#531)
**Category:** NavigationMeta
**Testable:** Example-based
**Description:** When the plugin constructor runs and `browser.getActivationType()` returns one of `"reload" | "traverse" | "push" | "replace"`, the constructor stages a record from it BEFORE `router.start()` is called, unless `router.getState()` or `router.getPreviousState()` returns a state. The first transition start or commit the plugin hears uses it up: the router's first transition, whose guards see it and whose success publishes it, or its first commit, when `start()` lands on a URL no route matches. Once a `start()` has failed before it began a transition, that one publishes the record only when it is the next `start()`'s, or when its page stays at the address: a not-found page, or the state the address shows. Any other page derives its type (#3364). The transition that takes it keeps it if it fails — refused, cancelled, or ended by an earlier listener before the plugin heard it start. A router's first start that commits nothing leaves both `undefined`, so a plugin installed after it stages the record. A `traverseToLast()` refused before the router starts leaves the record in place, and so does a refused navigation the browser handles in another plugin's `onStart`. Subsequent same-document transitions derive meta from `navOptions` as usual.

**Precondition:**
- Browser exposes `navigation.activation` (Chrome 123+, Firefox 147+, Safari 26.2+)
- Document was activated by a cross-document navigation (F5, back/forward across page boundary, fresh URL bar entry, external link click)

**Postcondition:**
- First transition's `state.context.navigation.navigationType` matches `navigation.activation.navigationType`, unless a `start()` has failed before it, no other has begun since, and its page leaves the address (#3364)
- `direction === "forward"` for `"push"`, `"unknown"` otherwise
- `userInitiated === false` (browser does not expose F5 vs `location.reload()`)
- Second and later transitions are unaffected — the record is consumed exactly once

**Tests:** `tests/functional/navigation-meta-activation.test.ts`; the start edge cases in `tests/functional/transition-record-2753-2754.test.ts`

**Fallback:** If `getActivationType()` returns `undefined` (Chrome 102–122, custom mocks, SSR), no priming happens and C8 takes over for the first transition.

**Why it matters:** Restores a contract that the wiki promised but the plugin couldn't deliver: scroll restoration after F5, reload-aware data refetching, traverse-aware analytics. Before this fix the first transition always reported `"replace"`, breaking every consumer that branched on `navigationType` after a cross-document load.

---

## D. Plugin-Sync Sentinel Invariants

### D1. The Plugin's Own Write Starts No Router Navigation
**Category:** Plugin Sync  
**Testable:** Example-based  
**Description:** A navigate event whose `info` is `PLUGIN_SYNC_INFO` is intercepted with a no-op handler and reaches no router transition.

**Precondition:**
- Router calls `onTransitionSuccess`
- `onTransitionSuccess` calls `browser.navigate(url, ...)`, which `createNavigationBrowser` tags with `info: PLUGIN_SYNC_INFO`
- Browser fires a navigate event

**Postcondition:**
- Navigate handler finds `event.info === PLUGIN_SYNC_INFO` and calls `event.intercept()` with a no-op handler
- No `router.navigate()` or `api.navigateToState()` is called
- No recursive navigation occurs

**Why it matters:** Prevents infinite loops where router→browser sync triggers browser→router sync. A bare `return` is not enough: Chromium performs a same-origin navigate event left un-intercepted as a cross-document navigation, a full reload.

---

### D2. Every Router-Driven Navigation Carries the Sentinel
**Category:** Plugin Sync  
**Testable:** Example-based  
**Description:** `createNavigationBrowser` tags each call it makes to `navigation.navigate()` or `navigation.traverseTo()` with `info: PLUGIN_SYNC_INFO`.

**Precondition:**
- Call `router.navigate("users.list")`, `router.replaceHistoryState("users.list")` or `router.traverseToLast("home")`

**Postcondition:**
- `browser.navigate()`, `browser.replaceState()` and `browser.traverseTo()` pass `info: PLUGIN_SYNC_INFO` to the Navigation API
- `browser.updateCurrentEntry()` passes none: it fires `currententrychange`, not `navigate`
- A custom `NavigationBrowser` passes the exported `PLUGIN_SYNC_INFO` itself

**Why it matters:** The navigate event of an untagged write is handled as a navigation the user started.

---

### D3. Detection Does Not Depend on When the Event Arrives
**Category:** Plugin Sync  
**Testable:** Example-based  
**Description:** The handler recognises the plugin's own write by the event's `info`, so it does so whether the browser dispatches the event inside the `navigation.navigate()` call or on a later task.

**Precondition:**
- Chromium dispatches the navigate event synchronously inside `navigation.navigate()`
- Safari 26.2 WKWebView dispatches it on a subsequent task (#580)

**Postcondition:**
- In both, the handler short-circuits the event as in D1

**Why it matters:** A flag raised around the call is lowered before a later-task event arrives, and the handler would re-issue `router.navigate()` in a loop.

---

### D4. A Write That Throws Leaves No Sync State Behind
**Category:** Plugin Sync  
**Testable:** Example-based  
**Description:** A router-driven write that throws leaves nothing in the plugin to reset: the sentinel travels on the events a write fires, so the navigations that follow are handled.

**Precondition:**
- `browser.traverseTo()` throws during `traverseToLast()` (an evicted entry key)

**Postcondition:**
- A navigation the user starts afterwards carries no sentinel and reaches the router

**Why it matters:** A flag left raised by a throw would skip every navigation after it.

---

## K. Same-URL Guard Invariants (#580)

The same-URL guard in `NavigationPlugin.onTransitionSuccess` routes state-only mutations through `navigation.updateCurrentEntry()` instead of `navigation.navigate({history:"replace"})` whenever the destination URL is canonically equal to the current browser URL. This avoids the cross-document reload loop observed in Safari 26.2 WKWebView under custom protocols (`tauri://`, `app://`).

The guard is implemented by the pure helper `isSameHref(target, currentHref)` in `src/href-utils.ts`. The properties below cover its behaviour as a total, deterministic function.

### K1. Reflexivity
**Category:** Same-URL Guard
**Testable:** PBT
**Description:** For any canonicalised valid href `h`, `isSameHref(h, h) === true`.

**Why it matters:** A href must always be considered equal to itself — otherwise the guard would never short-circuit and `nav.navigate` would always run.

---

### K2. Empty / null / undefined currentHref → false
**Category:** Same-URL Guard
**Testable:** PBT
**Description:** When `currentHref` is `null`, `undefined`, or the empty string, the function returns `false` regardless of `target`.

**Why it matters:** SSR fallback / pre-start state has no current entry. Returning `false` falls back to the `nav.navigate` path, which is the safe choice (the navigate handler short-circuits via `event.info === PLUGIN_SYNC_INFO`).

---

### K3. Component-wise canonical equivalence
**Category:** Same-URL Guard
**Testable:** PBT
**Description:** `isSameHref(target, base) === true` iff resolving `target` against `base` yields component-wise equality on protocol, host, pathname (with `""` normalised to `"/"`), search and hash. Concrete sub-properties:

- **K3a**: `isSameHref("", base) === true` for fragment-free `base` — empty target resolves to base.
- **K3b**: For special schemes (`http`/`https`/`ws`/`wss`), `isSameHref("scheme://host", "scheme://host/") === true` — authority-only URLs canonicalise to the trailing-slash form via raw `.href` equality.
- **K3c**: For fragment-bearing `base`, `isSameHref("", base) === false` — empty target drops the fragment per WHATWG URL spec, so the comparison is asymmetric and the plugin must take the navigate path to clear the hash.
- **K3d**: For **non-special** schemes (`tauri://`, `app://`, custom protocols), `isSameHref("/", "scheme://host") === true` and `isSameHref("scheme://host", "scheme://host/") === true` — non-special schemes preserve `pathname === ""` for authority-only URLs (raw `.href` would compare unequal). **This is the actual first-iteration case of #580**: the diagnostic dump showed `currentEntry.url === "tauri://localhost"` (no slash) at reboot 1, with `finalUrl === "/"`; without K3d's pathname normalisation the guard returned `false` on the first transition, the plugin called `nav.navigate`, and WKWebView triggered exactly one cross-document reload before the URL stabilised in the trailing-slash form.

**Why it matters:** Safari 26.2 WKWebView under custom protocols converts a same-URL `nav.navigate({history:"replace"})` into a cross-document reload that destroys the JS context. Closing K3d eliminates the cosmetic trailing-slash difference that would otherwise force one such reload on every cold start of a Tauri/Electron app.

---

### K4. Path discrimination
**Category:** Same-URL Guard
**Testable:** PBT
**Description:** `isSameHref(target, base) === false` whenever target and base share origin and query/hash but differ in path.

**Why it matters:** A genuine cross-route navigation must go through `nav.navigate` so the URL bar updates and a back-stack entry is created.

---

### K5. Hash discrimination
**Category:** Same-URL Guard
**Testable:** PBT
**Description:** Different `#fragment` under same origin/path/query → `false`.

**Why it matters:** Hash-only navigations must still fire navigate events so subscribers branching on `state.context.url.hashChanged` see the change.

---

### K6. Query discrimination
**Category:** Same-URL Guard
**Testable:** PBT
**Description:** Different `?query` under same origin/path/hash → `false`.

**Why it matters:** Query-only changes (e.g., search-param updates) need a real navigate so the new URL is committed to history.

---

### K7. Origin discrimination
**Category:** Same-URL Guard
**Testable:** PBT
**Description:** Different `host` under same scheme/path → `false`.

**Why it matters:** Cross-origin (or cross-host within the same scheme) URLs are not the same document; a real navigate is mandatory.

---

### K8. Totality
**Category:** Same-URL Guard
**Testable:** PBT
**Description:** For any pair of inputs `(target, currentHref)` where `target: string` and `currentHref: string | null | undefined`, `isSameHref` returns a boolean and never throws.

**Why it matters:** The function is on the hot path of every transition. A throw here would crash `onTransitionSuccess` and leave the plugin in a partially-applied state. The `try/catch` around the `URL` constructor is the implementation's promise; this property locks it in.

---

### K9. Determinism / idempotence
**Category:** Same-URL Guard
**Testable:** PBT
**Description:** Repeated calls with identical arguments return identical results.

**Why it matters:** `isSameHref` is a pure helper — accidental introduction of `Date.now()` / `Math.random()` / mutable cache would silently break the guard's stability. A regression that adds non-determinism here would manifest as intermittent loops.

---

## E. Lifecycle Invariants

### E1. onStart Listener Registration
**Category:** Lifecycle  
**Testable:** Example-based  
**Description:** `onStart` must register the navigate event listener.

**Precondition:**
- Plugin is created but not started
- No navigate listener is registered

**Postcondition:**
- `router.start()` is called
- `onStart` is invoked
- Navigate listener is registered with `browser.addNavigateListener()`
- `shared.removeNavigateListener` is set to the unsubscribe function

**Why it matters:** Ensures navigate events are handled after router starts.

---

### E2. onStop Listener Removal
**Category:** Lifecycle  
**Testable:** Example-based  
**Description:** `onStop` must remove the navigate event listener.

**Precondition:**
- Router is running with navigate listener registered

**Postcondition:**
- `router.stop()` is called
- `onStop` is invoked
- Navigate listener is removed
- `shared.removeNavigateListener` is set to `undefined`

**Why it matters:** Prevents memory leaks and stale event handlers.

---

### E3. teardown Cleanup Completeness
**Category:** Lifecycle  
**Testable:** Example-based  
**Description:** `teardown` must clean up all resources: listener, start interceptor, extensions, and context namespace claim.

**Precondition:**
- Plugin is fully initialized and running

**Postcondition:**
- `teardown()` is called
- Navigate listener is removed
- Start interceptor is removed
- Router extensions are removed
- Context namespace claim is released (`claim.release()`)
- All cleanup functions are called

**Why it matters:** Ensures complete cleanup when plugin is disposed.

---

### E4. Factory Reuse Listener Cleanup
**Category:** Lifecycle  
**Testable:** Example-based  
**Description:** When the same factory is reused, the previous listener must be cleaned up before registering a new one.

**Precondition:**
- Create router1 with plugin from factory
- Create router2 with plugin from same factory
- Both call `onStart`

**Postcondition:**
- Router1's navigate listener is removed
- Router2's navigate listener is registered
- Only router2 receives navigate events
- No memory leak from router1's listener

**Why it matters:** Enables safe factory reuse without listener accumulation.

---

## F. Error Recovery Invariants

### F1. Non-RouterError Recovery
**Category:** Error Recovery  
**Testable:** Example-based  
**Description:** Both classes are recovered from, and neither is logged by the handler: core has reported a failure of its navigation. The handler's line is for a call that throws before its navigation begins.

**Precondition:**
- The transition a navigate handler starts rejects

**Postcondition:**
- If error is not `RouterError`: returns to the router's entry; core's one line names the error, and `Critical error in navigate handler` names one the call threw before the navigation began
- If error is a `RouterError` that refuses (`CANNOT_DEACTIVATE`, `CANNOT_ACTIVATE`, `ROUTE_NOT_FOUND`, …): returns to the router's entry, and nobody logs it
- `SAME_STATES`: an entry at another path or query than the router's gets the router's URL (A5); a URL that differs only in its fragment keeps it
- `TRANSITION_CANCELLED`: once a look finds none of the router navigations announced since running, nothing is done while another navigation owns the URL — one the router committed, or one of the browser's that has ended this one; with none — a quiet cancel, or a newer router navigation refused or cancelled in turn — it returns to the router's entry; a router whose listener limit refused the watch waits for nothing and does nothing — the URL is left to the other navigations, a quiet cancel included
- A navigation the browser has ended, whatever it was refused with: its handler does nothing — what has ended it decides (F7)
- After a return the intercept rejects with the error

**Why it matters:** Distinguishes expected routing errors from unexpected exceptions.

---

### F2. Error Recovery URL Restoration
**Category:** Error Recovery  
**Testable:** Example-based  
**Description:** On non-RouterError, the browser must return to the entry the router stands on.

**Precondition:**
- Navigate handler throws a non-RouterError
- Current router state is `{ name: "home", path: "/" }`

**Postcondition:**
- The browser traverses back to the entry the navigation started from (#2740); a `replace` keeps that entry's key, so it is rewritten instead — `browser.navigate(url, { history: "replace" })` with the URL of the current state
- Browser URL is restored to `/`
- **The rewritten URL carries every channel of the surviving state (#1586)** — the state's own `path`, query included, with `base` and the published fragment, and the buffered entry state carries `search`. Recovery rebuilds the state that SURVIVED the failure, so a dropped channel publishes a URL the router itself does not hold. This applies to the `RouterError` branch (`withRecovery` → `returnToOrigin`) identically.

**Why it matters:** Prevents URL from being stuck in an inconsistent state.

---

### F3. Error Recovery No Recursive Navigation
**Category:** Error Recovery  
**Testable:** Example-based  
**Description:** Error recovery must not trigger recursive navigation.

**Precondition:**
- Navigate handler throws an error
- Recovery calls `browser.traverseTo()` or `browser.navigate()`

**Postcondition:**
- The navigate event the recovery fires carries `info: PLUGIN_SYNC_INFO`
- The handler answers it with a no-op intercept and starts no transition

**Why it matters:** Prevents infinite error loops.

---

### F4. Error Recovery Double-Error Handling
**Category:** Error Recovery  
**Testable:** Example-based  
**Description:** If recovery itself throws an error, it must be caught and logged.

**Precondition:**
- Navigate handler throws an error
- Recovery throws another error (e.g., `router.buildUrl()` fails)

**Postcondition:**
- First error is logged
- Second error is caught and logged
- Router doesn't crash

**Why it matters:** Prevents cascading failures.

---

### F5. A Refused Navigation Returns to the Entry It Started From (#2740)
**Category:** Error Recovery  
**Testable:** PBT  
**Description:** A browser navigation the router refuses moves no entry back, and leaves the browser on the entry the router stands on — the one the navigation started from.

**Precondition:**
- A traversal or a push that a `canDeactivate` or `canActivate` guard refuses, while the router takes no other navigation

**Postcondition:**
- `entries()` holds the URLs it held before; a refused push leaves its own entry right after the origin, in place of the entries that were ahead of it
- `currentEntry.index` is the origin's index, and router state is unchanged

**Test:** `tests/property/refused-navigation.properties.ts`; the arcs one by one, `replace` and the not-found arm included, in `tests/functional/refused-navigation-returns-2740.test.ts`.

**Why it matters:** The Navigation API does not undo a navigation whose handler rejects, so a recovery that rewrites the entry the browser landed on turns it into a copy of the current page — the page a refused Back left behind leaves history.

---

### F6. A Navigation Committed While the Return Travels Stands (#2879)
**Category:** Error Recovery
**Testable:** PBT
**Description:** A commit that comes while the plugin's traversal back to the origin travels is written where that traversal lands.

**Precondition:**
- A traversal or a push that a guard refuses, and a navigation the router commits while the return travels

**Postcondition:**
- A replace leaves the entries as they were, with the redirect's URL on the origin's index, and the browser there
- A push leaves the entries up to the origin, with the redirect's URL after it, and the browser there
- The router stands on the redirect

**Test:** `tests/property/refused-navigation.properties.ts`; the arcs one by one in `tests/functional/return-keeps-redirect-2879.test.ts`.

**Why it matters:** Nothing cancels a `traverseTo()`. A write in that moment either is overtaken by it, and the URL leaves the router's, or aborts it, and the browser reports an unhandled `AbortError`.

---

### F7. What Ends a Navigation Decides About Its URL (#3354)
**Category:** Error Recovery
**Testable:** Example-based + PBT
**Description:** A navigation the browser ends while the router still holds it leaves the URL to what has ended it.

**Precondition:**
- A navigation the browser has committed and the router has not: a guard or a leave listener has not answered
- The user, or a script, starts another navigation, or the first one is stopped

**Postcondition:**
- A newer navigation the router allows ends as if the first had arrived: the entry of the first stays behind it
- A newer one the router refuses returns to the entry the router stands on; when a push has removed that entry, the current one gets the router's URL
- A Back or a Forward of the user to the entry the router stands on ends there, and the router reports nothing
- A newer one the browser performs loads its document. For a push the plugin asks the browser back within the navigate event, and only while the entry to go back to is there, at its URL; after a link or a form it asks again on the next task; for a replace, a reload and a traversal it asks nothing
- With nothing newer — `window.stop()`, a download, a navigation a listener cancels — the browser returns to the entry the router stands on, on the next task
- While a navigation of the router's own that has cancelled the held one runs, nothing takes the browser back, whatever ends the held one: the entry of a redirect with `replace: true` is the held navigation's, and the page behind stays in the history. The browser returns once that navigation is refused. A file, a `mailto:` or a download that the redirecting guard starts itself is the exception: the page behind can leave the history
- An entry at the path and the query the router shows is left alone, whatever ends its navigation, unless that one brings another fragment (A10) or leaves the document for another page of the address (#3320): the router holds nothing there

**Test:** `tests/functional/overtaken-navigation-3354.test.ts` owns the table, in the user's order of events and in a script's; `tests/property/refused-navigation.properties.ts` asserts the rule for random traversals and pushes that another one, a file of the server or a stop ends.

**Why it matters:** The browser aborts a navigation and runs the microtasks before it announces the one the user starts. A return from the aborted navigation's handler ends that one: a second press on a slow link opens no page, and two quick Backs leave the page where it is.

---

## G. URL Handling Invariants

### G1. Base Path Stripping Correctness
**Category:** URL Handling  
**Testable:** PBT-testable  
**Description:** `extractPath()` must correctly strip the base path from a pathname.

**Precondition:**
- Base: `/app`
- Pathname: `/app/users/123`

**Postcondition:**
- `extractPath(pathname, base)` returns `/users/123`
- If pathname doesn't start with base, returns pathname unchanged
- If base is empty, returns pathname unchanged

**Why it matters:** Enables correct URL matching when app is hosted at a subpath.

---

### G2. Base Path Building Correctness
**Category:** URL Handling  
**Testable:** PBT-testable  
**Description:** `buildUrl()` must correctly prepend the base path to a path.

**Precondition:**
- Base: `/app`
- Path: `/users/123`

**Postcondition:**
- `buildUrl(path, base)` returns `/app/users/123`
- If base is empty, returns path unchanged — unless it begins with two of `/` and `\` (tab and newline between them do not count), which a URL parser reads as a host; then it returns `/.` + path, which resolves to the same pathname on the page's origin

**Why it matters:** Ensures URLs are built with correct base path.

---

### G3. URL Parsing Robustness
**Category:** URL Handling  
**Testable:** PBT-testable  
**Description:** `urlToPath()` must be total — never throws, always returns a
`string` starting with `/`, for any input (including scheme-less paths, opaque
URIs, and custom schemes like `app://`, `tauri://`, `file://`).

**Precondition:**
- Absolute HTTP URL: `http://localhost/app/users/123?sort=name`
- Custom-scheme URL: `tauri://localhost/users/123`
- Path-only input: `/users/123?sort=name`
- Opaque / garbage input: `not a url`

**Postcondition:**
- Absolute HTTP URL: returns `/users/123?sort=name` (with base `/app`)
- Custom-scheme URL: returns `/users/123` (scheme and authority ignored)
- Path-only input: returns `/users/123?sort=name`
- Opaque / garbage input: returns a string — the router rejects unmatched
  paths at the matcher layer, not the parser layer.
- No exceptions thrown.

**Why it matters:** A total parser composes cleanly without null-case branches.
Desktop runtimes (Electron `app://`, Tauri `tauri://`, `file://`) need scheme-
agnostic parsing; validation is the matcher's job, not the parser's. See
[IMPLEMENTATION_NOTES#safeParseUrl](../../IMPLEMENTATION_NOTES.md#safeparseurl--scheme-agnostic-parser-496).

---

### G4. shouldReplaceHistory Domain Completeness
**Category:** URL Handling  
**Testable:** PBT-testable  
**Description:** `shouldReplaceHistory(navOptions, toState, fromState)` must return a boolean for any valid input combination without throwing.

**Precondition:**
- `navOptions.replace` can be `true`, `false`, or `undefined`
- `navOptions.reload` can be `true`, `false`, or `undefined`
- `navOptions.hash` can be a string or `undefined`
- `fromState` can be `State` or `undefined`

**Postcondition:**
- Always returns `boolean` (never throws)
- `replace: true` → always `true`
- `fromState === undefined` + `replace` nullish (undefined) → `true` (initial navigation replaces by default)
- `fromState === undefined` + `replace: false` (explicit override) → `false` (user asks for push on first nav)
- `reload && same path` → `true`
- same path, another route name, `hash` `undefined` or the published one → `true` (another page of the URL takes its entry, #3320)

**Why it matters:** Guard must be total over the entire `(replace, reload, hash, fromState)` domain. Regression #447 made `replace: false` + `fromState: undefined` throw; the `??` fix made it return `false`, which is the explicit user choice.

---

### G5. normalizeBase Canonical Form
**Category:** URL Handling  
**Testable:** PBT-testable  
**Description:** `normalizeBase(base)` returns a canonical string: either empty, or starts with `/`, does not end with `/`, and contains no run of two or more consecutive `/` characters.

**Precondition:**
- `base` is any string

**Postcondition:**
- `normalizeBase(base)` is either `""` or starts with `/`
- `normalizeBase(base)` does not end with `/` (unless result is `""`)
- `normalizeBase(base)` does not match `/{2,}` anywhere in the string
- `normalizeBase(normalizeBase(base)) === normalizeBase(base)` (idempotency)

**Why it matters:** Downstream functions (`extractPath`, `buildUrl`) assume canonical base. Violation causes double-slash URLs (e.g. `buildUrl("/x", "//") → "///x"`) that can redirect `pushState` to a different origin.

---

### G6. computeDirection Reflexivity
**Category:** URL Handling  
**Testable:** PBT-testable  
**Description:** `computeDirection("traverse", i, i)` must return `"unknown"` when destination and current indices are equal.

**Precondition:**
- `navigationType` is `"traverse"`
- `destinationIndex === currentIndex`

**Postcondition:**
- Returns `"unknown"` (not `"forward"` or `"back"`)

**Why it matters:** Traversing to the current entry has no direction. Returning `"back"` is semantically incorrect and misleads subscribers relying on `direction` for UI transitions (#448).

---

## H. State Consistency Invariants

### H1. NavigationHistoryState Completeness
**Category:** State Consistency  
**Testable:** Example-based  
**Description:** Every history entry must have complete state: `name`, `params`, `search`, and `path`.

**Precondition:**
- Router navigates to `{ name: "users.view", params: { id: "123" }, search: {}, path: "/users/123" }`

**Postcondition:**
- `entry.getState()` returns `{ name: "users.view", params: { id: "123" }, search: {}, path: "/users/123" }`
- All four fields are present and correct
- No field is missing or null

**Why it matters:** Ensures history entries can be reconstructed to router states.

---

### H2. Meta Lifecycle on State Context
**Category:** State Consistency  
**Testable:** Example-based  
**Description:** Navigation meta lives on `state.context.navigation` and is garbage collected with the state.

**Precondition:**
- Navigate to state S1
- `S1.context.navigation` contains frozen NavigationMeta
- Navigate to state S2
- Delete reference to S1

**Postcondition:**
- S1 and its context (including navigation meta) are garbage collected together
- No separate storage to leak (meta is on the state object itself)
- `claim.release()` in teardown frees the namespace for reuse

**Why it matters:** Prevents memory leaks from accumulated meta objects.

---

## I. Integration Invariants

### I1. Plugin Initialization Order
**Category:** Integration  
**Testable:** Example-based  
**Description:** Extensions must be registered before `onStart` is called.

**Precondition:**
- Create plugin instance

**Postcondition:**
- `api.extendRouter()` is called in constructor
- Extensions are available before `onStart`
- `router.buildUrl()`, `router.peekBack()`, etc. are callable

**Why it matters:** Ensures extensions are available to other plugins and user code.

---

### I2. Plugin Disposal Order
**Category:** Integration  
**Testable:** Example-based  
**Description:** Cleanup must happen in correct order: listener → interceptor → extensions → claim release.

**Precondition:**
- Plugin is fully initialized

**Postcondition:**
- `teardown()` removes listener first
- Then removes start interceptor
- Then removes extensions
- Then releases context namespace claim
- All cleanup functions are called

**Why it matters:** Prevents use-after-free errors.

---

### I3. Compatibility with Other Plugins
**Category:** Integration  
**Testable:** Example-based  
**Description:** Navigation plugin must not interfere with other plugins.

**Precondition:**
- Use navigation-plugin with logger-plugin

**Postcondition:**
- Both plugins' hooks are called
- No conflicts in event handling
- Both plugins can read/write router state

**Why it matters:** Enables plugin composition.

---

## J. Edge Case Invariants

### J1. Empty History Handling
**Category:** Edge Cases  
**Testable:** Example-based  
**Description:** All history functions must handle empty history gracefully.

**Precondition:**
- Router just started, no navigation yet
- History has only the initial entry

**Postcondition:**
- `peekBack()` returns `undefined`
- `peekForward()` returns `undefined`
- `canGoBack()` returns `false`
- `canGoForward()` returns `false`
- `getVisitedRoutes()` returns array with initial route

**Why it matters:** Prevents crashes on fresh sessions.

---

### J2. Null currentEntry Handling
**Category:** Edge Cases  
**Testable:** Example-based  
**Description:** All history functions must handle null `currentEntry` (SSR fallback).

**Precondition:**
- `browser.currentEntry` is `null`

**Postcondition:**
- `peekBack()` returns `undefined`
- `peekForward()` returns `undefined`
- `canGoBack()` returns `false`
- `canGoForward()` returns `false`
- No exceptions thrown

**Why it matters:** Ensures SSR safety.

---

### J3. Unmatchable Entry Handling
**Category:** Edge Cases  
**Testable:** Example-based  
**Description:** History entries that don't match any route must be handled gracefully.

**Precondition:**
- History entry has URL `/unknown-route`
- No route matches this path

**Postcondition:**
- `entryToState()` returns `undefined`
- `hasVisited("unknown-route")` returns `false`
- `getVisitedRoutes()` doesn't include unmatchable entries

**Why it matters:** Handles entries from other SPAs or deleted routes.

---

### J4. Inactive Router Handling
**Category:** Edge Cases  
**Testable:** Example-based  
**Description:** Navigate handler must ignore events when router is inactive.

**Precondition:**
- Router is stopped
- Browser fires a navigate event

**Postcondition:**
- Navigate handler checks `router.isActive()`
- If false, handler returns early
- No navigation is triggered

**Why it matters:** Prevents navigation after router is stopped.

---

## Summary Table

| Invariant | Category | Testable | Priority |
|-----------|----------|----------|----------|
| A1. Router→Browser Sync | Bidirectional | Example | Critical |
| A2. Browser→Router Sync | Bidirectional | Example | Critical |
| A3. Roundtrip | Bidirectional | PBT | Critical |
| A4. Hash Preservation | Bidirectional | Example | High |
| A5. One Entry at the Router's URL | Bidirectional | Example + PBT | High |
| A6. The Browser's Scroll at the Router's URL (#2751) | Bidirectional | Example + PBT | High |
| A7. No Browser Scroll for a Traversal the Page Restores (#3036) | Bidirectional | Example + PBT | High |
| A8. No Browser Scroll for a History API Write That Keeps the Path and the Query (#3036) | Bidirectional | Example + PBT | High |
| A9. The Focus Ends Where browser-plugin Leaves It (#3354) | Bidirectional | Example + PBT | High |
| A10. A Navigation That Changes the Fragment of the Page Publishes It (#3354) | Bidirectional | Example + PBT | High |
| B1. Entry-to-State Matching | History | PBT | Critical |
| B2. peekBack Index | History | PBT | High |
| B3. peekForward Index | History | PBT | High |
| B4. hasVisited Monotonicity | History | PBT | High |
| B5. getVisitedRoutes Uniqueness | History | PBT | High |
| B6. getRouteVisitCount Accuracy | History | PBT | High |
| B7. findLastEntryForRoute | History | PBT | High |
| B8. canGoBack Boundary | History | PBT | High |
| B9. canGoForward Boundary | History | PBT | High |
| B10. canGoBackTo | History | PBT | High |
| B11. traverseToLast State | History | Example + PBT | High |
| B12. traverseToLast Error | History | Example + PBT | High |
| B13. canGoBackTo Implies hasVisited | History | PBT | Medium |
| B14. getRouteVisitCount Monotonicity After Push | History | PBT | High |
| B15. Visit Count Sum Consistency | History | PBT | High |
| C1. Meta Attachment | NavigationMeta | Example | Critical |
| C2. deriveNavigationType | NavigationMeta | PBT | High |
| C3. Record Lifecycle | NavigationMeta | Example | Critical |
| C4. A Superseded Transition Keeps Its Record to Itself | NavigationMeta | Example | Critical |
| C5. A Refused or Ended Transition's Record Reaches No Other Navigation | NavigationMeta | Example | High |
| C6. userInitiated Accuracy | NavigationMeta | Example | High |
| C7. info Preservation | NavigationMeta | Example | Medium |
| C8. deriveNavigationType on Initial with reload | NavigationMeta | PBT | Medium |
| C9. Activation Priming on Cross-Document Load | NavigationMeta | Example | High |
| D1. The Plugin's Own Write Starts No Navigation | Plugin Sync | Example | Critical |
| D2. Every Router-Driven Navigation Carries the Sentinel | Plugin Sync | Example | Critical |
| D3. Detection Independent of Event Timing | Plugin Sync | Example | Critical |
| D4. A Throwing Write Leaves No Sync State | Plugin Sync | Example | High |
| E1. onStart Listener | Lifecycle | Example | High |
| E2. onStop Listener | Lifecycle | Example | High |
| E3. teardown Cleanup | Lifecycle | Example | High |
| E4. Factory Reuse | Lifecycle | Example | Medium |
| F1. Non-RouterError Recovery | Error | Example | High |
| F2. URL Restoration | Error | Example | High |
| F3. No Recursive Navigation | Error | Example | Critical |
| F4. Double-Error Handling | Error | Example | Medium |
| F5. Refused Navigation Returns to Origin (#2740) | Error | PBT | Critical |
| F6. Commit During the Return Stands (#2879) | Error | PBT | Critical |
| F7. What Ends a Navigation Decides About Its URL (#3354) | Error | Example + PBT | Critical |
| G1. Base Path Stripping | URL | PBT | High |
| G2. Base Path Building | URL | PBT | High |
| G3. URL Parsing Robustness | URL | PBT | High |
| G4. shouldReplaceHistory Domain Completeness | URL | PBT | Critical |
| H1. NavigationHistoryState Completeness | State | Example | High |
| H2. Meta Lifecycle on State Context | State | Example | Medium |
| I1. Plugin Initialization Order | Integration | Example | High |
| I2. Plugin Disposal Order | Integration | Example | High |
| I3. Compatibility | Integration | Example | Medium |
| J1. Empty History | Edge Cases | Example | High |
| J2. Null currentEntry | Edge Cases | Example | High |
| J3. Unmatchable Entry | Edge Cases | Example | Medium |
| J4. Inactive Router | Edge Cases | Example | High |
| K1. isSameHref Reflexivity | Same-URL Guard | PBT | High |
| K2. isSameHref Empty/null currentHref → false | Same-URL Guard | PBT | High |
| K3. isSameHref Canonical Equivalence (#580) | Same-URL Guard | PBT | Critical |
| K4. isSameHref Path Discrimination | Same-URL Guard | PBT | High |
| K5. isSameHref Hash Discrimination | Same-URL Guard | PBT | High |
| K6. isSameHref Query Discrimination | Same-URL Guard | PBT | High |
| K7. isSameHref Origin Discrimination | Same-URL Guard | PBT | High |
| K8. isSameHref Totality | Same-URL Guard | PBT | High |
| K9. isSameHref Determinism | Same-URL Guard | PBT | Medium |

---

## Testing Strategy

### Property-Based Tests (fast-check)
Focus on invariants marked **PBT-testable**:
- Generate random route names, params, and navigation sequences
- Verify index-based invariants (peekBack, peekForward, canGoBack, canGoForward)
- Verify URL handling (base path stripping/building)
- Verify count/uniqueness invariants (getVisitedRoutes, getRouteVisitCount)
- Verify state matching (entryToState)

### Example-Based Tests
Focus on invariants marked **example-based**:
- Specific navigation sequences (roundtrip, traverseToLast)
- Lifecycle hooks (onStart, onStop, teardown)
- Error scenarios (recovery, double-error)
- Edge cases (empty history, null currentEntry)
- Integration scenarios (plugin composition)

### Stress Tests
- Rapid navigation sequences
- Concurrent navigations with guards
- Factory reuse with multiple routers
- Memory leak detection (WeakMap cleanup)
