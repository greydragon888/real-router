# @real-router/navigation-plugin

## 0.25.0

### Minor Changes

- [#3522](https://github.com/greydragon888/real-router/pull/3522) [`bf2c528`](https://github.com/greydragon888/real-router/commit/bf2c5282d18af2b2fe5b3122c15f5401563c2a9f) Thanks [@greydragon888](https://github.com/greydragon888)! - Keep one history entry for the two pages of a URL ([#3320](https://github.com/greydragon888/real-router/issues/3320))

  Two pages can stand at one URL: an index route and its parent, for example, or a page and the 404 that it showed in its own place with `navigateToNotFound()`. `@real-router/core` opens the one from the other now, and the two share a history entry:

  - `navigate()` from one to the other replaces the entry, as a click on a link to the current URL does in a browser: `navigationType` is `"replace"` (`"reload"` with `reload: true`), `direction` is `"unknown"`, and Back goes to the entry before it. From an index route to its parent, or back, a `hash` that the page does not have makes it a push, for that is another URL, unless it carries `replace: true` or `reload: true`.
  - `history.pushState()` and `replaceState()` of the URL in view, and a Back or a Forward that stays at the URL, keep the page shown: a dialog over a 404, for one. Where the URL opens the other page, `onTransitionError` heard a `SAME_STATES` for each of them, and hears none now.
  - A plain link to the URL, a GET form and `location.assign()` open the page of the URL over the other one. They ended in `SAME_STATES`, and the page shown stayed. Under `browser-plugin` the browser loads the document for them. The browser decides whether one adds an entry: a GET form does.

  **Breaking Change:** with `force: true`, `navigate()` from an index route to its parent, or back, published `navigationType: "push"` and `direction: "forward"`, though it added no entry. It publishes `"replace"` and `"unknown"` now, with `replace: false` too. `state.transition.replace` is not set for it.

  Not covered: `navigate()` from one page to the other while a guard or a leave animation holds a Back. It takes the entry that the Back has reached.

### Patch Changes

- Updated dependencies [[`bf2c528`](https://github.com/greydragon888/real-router/commit/bf2c5282d18af2b2fe5b3122c15f5401563c2a9f)]:
  - @real-router/core@0.198.0

## 0.24.0

### Minor Changes

- [#3489](https://github.com/greydragon888/real-router/pull/3489) [`87f963f`](https://github.com/greydragon888/real-router/commit/87f963f21684596487b978a1898191c757dddb3c) Thanks [@greydragon888](https://github.com/greydragon888)! - A page that a `<Link>` opens after a failed `start()` no longer passes for the page of the document's load ([#3364](https://github.com/greydragon888/real-router/issues/3364))

  Under `allowNotFound: false` an address that no route matches fails `start()`. The router runs then, and a `<Link>` opens a page. That page had the `navigationType` of the load: `"reload"` after F5, `"traverse"` after Back from another site, `"push"` on a visit. With the first two `scrollRestoration: { mode: "restore" }` opened it where the visitor had left it before, not at the top. So it was after a route's codec had refused the address, or a `start` interceptor had thrown.

  - Such a page has the `navigationType` of its own navigation, `"replace"`, and opens as the page of any link does. The same goes for a page of `router.navigate()`, and for one that a `start` interceptor opens itself after the failure.
  - A page that stays at the address belongs to the load, as before: the not-found page of `navigateToNotFound(path)`, or a route that the app adds for the address and opens. So does the page of another `start()`.

  **Breaking Change:** on such a page `state.context.navigation` tells nothing of the load. Its `direction` is `"unknown"`, after a visit too, and a `canActivate` guard of the page finds no `state.context.navigation`, as in any `router.navigate()`. To learn how the document was opened, read `globalThis.navigation?.activation?.navigationType`.

## 0.23.2

### Patch Changes

- [#3453](https://github.com/greydragon888/real-router/pull/3453) [`19caebf`](https://github.com/greydragon888/real-router/commit/19caebfdcf29b960ba7bd2c9a27ea0ff3e702a1c) Thanks [@greydragon888](https://github.com/greydragon888)! - Remove a redundant `?? undefined` from `matchUrl()` for `typescript-eslint` 8.79; behavior is unchanged ([#3452](https://github.com/greydragon888/real-router/issues/3452))

  `sourceElement` of the navigation metadata stays `null` in a browser whose `NavigateEvent` lacks that field.

## 0.23.1

### Patch Changes

- [#3371](https://github.com/greydragon888/real-router/pull/3371) [`93d9d0c`](https://github.com/greydragon888/real-router/commit/93d9d0cb02613d34200402b5a88cbbc3d0904e60) Thanks [@greydragon888](https://github.com/greydragon888)! - The focus stays where it is after a navigation, as under browser-plugin ([#3354](https://github.com/greydragon888/real-router/issues/3354))

  By default the browser resets the focus after a navigation the plugin intercepts: to the first element with `autofocus`, or to the `<body>`. So a search field that navigates on every input kept "c" of "cart" in Chromium and Firefox, and a `<select>` that navigates lost the focus at each choice.

  The focus now stays after `router.navigate()`, `replaceHistoryState()`, `traverseToLast()`, a Back or a Forward, and another script's `history.pushState()` and `replaceState()`, refused ones included. It also stays on a link to a fragment no element has, such as `href="#"` used as a button. A plain `<a href>` to a page, a GET form, `location.assign()` and `navigation.navigate()` keep the reset, because browser-plugin loads a document for them. So does a write that ends one of them early, such as a guard's redirect. Where the browser scrolls to a fragment, the focus still goes along.

  What an app may notice:

  - `autofocus` on a page the router opens works as under browser-plugin: once per document, and in Chromium and Firefox only while nothing else has the focus. Focus the element when the page mounts instead, as React does for its `autoFocus`.
  - A field that navigates and stays gets no `blur`, so validation or saving on `blur` does not run then.
  - A menu that closes when it loses the focus stays open after a navigation from inside it. Close it when the route changes.
  - A page that focuses its heading only when the focus is on the `<body>` leaves it on the router link the user followed, if that link is still on the page. Focus the heading without that check.
  - A `navigate` listener that calls `event.intercept({ focusReset: "manual" })` to keep the focus can go. It also keeps the browser from loading the page of a link no route matches.

- [#3371](https://github.com/greydragon888/real-router/pull/3371) [`93d9d0c`](https://github.com/greydragon888/real-router/commit/93d9d0cb02613d34200402b5a88cbbc3d0904e60) Thanks [@greydragon888](https://github.com/greydragon888)! - A link to the page without its fragment clears `state.context.url.hash` ([#3354](https://github.com/greydragon888/real-router/issues/3354))

  On `/list#part`, a plain `<a href="/list">`, `location.href = "/list"` or `navigation.navigate("/list")` took the fragment off the address, and in Chromium and Firefox `state.context.url.hash` stayed `"part"`: a tab chosen by the fragment stayed open, and the router reported `SAME_STATES`. It now publishes `hash: ""` with `hashChanged: true`, as it did in WebKit.

  In Firefox the fragment also stayed the old one after a link to a part of the page, pressed while a guard held another link. It follows the address now.

- [#3371](https://github.com/greydragon888/real-router/pull/3371) [`93d9d0c`](https://github.com/greydragon888/real-router/commit/93d9d0cb02613d34200402b5a88cbbc3d0904e60) Thanks [@greydragon888](https://github.com/greydragon888)! - A second press on a slow link opens its page ([#3354](https://github.com/greydragon888/real-router/issues/3354))

  While an async guard or a leave listener holds a link, a Back or a Forward, the next navigation of the browser could be lost: the plugin took the browser back to the page the router shows, and that return ended it. `router.navigate()` and `<Link>` were not affected.

  - A slow link pressed twice opened nothing, and a second Back did nothing. The link opens now, and two Backs go two entries back.
  - In Chromium and WebKit another slow link or a link to a fragment opened nothing either, and neither did any other link while a leave animation ran. After two slow links, a Back went to the page before the current one, or out of the application.
  - In Chromium and WebKit a link that opened at once took the page it left out of the history.
  - In Chromium a link followed while `canDeactivate` held a Back changed the address and not the page.
  - In WebKit `location.assign()` and `location.replace()` loaded nothing: no page or file of the server, no other site. In Chromium `history.go()` onto a page of the server loaded nothing.
  - In WebKit a Back over a held link loaded the document anew.
  - A link the router refused could leave its URL in the address bar.
  - A download the user started while a guard's redirect with `replace: true` was loading took the page behind out of the history.

  A link that an earlier `navigate` listener of the app cancels no longer raises an `InvalidStateError`, whether or not anything is held.

  When a script starts a file or a `mailto:` during a held navigation, the address can stay at the held URL until the next one: after `location.assign()` in WebKit, after `location.replace()` in every browser.

## 0.23.0

### Minor Changes

- [#3341](https://github.com/greydragon888/real-router/pull/3341) [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2) Thanks [@greydragon888](https://github.com/greydragon888)! - A link to a URL that fails while it is read is refused, not loaded from the server ([#3017](https://github.com/greydragon888/real-router/issues/3017))

  When a callback threw on the URL — `decodeParams`, a `forwardTo` callback, a `forwardState` interceptor — the error left the plugin's `navigate` listener as an uncaught one. The browser then loaded a link's page from the server, and after a Back, a Forward or another script's `history.pushState()` it kept the new URL over the old page. Such a navigation is now refused as a guard refuses one: the router stays, the browser returns to the entry it came from, and `finished` rejects with the error. `onTransitionError` hears it, the adapters' `RouterErrorBoundary` shows its fallback, and the router's logger writes one line, `[router] Unexpected navigation error`.

  **Breaking Change:**

  - A link that reached the server because its decoder threw no longer does. With `base` set, a link outside it whose path matches a route with such a decoder is refused too. Throw `noMatch()` for a URL that is not the route's: the browser then loads the page, unless a catch-all route takes the URL.
  - A Back or a Forward to a page whose URL `@real-router/core` now refuses is refused, even when a link opened the page: a route with `encodeParams` and no `decodeParams`, or a decoder that leaves out a parent's param. The changelog of core lists these URLs with the fix for each.
  - The plugin no longer writes `Critical error in navigate handler` for an error the router reports, one a `subscribeLeave` listener throws among them. A log filter or a test that waits for that line should wait for the router's.
  - A navigation to the URL of the not-found page the router already shows commits nothing. A link to another fragment of that page leaves `state.context.url.hash` as it was.

  A guard that throws on a navigation to a route is now logged too, as one line of the router. Nothing in the log showed it ([#3088](https://github.com/greydragon888/real-router/issues/3088)).

  Under `allowNotFound: false`, a redirect that `onTransitionError` defers with `queueMicrotask()` can now commit before the browser returns from a URL no route matches, as it can after a guard's refusal. One that pushes leaves that URL one Back behind its page, and Back to it is refused again. One with `{ replace: true }` takes the place of that URL, where it took that of the page the user was on.

  Update `@real-router/core` along with the plugin: it calls `PluginApi.readPath()`, which earlier versions do not have.

- [#3341](https://github.com/greydragon888/real-router/pull/3341) [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2) Thanks [@greydragon888](https://github.com/greydragon888)! - The history helpers answer about an entry whose URL cannot be read, instead of throwing ([#3017](https://github.com/greydragon888/real-router/issues/3017))

  One entry whose URL the route's `decodeParams` refuses, or whose `forwardTo` callback or `forwardState` interceptor throws, made `peekBack()`, `peekForward()`, `hasVisited()`, `getVisitedRoutes()`, `getRouteVisitCount()` and `canGoBackTo()` throw, often from a render. `traverseToLast()` rejected with that error when the entry was newer than the one it looks for.

  The helpers now read such an entry as one no route matches: `peekBack()` and `peekForward()` answer `undefined` for it, and the others go on without it. Each reading of it logs one `warn` with the error: `[navigation-plugin] The history entry "…" cannot be read, so it is skipped`. `traverseToLast()` goes to the last entry of the route it can read, and with none it rejects with `No history entry for route "…"`.

  **Breaking Change:**

  - A `try` around a helper no longer catches the codec's error. Read it from the router's logger, or call `matchUrl()` with the URL, which throws it.
  - An entry whose state its route cannot print counts as unreadable too. The helpers used to answer with that state. The changelog of `@real-router/core` lists these URLs with the fix for each.
  - `traverseToLast()` compares an entry with the current page by the state it reads, and does not pass that state through the `forwardState` interceptors a second time.

- [#3341](https://github.com/greydragon888/real-router/pull/3341) [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `router.urlToPath(url)`: the router path of a link inside the application ([#3017](https://github.com/greydragon888/real-router/issues/3017))

  `urlToPath()` answers the path the router knows a URL by, `base` removed, and `undefined` for a URL of another origin or outside `base`. It only reads the URL: no route is matched, no callback of a route runs, and nothing is thrown. `matchUrl()` is unchanged: it answers with a state, reads the path of any URL, and throws what a callback of the route throws.

  `@real-router/preload-plugin` reads links with the new method from this release on. Update the two together.

### Patch Changes

- Updated dependencies [[`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2)]:
  - @real-router/core@0.190.0

## 0.22.1

### Patch Changes

- [#3316](https://github.com/greydragon888/real-router/pull/3316) [`89bb50e`](https://github.com/greydragon888/real-router/commit/89bb50ed99ee80ddc440125e40de18572388c0a4) Thanks [@greydragon888](https://github.com/greydragon888)! - Remove the path encoder's error fallback and the held writes' handling of a state that is not an object ([#3290](https://github.com/greydragon888/real-router/issues/3290))

  The plugin behaves as in the released version.

  - The default browser's `getLocation` no longer catches an error from encoding the path. It encodes the path of the address the browser shows, which the URL parser has already percent-encoded, so the encoding does not throw.
  - The writes held while the plugin's own traversal travels no longer handle a state that is not an object: the plugin writes objects only.

- [#3316](https://github.com/greydragon888/real-router/pull/3316) [`89bb50e`](https://github.com/greydragon888/real-router/commit/89bb50ed99ee80ddc440125e40de18572388c0a4) Thanks [@greydragon888](https://github.com/greydragon888)! - Remove code no navigation through the plugin reaches ([#3290](https://github.com/greydragon888/real-router/issues/3290))

  - `traverseToLast()` matches each history entry once: the lookup hands back the state it matched the entry by, and a second match of that entry, with its two refusals, goes. The call commits the same state and rejects with the same error.
  - The plugin's own traversal reads only the `committed` promise `navigation.traverseTo()` returns, and no longer marks its `finished` promise as handled: the browser marks it for every traversal it starts, and the plugin's keys come from `navigation.entries()`. A stand-in for `globalThis.navigation`, in a test environment without the Navigation API, returns from `traverseTo()` what the browser returns: without a `committed` promise, the writes the plugin holds for the traversal wait out its time limit, and a call that returns nothing throws.
  - On the server, `traverseTo` of the fallback browser no longer warns: `traverseToLast()` rejects before it, and no navigate event reaches the plugin there.

## 0.22.0

### Minor Changes

- [#3276](https://github.com/greydragon888/real-router/pull/3276) [`428e896`](https://github.com/greydragon888/real-router/commit/428e8960906b1e1b21f8ebbfd4170d5d8900e2a7) Thanks [@greydragon888](https://github.com/greydragon888)! - Stop freezing the `ROUTE_NOT_FOUND` error of an unmatched URL ([#2775](https://github.com/greydragon888/real-router/issues/2775))

  On a same-document navigation to a URL no route matches, with the router option `allowNotFound: false`, the plugin emits `$$error` with a `RouterError` `ROUTE_NOT_FOUND` and rejects the navigation's intercept with the same error. That error is no longer frozen, so a tool that writes into an error it handles works on it. The plugin no longer imports `freezeThrownError` from `@real-router/core/utils`.

  **Breaking change (pre-1.0).** The wiki described the errors the URL plugins raise as frozen. A write into this one in a `$$error` listener or a plugin's `onTransitionError` now lands instead of throwing `TypeError` in strict mode, and both the listeners after it and the intercept's rejection carry it. Annotate a copy.

### Patch Changes

- Updated dependencies [[`428e896`](https://github.com/greydragon888/real-router/commit/428e8960906b1e1b21f8ebbfd4170d5d8900e2a7)]:
  - @real-router/core@0.186.0

## 0.21.0

### Minor Changes

- [#3259](https://github.com/greydragon888/real-router/pull/3259) [`b413bef`](https://github.com/greydragon888/real-router/commit/b413bef8299ac4e633ace13298537f62785bf937) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `router.getLocation()` and `router.holdAddress()`, with which `hydrateRouter` keeps the address the browser opened ([#3234](https://github.com/greydragon888/real-router/issues/3234))

  - `router.getLocation()` returns the router path of the address the browser shows — what `start()` starts from when it is given no path.
  - `router.holdAddress()` holds the address bar: the router's next commit, and each later commit of that same state, write no history entry until the returned function runs or the router commits another state. A commit of another state ends the hold and writes its entry as any commit does.
  - The page load's navigation record goes to the navigation that moves the router to the state the address shows — the step `router.completeHydration()` takes — so the load's `navigationType` (`"reload"`, `"traverse"`, …) is published there; the held start reports `"replace"`. A navigation to another state before the step publishes its own `navigationType`, as without the hold, and its commit drops the load's record. A navigation the router refuses leaves the record to the step — a link, a Back or a `history.pushState()` the browser starts included — and a move a newer navigation supersedes leaves it to the move after it. A release of the hold drops the record, so when a guard refuses or redirects the hydration's start, or a `stop()` ends it, the navigation that commits next publishes the `navigationType` it derives, as without the hold. A `start()` after a hydration refused before its start begins a transition — one whose payload path no route matches under `allowNotFound: false` — derives its type too, where without the hold it publishes the load's.

  **BREAKING CHANGE:** `onTransitionSuccess` no longer writes the history entry for a held commit. `usePlugin` refuses with `PLUGIN_CONFLICT` a router that already has a `getLocation` or `holdAddress` member: rename the other extension.

## 0.20.1

### Patch Changes

- [#3228](https://github.com/greydragon888/real-router/pull/3228) [`9603dc5`](https://github.com/greydragon888/real-router/commit/9603dc5b719eee40e562ca9af670a56054d7cb59) Thanks [@greydragon888](https://github.com/greydragon888)! - An unawaited `router.traverseToLast()` no longer leaves an unhandled rejection ([#2848](https://github.com/greydragon888/real-router/issues/2848))

  `traverseToLast()` hands back the promise of the navigation it starts, so core's policy for that promise applies: a guard's refusal, a cancel and a router that has not started no longer leave an unhandled rejection, and an unexpected navigation error is logged once by the router and leaves none either.

  - A refusal raised before the navigation starts — among them `No history entry for route "<name>"`, a browser with no current entry and `REENTRANT_NAVIGATION` from a router listener — still rejects the promise, and nothing is thrown synchronously. Where it left an unhandled rejection, the router's logger now reports it once under `navigation-plugin` as `Unexpected traverseToLast error` when nothing handles it. A refusal handled before the calling code yields is not reported: attach a `.catch()` where a missing entry is an ordinary outcome. "No history entry" stays a plain `Error`.

## 0.20.0

### Minor Changes

- [#3054](https://github.com/greydragon888/real-router/pull/3054) [`cce91e3`](https://github.com/greydragon888/real-router/commit/cce91e3b6e54b6148fccd89e78db64fc92b74bd4) Thanks [@greydragon888](https://github.com/greydragon888)! - `traverseToLast()` keeps the entry's trailing slash and skips the page the router shows with or without one ([#3051](https://github.com/greydragon888/real-router/issues/3051))

  `router.traverseToLast(name)` commits the state the entry's URL matches, as a browser Back onto that entry does, instead of a navigation that rebuilds the path from the route. Under the default `trailingSlash: "preserve"`, the committed `state.path` keeps the entry's trailing slash, so the slash no longer sets the router's path apart from the address bar: a traversal onto `/users/view/1/` commits `/users/view/1/`, where it committed `/users/view/1`.

  The page the router shows is read the way every entry is, so its entries are skipped whatever trailing slash either URL keeps: from `/users/view/2/`, an earlier entry at `/users/view/2` or `/users/view/2/` is no destination. A "previous product" button on such a page reaches the previous product rather than the one on screen. The 0.19.0 note that an earlier entry at the URL of a page with a trailing slash is still a destination no longer holds.

  **Breaking Change:** when the route has no other entry, a call that reached an entry of the page the router shows now rejects with `No history entry for route "<name>"`. After the call, `getState().path` keeps the entry's trailing slash, where it was the path a navigation to the route builds.

  **Migration:** handle the `No history entry for route` rejection as for a route with no entry. After `traverseToLast()`, check the route by name and params — `router.isActiveRoute(name, params)` — rather than comparing `state.path` with `buildPath()`, or set `trailingSlash` to `"never"` or `"always"`, under which the two paths are equal.

## 0.19.0

### Minor Changes

- [#3052](https://github.com/greydragon888/real-router/pull/3052) [`1d17623`](https://github.com/greydragon888/real-router/commit/1d17623b2a0a47a16a766138ef63572dc5484797) Thanks [@greydragon888](https://github.com/greydragon888)! - `traverseToLast()` skips the history entries of the page the router shows ([#3048](https://github.com/greydragon888/real-router/issues/3048))

  `router.traverseToLast(name)` goes to the last history entry of `name` that is not the page the router shows. Besides the current entry, it now skips every entry whose navigation builds the path of that page, which core refuses as `SAME_STATES`: the same page with another fragment, or the same URL visited earlier. Such an entry was selected before, and the browser stayed. A "previous product" button on a product page whose tabs push fragment entries now reaches the previous product.

  A page whose URL keeps a trailing slash under `trailingSlash: "preserve"` is not at the path its navigation builds: the navigation to an earlier entry at `/products/2/` builds `/products/2`, which core does not refuse, so that entry is still a destination, as before.

  **Breaking Change:** INVARIANTS.md B7 said the lookup returns the last entry of the route other than the current one. With history `[home, users.list, users.view, users.list]` and the current entry the last `users.list`, the earlier `users.list` is now skipped, and `traverseToLast("users.list")` rejects with the plain `Error` `No history entry for route "users.list"`, thrown before any navigation starts. It rejected with a `RouterError` whose code is `SAME_STATES`, and core emitted `TRANSITION_ERROR` for it, which `RouterErrorBoundary`, logger-plugin and `events$` received.

  **Migration:** code that checks `error.code === "SAME_STATES"` on a rejection of `traverseToLast()` handles the `No history entry for route` error instead: it carries no `code`, and no `TRANSITION_ERROR` announces it.

## 0.18.0

### Minor Changes

- [#3041](https://github.com/greydragon888/real-router/pull/3041) [`25f0905`](https://github.com/greydragon888/real-router/commit/25f090544260bc80b5939139d9eda1fa0c39a0eb) Thanks [@greydragon888](https://github.com/greydragon888)! - Leave the page where it is on a History API write that keeps the path and the query ([#3036](https://github.com/greydragon888/real-router/issues/3036))

  `history.pushState()` and `replaceState()` whose URL keeps the path and the query of the current entry — the state of a history-backed modal, the fragment a scroll-spy writes — are intercepted with `scroll: "manual"`, and the plugin calls no `event.scroll()` for them, as under the History API and `@real-router/browser-plugin`. The browser scrolled such a write to the top or to the fragment.

  - A link, `location.hash`, and a write to another path or query keep the browser's scroll.
  - `location.href = location.href` and `navigation.navigate(location.href)` at a URL with a fragment report what a write reports, and get no scroll either.

  **Breaking Change:** `history.pushState()` or `replaceState()` on the path and the query the page shows no longer moves the page to the top or to the fragment.

  **Migration:** scroll in the application after such a write: `window.scrollTo(0, 0)`, or `element.scrollIntoView()` for a fragment.

- [#3041](https://github.com/greydragon888/real-router/pull/3041) [`25f0905`](https://github.com/greydragon888/real-router/commit/25f090544260bc80b5939139d9eda1fa0c39a0eb) Thanks [@greydragon888](https://github.com/greydragon888)! - Leave the scroll of a Back or Forward to a page that restores it ([#3036](https://github.com/greydragon888/real-router/issues/3036))

  A Back or Forward in a document whose `history.scrollRestoration` is `"manual"` is intercepted with `scroll: "manual"`, and the plugin calls no `event.scroll()` for it. An adapter's `scrollRestoration` sets `"manual"` in modes `"restore"` and `"top"`. Chromium and Firefox scrolled such a traversal whatever the mode, and in Chromium that scroll landed after the adapter's: Back in mode `"top"` could end where the page was left.

  - A link, `location.hash`, and a navigation to another path or query keep the browser's scroll, to the top or to the fragment.
  - The mode is read when the `navigate` event fires, from the entry the traversal leaves.

  **Breaking Change:** an application that sets `history.scrollRestoration = "manual"` itself gets no scroll from the browser on Back and Forward under this plugin, as under the History API.

  **Migration:** restore the position in the application, or leave `history.scrollRestoration` at `"auto"` to keep the browser's restore.

  With an adapter's `scrollRestoration`, the browser keeps the mode per entry. Switching the mode from `"restore"` or `"top"` to `"native"` within a document resets the active entry alone, so a Back or Forward between two entries made while the earlier mode ran gets no scroll from the browser, as under `@real-router/browser-plugin`.

## 0.17.1

### Patch Changes

- [#3011](https://github.com/greydragon888/real-router/pull/3011) [`5b57cbf`](https://github.com/greydragon888/real-router/commit/5b57cbfbbc81080f367affc1204df41313e09232) Thanks [@greydragon888](https://github.com/greydragon888)! - Refuse a repeat registration with the plugin's own error ([#2974](https://github.com/greydragon888/real-router/issues/2974))

  A registration on a router that already carries the plugin throws an `Error`
  with no `code` before the plugin claims anything:

  ```text
  [navigation-plugin] is already registered on this router — a clone already carries the plugins of its base router
  ```

  A clone counts: `cloneRouter`, and `createRequestScope` through it, re-run the
  base router's plugin factories. Core refused the repeat with
  `RouterError(CONTEXT_NAMESPACE_ALREADY_CLAIMED)`, whose message named another
  plugin. A plugin that holds the `navigation` namespace still meets that refusal.

- Updated dependencies [[`5b57cbf`](https://github.com/greydragon888/real-router/commit/5b57cbfbbc81080f367affc1204df41313e09232)]:
  - @real-router/core@0.170.1

## 0.17.0

### Minor Changes

- [#2888](https://github.com/greydragon888/real-router/pull/2888) [`f4d68e9`](https://github.com/greydragon888/real-router/commit/f4d68e9c760568baf7a39c36713b4a90ddd9837e) Thanks [@greydragon888](https://github.com/greydragon888)! - A navigation that commits while the plugin's traversal travels stands ([#2879](https://github.com/greydragon888/real-router/issues/2879), [#2877](https://github.com/greydragon888/real-router/issues/2877))

  The plugin's write of a commit raced a `traverseTo()` still travelling: the return after a refusal, or `router.traverseToLast()` with a navigation right after it ([#2877](https://github.com/greydragon888/real-router/issues/2877)). In Chromium and Firefox the traversal could land after the write and leave the URL behind the router; in Chromium and WebKit the write could abort it, and the browser reported an unhandled `AbortError` (measured on Chromium 153, Firefox 155 and WebKit 26.6).

  - `navigate`, `replaceState` and `updateCurrentEntry` now wait while a traversal travels, until its `committed` settles or about a second passes, and the write goes onto the entry the traversal reached. `replaceHistoryState()` waits with them. A later traversal drops the writes held before it, and `stop()` and removing the plugin drop them all.
  - A held write runs once the traversal commits and before it finishes. After `router.traverseToLast()` with a navigation right after it, the traversal therefore ends with `navigateerror` (`AbortError`), which the released version did not fire there; the plugin takes the rejected `finished`.
  - In Firefox, a second Back pressed while the plugin returns after a refused Back, with a navigation committed in that moment, now leaves the router on that navigation and the URL on the Back's entry: Firefox 155 announces no `navigate` for a `history.back()` made while a `traverseTo()` travels ([#2884](https://github.com/greydragon888/real-router/issues/2884)), and the held write no longer aborts the return before that Back comes. On the released version it did, and the router and the URL ended in step. Without such a navigation both versions leave the URL on the Back's entry and the router where it was; see README, Limitations.
  - A navigation a newer router navigation cancelled is decided a task after that navigation's end, where it was a microtask, when the handler is already waiting for it. A redirect the application commits in reaction to that end within that task — from a `.catch()`, an `await`, a listener's `setTimeout(0)` — owns the URL; one behind an async guard of its own commits while the return travels and waits with the other writes. A commit to another URL aborts the cancelled navigation, as since [#2802](https://github.com/greydragon888/real-router/issues/2802): `finished` rejects with `AbortError`. A test on fake timers has to run them before that navigation settles.
  - A waiting write that throws no longer reaches its caller: it is reported with `console.error`, which the router's `logger` option does not silence, and the other writes run.
  - The plugin takes the rejections of its own `traverseTo()`, which the browser leaves unhandled: `committed` of a traversal a navigation aborts before its commit, and both promises for an unknown key. A write the browser cancels still reports its `AbortError`, as before: see README, Limitations.
  - The wait lives in `createNavigationBrowser`: a custom `NavigationBrowser` holds nothing. A test double of `navigation` whose `traverseTo()` returns no `committed` counts as landed at once, so its writes run at once, as on the released version.

  **Breaking Change:** while a traversal travels, the history entry the plugin writes in `onTransitionSuccess` waits for it. Until it lands, `location` and `navigation.currentEntry` lag `router.getState()` — after `await navigate()`, in `router.subscribe` and in the hooks of plugins registered after this one — and `peekBack()`, `canGoBack()`, the visit counts and the other history extensions answer from the history before the write; no event of the plugin tells when it lands. `NavigationBrowser.currentEntry` narrows from `NavigationHistoryEntry | null` to `key`, `id`, `index` and `url`, and answers the entry the traversal goes to.

  **Migration:** code that reads where the router stands from `location` or `navigation.currentEntry` right after a commit reads `router.getState()` instead. Code that reads entry state or listens through `NavigationBrowser.currentEntry` reads `navigation.currentEntry`, or holds its own object. An implementation of `NavigationBrowser` compiles unchanged.

## 0.16.0

### Minor Changes

- [#2819](https://github.com/greydragon888/real-router/pull/2819) [`4e1da1c`](https://github.com/greydragon888/real-router/commit/4e1da1c3c4354d42d31a7ed786391b9554f9dd2a) Thanks [@greydragon888](https://github.com/greydragon888)! - A browser navigation that a newer router navigation cancels waits for that navigation's end ([#2802](https://github.com/greydragon888/real-router/issues/2802))

  While a guard held a Back, a Forward or a link the browser started, a router navigation that superseded it was taken to own the URL at the cancel. When that navigation was refused afterwards, the browser stayed on the entry the cancelled navigation reached while the router stayed where it was.

  - The intercept now stays pending until the router navigations announced meanwhile have ended. One that commits owns the URL. One that is refused, or cancelled with nothing newer behind it, sends the browser back to the entry the router stands on, as a refusal does ([#2740](https://github.com/greydragon888/real-router/issues/2740), [#2796](https://github.com/greydragon888/real-router/issues/2796)). A `navigate()` that a `TRANSITION_CANCEL` listener registered before the browser's navigation began starts in a microtask after a guard cancels that navigation quietly is waited for the same way: when a guard refuses it at once, a redirect a listener of that refusal starts in a microtask owns the URL, where the browser was sent back first.
  - The plugin's watch over newer navigations takes a `TRANSITION_SUCCESS` listener for each browser navigation it takes as well. A router whose `limits.maxListeners` (10,000 by default) leaves no room on start, success, error or cancel refuses the watch, and the URL is then left to the other navigations at the cancel, a guard's quiet cancel included — as when the limit refused the watch before.

  **Breaking Change:** `finished` of the cancelled navigation follows that end, where it resolved at the cancel. The plugin's write of a commit to another URL aborts it: `navigateerror` fires with `AbortError`, `finished` rejects, and the browser skips the scroll it applies when a navigation finishes — the page a link or `navigation.navigate()` was superseded on keeps the offset it had, where it was scrolled to the top. A commit to the URL it reached only updates that entry's state, and `finished` resolves. A return rejects it with the router's `RouterError` (`TRANSITION_CANCELLED`). Measured on Chromium 153, Firefox 155 and WebKit 26.6.

  **Migration:** a `navigateerror` listener, or code awaiting `finished`, that reports every rejection as a failure skips the two a newer navigation causes.

  ```diff
   navigation.addEventListener("navigateerror", (event) => {
  +  if (
  +    event.error?.name === "AbortError" ||
  +    event.error?.code === errorCodes.TRANSITION_CANCELLED
  +  ) {
  +    return;
  +  }
  +
     reportFailure(event.error);
   });
  ```

## 0.15.0

### Minor Changes

- [#2800](https://github.com/greydragon888/real-router/pull/2800) [`b02d2e0`](https://github.com/greydragon888/real-router/commit/b02d2e0f3ac7145c7f561317e22032b32a5e472c) Thanks [@greydragon888](https://github.com/greydragon888)! - A browser navigation a guard cancels quietly returns to the entry it started from ([#2796](https://github.com/greydragon888/real-router/issues/2796))

  A guard can cancel a navigation quietly: throw or reject with `RouterError(TRANSITION_CANCELLED)`, or throw an `AbortError`. When it does so on a navigation the browser started — a Back, for one — with no newer navigation behind the cancel, the router stays where it was, and the plugin now takes the browser back to the entry the navigation started from, as it does for a refused one. Before, the URL stayed on the entry the navigation reached while the router stayed on the page it was on.

  - A newer navigation the browser starts, a download, or a router navigation that is neither refused nor cancelled owns the URL, and the plugin leaves it.
  - A router navigation that cancels the browser's and is refused before the plugin recovers leaves nothing that owns the URL, and the browser's navigation returns as well.

  **Breaking Change:** `TRANSITION_CANCELLED` no longer leaves the URL to a newer navigation unconditionally. With none behind the cancel, the plugin returns, and the intercepted navigation rejects with the router's `RouterError`: `finished` rejects and `navigateerror` fires. Before, `finished` resolved and no `navigateerror` fired.

  **Migration:** a `navigateerror` listener, or code awaiting `finished`, that reports every rejection as a failure tells the quiet cancel apart by its code.

  ```diff
   navigation.addEventListener("navigateerror", (event) => {
  +  if (event.error?.code === errorCodes.TRANSITION_CANCELLED) {
  +    return;
  +  }
  +
     reportFailure(event.error);
   });
  ```

### Patch Changes

- [#2800](https://github.com/greydragon888/real-router/pull/2800) [`b02d2e0`](https://github.com/greydragon888/real-router/commit/b02d2e0f3ac7145c7f561317e22032b32a5e472c) Thanks [@greydragon888](https://github.com/greydragon888)! - A navigation that arrives no longer drops the record of a newer one (same class as [#2796](https://github.com/greydragon888/real-router/issues/2796))

  A navigation the browser starts right after another lands — from a `router.subscribe` listener through a microtask, before the plugin's handler for the first one resumes — keeps the record the plugin took for it. A navigation the router refuses after that now returns to the entry the router stands on. Before, the first navigation's arrival dropped the newer one's record, and the refusal took the browser to the newer navigation's entry, which the router never reached.

- Updated dependencies [[`b02d2e0`](https://github.com/greydragon888/real-router/commit/b02d2e0f3ac7145c7f561317e22032b32a5e472c), [`b02d2e0`](https://github.com/greydragon888/real-router/commit/b02d2e0f3ac7145c7f561317e22032b32a5e472c)]:
  - @real-router/core@0.151.0

## 0.14.4

### Patch Changes

- [#2780](https://github.com/greydragon888/real-router/pull/2780) [`2350fec`](https://github.com/greydragon888/real-router/commit/2350fec5adcf8502a1186d7d29a26f1d00f20e82) Thanks [@greydragon888](https://github.com/greydragon888)! - A navigation's record belongs to the transition it starts ([#2754](https://github.com/greydragon888/real-router/issues/2754), [#2753](https://github.com/greydragon888/real-router/issues/2753))

  The plugin stages a record for the navigations that carry metadata — a browser
  navigation, `traverseToLast()` and the document's `navigation.activation`: the
  `state.context.navigation` metadata and, for `traverseToLast()`, the history
  entry to traverse to. It kept one record for the whole router, and the hooks
  that consumed and retired it could not tell which transition it belonged to,
  so overlapping navigations took each other's:

  - A navigation that superseded a `traverseToLast()` an async guard held
    consumed its record — Back, `navigation.navigate()`, `history.pushState()` to
    a URL with or without a route, `router.navigate()` — and so did a
    `router.navigate()` started from inside one of its guards. The router
    committed the newer route, and the browser traversed to the entry
    `traverseToLast()` was going to ([#2754](https://github.com/greydragon888/real-router/issues/2754)).
  - A browser navigation that superseded a `router.navigate()` an async guard
    held lost its metadata to the superseded transition's cancel hook. Its guards
    read no `toState.context.navigation`, and the state published
    `navigationType: "replace"` and `direction: "unknown"` without the
    navigation's `info` ([#2753](https://github.com/greydragon888/real-router/issues/2753)).
  - A browser navigation in flight published `"replace"` / `"unknown"` the same
    way when an unrelated router call was refused as `SAME_STATES` or
    `ROUTE_NOT_FOUND`; its guards had already read its metadata.

  The transition a navigation starts now takes its record at its start, and that
  transition's success publishes it and no other: the plugin finds a
  transition's record by the `state.context` object the transition carries from
  its start to its commit. A commit that starts no transition —
  `navigateToNotFound()`, among others — takes the record of the browser
  navigation whose router call makes it, and a transition that starts inside
  that call takes none of it. A record no transition took is dropped when its
  call returns, and a navigation nested in another's call leaves the outer
  record in place.

  The same change fixes three older arcs of the class:

  - A navigation that a route's `canDeactivate` guard starts while the router
    checks a URL no route matches published that browser navigation's metadata.
  - A commit made inside such a check — a navigation to a URL no route matches
    that the browser handles, or an app's own `navigateToNotFound()` — left the
    outer navigation with metadata derived from its options. An app's commit
    there publishes the outer navigation's metadata, as before.
  - A refused navigation the browser handles inside `traverseToLast()`'s call
    replaced the traverse's metadata with its own.

  Edge cases that change with it:

  - A browser navigation that supersedes the start transition publishes its own
    metadata, not metadata derived from the transition's options.
  - The `navigation.activation` metadata goes to the router's first transition or
    commit. A `start()` refused before it begins one — strict mode on a URL no
    route matches — leaves it to the next `start()`, and so does a
    `traverseToLast()` refused before the router starts. A plugin installed on a
    router whose `getState()` or `getPreviousState()` returns a state publishes
    none.

  Not supported: starting a navigation from inside another navigation's router
  call or from inside a router notification — from an abort handler of the
  navigation that call supersedes, or by restarting the router with `stop()` and
  `start()` from a listener. The navigation started there can take the other's
  metadata, or leave it without its own. In some of these orders the previous
  version published the right metadata: a `traverseToLast()` whose superseded
  navigation's abort handler starts a navigation a guard holds, and a restart
  from a listener of the transition `traverseToLast()` supersedes, now publish
  `"push"` instead of traversing; a restart while a start on a URL no route
  matches is announced now gives the activation to the restarted router instead
  of that page.

## 0.14.3

### Patch Changes

- [#2759](https://github.com/greydragon888/real-router/pull/2759) [`53a724f`](https://github.com/greydragon888/real-router/commit/53a724f16eee7997ec063554e4f28e2f21e1b3f0) Thanks [@greydragon888](https://github.com/greydragon888)! - A router path that starts with `//` is written as a URL on the page's own origin ([#2758](https://github.com/greydragon888/real-router/issues/2758))

  With an empty `base`, the URL the plugin wrote and `router.buildUrl` returned was the router path as is, and a URL that starts with `//` names a host: the Navigation API navigated to that host. Such a path — a splat value that begins with `/` under `urlParamsEncoding: "uri"` or `"none"` — now gets a `/.` prefix. The browser drops the dot segment, so the pathname is the router path and the host is the page's.

- Updated dependencies [[`53a724f`](https://github.com/greydragon888/real-router/commit/53a724f16eee7997ec063554e4f28e2f21e1b3f0)]:
  - @real-router/core@0.148.1

## 0.14.2

### Patch Changes

- [#2752](https://github.com/greydragon888/real-router/pull/2752) [`8848c45`](https://github.com/greydragon888/real-router/commit/8848c452117fc29842cc5bf943435e9caf849091) Thanks [@greydragon888](https://github.com/greydragon888)! - A navigation the browser makes to a URL the router rewrites scrolls as a navigation to the router's URL does ([#2751](https://github.com/greydragon888/real-router/issues/2751))

  When the router lands on another URL than the one such a navigation was given — a `forwardTo` source, a trailing slash `trailingSlash: "never"` strips, a query `defaultSearch` adds, among others — the plugin wrote the router's URL after the transition. That write is a navigation of its own: it aborted the browser's, and the browser skipped the scroll it applies when a navigation finishes. The new route showed at the old page's scroll position, a link with a fragment did not scroll to it, and Back or Forward onto such an entry did not restore its position. `navigateerror` fired with `AbortError`, and `finished` of the `navigation.navigate()` call rejected with it.

  - In a browser with precommit handlers — Chrome 141 and Firefox 147, no released Safari (MDN) — a link, a GET form, `navigation.navigate()`, `location.assign()` or `location.replace()` gets the router's URL before its commit, from a precommit handler's `redirect()`. The plugin has nothing to rewrite afterwards: the browser scrolls to the top or to the fragment, `finished` resolves, and `navigateerror` does not fire.
  - Such a navigation commits one microtask after the call that starts it, and the router's transition starts then; both happened within the call. In that microtask it is a pending navigation: a newer navigation or a download cancels it before its commit. A router navigation started in the same task runs first, and one an async guard still holds when the redirected navigation commits is superseded by it. A link the router refuses leaves the entry ahead of the page at the router's URL instead of the one it was given.
  - Where no redirect is made — `history.pushState()` and `history.replaceState()`, which a precommit handler would make return before the URL changes; Back and Forward, whose traversal `redirect()` refuses; a browser without precommit handlers; a navigation made while the router is starting, which commits within the call as before — the plugin asks the browser for the scroll its write cancelled, with `event.scroll()`. So it does when the app writes the URL as the router lands, as `router.replaceHistoryState()` from a subscriber does, on a URL no route matches too. `navigateerror` still fires there.

  Measured on Chromium 153, Firefox 155 and WebKit 26.6, and on Chromium 139, which has no precommit handlers. Back or Forward onto an entry whose URL the router rewrites gets its scroll position back in Chromium only; Firefox and WebKit end at the top. The scroll `event.scroll()` applies comes even when another `navigate` listener intercepted the navigation with `scroll: "manual"`, and that listener's own `event.scroll()` then throws `InvalidStateError`: a navigation scrolls once.

## 0.14.1

### Patch Changes

- [#2749](https://github.com/greydragon888/real-router/pull/2749) [`64af496`](https://github.com/greydragon888/real-router/commit/64af4963575a71fd9055200db18a6a14301d1c6c) Thanks [@greydragon888](https://github.com/greydragon888)! - A navigation the browser makes to a URL the router rewrites leaves no extra history entry and no stale URL ([#2744](https://github.com/greydragon888/real-router/issues/2744))

  The browser commits the entry of a link, `navigation.navigate()`, `location.assign()` or `history.pushState()` before the router runs. When the router lands on another URL — a `forwardTo` source, a trailing slash `trailingSlash: "never"` strips, a query `defaultSearch` adds — the plugin left that entry as it was:

  - From another route, it pushed the router's URL on top, and the navigation left two entries. The first Back landed on the browser's entry, the router answered `SAME_STATES`, and the page did not change.
  - On the route the router already shows, it wrote nothing, and the address bar kept the URL the browser was given — after a push, a replace, or a Back or Forward onto such an entry.

  The plugin now rewrites the entry the browser committed:

  - The write picks push or replace with `shouldReplaceHistory`, as browser-plugin and hash-plugin do, and a navigation the browser started carries `replace: true`. An explicit `replace: false` on the first navigation pushes. `state.context.navigation.navigationType` still reports `"push"` for a push.
  - On `SAME_STATES` the plugin gives an entry at another path or query the router's URL, as the History API plugins do. A fragment that changes on the router's own URL, as a third party's `history.replaceState` changes it, is left as it is.
  - A link to another URL of the route the router shows, with another fragment than the published one, runs a transition, as a fragment-only link does, and publishes that fragment.
  - The URL a recovery writes is the router state's own path, so it keeps a trailing slash `trailingSlash: "preserve"` keeps.

  A link to another URL of the page the router already shows leaves two entries at the router's URL, as under hash-plugin. The plugin's write ends the browser's navigation, so the browser does not scroll after it, as after any link the router rewrites.

## 0.14.0

### Minor Changes

- [#2745](https://github.com/greydragon888/real-router/pull/2745) [`5f3acac`](https://github.com/greydragon888/real-router/commit/5f3acac2de96d2acc066260457c16b46852fba5b) Thanks [@greydragon888](https://github.com/greydragon888)! - A navigation the router refuses takes the browser back to the entry the router stands on, instead of rewriting the entry it reached ([#2740](https://github.com/greydragon888/real-router/issues/2740))

  **Breaking Change:** the Navigation API commits an intercepted navigation before the handler runs and does not undo it when the handler rejects. When the router refused — a `canDeactivate` or `canActivate` guard, any other `RouterError`, a crash inside the transition — the plugin wrote the router's URL into the entry the browser stood on, which is the destination. A refused Back from `[/home, /users/42]` left `[/users/42, /users/42]`: the page left behind was gone, replaced by a copy of the current page. A refused link to a route left a copy of the current page ahead of it, so Back from there repeated the page.

  The plugin now calls `traverseTo()` with the key of the entry the router stands on — the one the navigation started from, or, for a navigation that cancels another the router was still taking, that one's origin:

  - the return moves no entry — the page a refused Back or Forward left behind is still one step away;
  - a refused push (a link, `location.assign()` or `navigation.navigate()` to a route) leaves its own entry one step ahead of the page, until the next push from there replaces it; until then `canGoForward()` is `true`, `peekForward()` returns the refused route, and the visit counts include it;
  - a refused `replace` keeps its entry, and the plugin rewrites it as before; so does a recovery whose `traverseTo` throws;
  - a navigation the router commits between the refusal and the recovery — a redirect a `TRANSITION_ERROR` listener queues — owns the URL, and nothing is written;
  - the return is the plugin's own traversal and starts no transition.

  A navigation to a URL no route matches recovers the same way. Under `allowNotFound: true`, a `navigateToNotFound()` the current route's `canDeactivate` refuses takes the browser back; under `allowNotFound: false`, `ROUTE_NOT_FOUND` does. Both left the URL where the navigation put it while the router stayed. A download that cancels a navigation the router is still taking returns too, and does nothing once the router has stopped or committed another navigation.

  After a return the intercept rejects with the refusal, so `finished` of a refused navigation rejects with the router's error (`CANNOT_DEACTIVATE`, …) where it rejected with `AbortError`, and `navigateerror` carries it. A refused `replace` still rejects with `AbortError`. A handler that resolved would have the browser restore the scroll position of the entry it reached onto the page the router stayed on (measured on Chromium 153).

  A page the router keeps refusing to enter — an authenticated one after logout — stays in history and turns Back away each time.

  **Migration:** observe a refusal through `onTransitionError` or the router's `TRANSITION_ERROR` event. Code that matched `AbortError` on `finished` of a refused navigation sees the router's error instead.

## 0.13.0

### Minor Changes

- [#2742](https://github.com/greydragon888/real-router/pull/2742) [`4ea5fd7`](https://github.com/greydragon888/real-router/commit/4ea5fd7c7a055cd07d2a44bfb82cd8237fa2ea62) Thanks [@greydragon888](https://github.com/greydragon888)! - The `navigate` handler leaves to the browser what the browser performs itself: a link, redirect or form to a URL with no route, a form POST, a reload and a download ([#2724](https://github.com/greydragon888/real-router/issues/2724))

  **Breaking Change:** the handler took over every navigation it could intercept. It now declines four kinds, and the browser performs them as it does under `@real-router/browser-plugin`, which listens to `popstate` only:

  - a navigation that would load a new document (`event.destination.sameDocument` is `false`) to a URL that matches no route — a plain `<a href>`, `location.assign()`, `location.replace()`, `navigation.navigate()` or a GET form. The browser requests the page; the router no longer handles it in place.
  - a POST form submission (`event.formData` is set) to any URL — the body reaches the server.
  - a download (`event.downloadRequest` is set) from any URL — an `<a download>` downloads.
  - a reload (`event.navigationType` is `"reload"`) — `location.reload()` and `navigation.reload()` reload the document. On a URL with a route, `location.reload()` did not reload the document; where that URL showed the router's own state, the router refused it with `SAME_STATES`, which reached `onTransitionError` — `RouterErrorBoundary` and `logger-plugin` included.

  A declined navigation:

  - consults no `canDeactivate` guard, because the router never sees it — a page the browser leaves is protected by `beforeunload`, as under `browser-plugin`;
  - emits no `ROUTE_NOT_FOUND` through `onTransitionError` under `allowNotFound: false`;
  - stages no `state.context.navigation` for the router's next transition.

  Links and `location.assign()` to a URL with a route stay single-page navigations. A same-document navigation to a URL with no route — `history.pushState()`, Back or Forward to an entry of this document — is still the router's: `navigateToNotFound()` under `allowNotFound: true`, `ROUTE_NOT_FOUND` otherwise.

  Starting a download cancels a navigation the router is still taking, with its URL already committed, and keeps the document. The plugin then writes the URL of the route the router stayed on, on the next task, as it does after a refused guard.

  **Migration:**

  - To keep URLs no route matches inside the application, declare a catch-all route (a splat such as `/*rest`): its URLs match, so the router takes them.
  - For a soft reload, call `router.navigate(name, params, search, { reload: true })` rather than `location.reload()`.
  - Under `allowNotFound: false`, a server that serves the application for any URL makes such a page start with `router.start()` rejecting `ROUTE_NOT_FOUND`, as a direct visit to that URL already does.

## 0.12.0

### Minor Changes

- [#2299](https://github.com/greydragon888/real-router/pull/2299) [`9b088dd`](https://github.com/greydragon888/real-router/commit/9b088dd8571f51da88c0703fef7b1d96bfaefa45) Thanks [@greydragon888](https://github.com/greydragon888)! - Declare `@real-router/core` as a peer, not a dependency ([#2294](https://github.com/greydragon888/real-router/issues/2294))

  Core identifies a router by object identity in a module-level `WeakMap`, so two
  copies in one dependency tree mean two registries and a router built by one is
  refused by the other. As a plain `dependency` the second copy is installable by
  ordinary resolution: a caret range on a `0.x` version pins to the MINOR, and this
  package bumps its minor whenever core does.

  As a peer the installer keeps ONE copy. `@real-router/route-utils`,
  `@real-router/ssr-data-plugin` and `@real-router/rsc-server-plugin` already
  declared it this way; this finishes the migration for the rest.

  Applications that already list `@real-router/core` explicitly are unaffected.
  npm installs peers automatically since v7, and pnpm does when `auto-install-peers`
  is on (its default since v8). **Yarn does not** — a Yarn project must add
  `@real-router/core` to its own dependencies.

### Patch Changes

- Updated dependencies [[`9b088dd`](https://github.com/greydragon888/real-router/commit/9b088dd8571f51da88c0703fef7b1d96bfaefa45)]:
  - @real-router/core@0.135.0

## 0.11.0

### Minor Changes

- [#2292](https://github.com/greydragon888/real-router/pull/2292) [`f9d41fc`](https://github.com/greydragon888/real-router/commit/f9d41fc60760436f6a1fd5d98744e368f6a78142) Thanks [@greydragon888](https://github.com/greydragon888)! - A plugin-built URL runs a `forwardState` interceptor ONCE

  `buildUrl` resolves through `forwardState` and then prints. Until now it printed
  through `router.buildPath`, which runs the same chain again one door lower
  ([#2087](https://github.com/greydragon888/real-router/issues/2087)), so a single URL invoked every registered interceptor twice. It now
  prints through `PluginApi.buildPathResolved`, the seam-free printer.

  The URL is unchanged for an idempotent interceptor, which both first-party seam
  plugins are. A stateful one — a counter, a cache warmer, a logger — sees one
  invocation per URL where it previously saw two.

### Patch Changes

- Updated dependencies [[`f9d41fc`](https://github.com/greydragon888/real-router/commit/f9d41fc60760436f6a1fd5d98744e368f6a78142)]:
  - @real-router/core@0.134.0

## 0.10.2

### Patch Changes

- Updated dependencies [[`907fa45`](https://github.com/greydragon888/real-router/commit/907fa45276873c40e802ba4d5f0f66d4ba1142e0)]:
  - @real-router/core@0.133.0

## 0.10.1

### Patch Changes

- [#2265](https://github.com/greydragon888/real-router/pull/2265) [`27e1ed7`](https://github.com/greydragon888/real-router/commit/27e1ed7c2c0cceca3c00670aa04136f306f744be) Thanks [@greydragon888](https://github.com/greydragon888)! - A rendered href no longer raises the commit-time param diagnostic ([#2248](https://github.com/greydragon888/real-router/issues/2248))

  With `@real-router/validation-plugin` installed, building an href for a route
  carrying app-level data in `params` printed `reportUndeclaredParamKey` on every
  first render of that route+key pair. That diagnostic is advice about a state you
  are about to COMMIT — core records the discriminator as "a predicate commits
  nothing", which is why `canNavigateTo` is silent despite sharing `navigate`'s
  form. An href commits nothing either.

  The render door now resolves the `forwardTo` chain through `forwardState` and
  prints with `buildPath`, instead of asking the committing producer for a whole
  `State` and keeping one string from it. Hrefs are unchanged — forwarding chains
  of any length included — and the channel-correctness refusal added in [#2250](https://github.com/greydragon888/real-router/issues/2250) is
  untouched, since it lives on the same seam.

## 0.10.0

### Minor Changes

- [#2257](https://github.com/greydragon888/real-router/pull/2257) [`e6373a8`](https://github.com/greydragon888/real-router/commit/e6373a8a2f71f745970e84f2966e639a29257fee) Thanks [@greydragon888](https://github.com/greydragon888)! - `router.buildUrl` resolves `forwardTo` ([#2250](https://github.com/greydragon888/real-router/issues/2250))

  The shared builder behind this plugin's `buildUrl` asked `router.buildPath`,
  which is the LITERAL form by record — it answers about the route it was NAMED.
  A `<Link>` to a `forwardTo` source therefore rendered the source's URL while its
  own click committed the target's, and the plugin rewrote the address bar right
  after. It now builds from `buildNavigationState`, the same door
  `replaceHistoryState` has taken since [#1585](https://github.com/greydragon888/real-router/issues/1585). An unknown route still throws: the
  `??` keeps `router.buildPath` as the failure shape.

  ⚠ **A second divergence closes with it.** The channel guard ([#1572](https://github.com/greydragon888/real-router/issues/1572)) has always
  thrown on the click when a route's declared query name is handed in the PATH
  bag; `router.buildPath` answers the literal path, so the URL this builder
  produced was a working address for an intent that could not commit. Asking the
  resolving door makes this builder throw there too — `<Link routeName="q"
routeParams={{ page: "2" }}>` on a route declaring `?page` now renders no href
  instead of one its own click refuses. The fix is the same it always was: pass it
  in `routeSearch`.

## 0.9.20

### Patch Changes

- Updated dependencies [[`64fef0e`](https://github.com/greydragon888/real-router/commit/64fef0ef6156dc38cb7bef68edbd0530474bef26)]:
  - @real-router/core@0.132.0

## 0.9.19

### Patch Changes

- [#2232](https://github.com/greydragon888/real-router/pull/2232) [`7651712`](https://github.com/greydragon888/real-router/commit/7651712a7c77a9db5e19e445132c68baed637486) Thanks [@greydragon888](https://github.com/greydragon888)! - a superseded traverse no longer retires its successor's record ([#2067](https://github.com/greydragon888/real-router/issues/2067))

  `traverseToLast` stages its record — `navigationType: "traverse"`, the entry key
  and the destination hash — into one plugin-global slot, then calls `navigate()`.
  When a second call staged its own and superseded the first, core fired the FIRST
  transition's `onTransitionCancel`, which retired whatever was in the slot; by
  then that was the SECOND call's record. The second navigation went on to succeed,
  found no traverse key, and degraded into a plain push.

  ⚠ **The user-visible half is the history stack, not the metadata.** A traverse
  that degrades to a push does not return to the entry the user meant — it leaves
  that entry behind them and puts a duplicate in front. Measured against a stub
  browser: `navigate(/users/view/7,push)` where `traverseTo(<key>)` was due, and a
  committed `navigationType: "push"` where `"traverse"` was.

  The record now carries an OWNER. `traverseToLast` claims it and retires it from
  its own promise, so a rejection only clears a record still its own; the lifecycle
  hooks retire an UNOWNED record, which is the browser-driven path that has no
  competing owner. The synchronous facade refusal keeps its existing retirement —
  that door already scoped itself to the sync case for exactly this reason.

  ⚠ **[#1802](https://github.com/greydragon888/real-router/issues/1802) pulls the other way and stays satisfied.** There the record SURVIVES a
  navigation that never started, so a later unrelated navigation replayed a stale
  traverse; a fix for either that ignores the other re-opens it. Its five cells are
  green, and removing the ownership guard reds this issue's cell alone with the
  original symptom.

## 0.9.18

### Patch Changes

- Updated dependencies [[`2f389df`](https://github.com/greydragon888/real-router/commit/2f389dfacc9017dd79c43c42928c9339784403ec), [`2f389df`](https://github.com/greydragon888/real-router/commit/2f389dfacc9017dd79c43c42928c9339784403ec), [`2f389df`](https://github.com/greydragon888/real-router/commit/2f389dfacc9017dd79c43c42928c9339784403ec)]:
  - @real-router/core@0.131.0

## 0.9.17

### Patch Changes

- Updated dependencies [[`be181b8`](https://github.com/greydragon888/real-router/commit/be181b876a28627aaac4d14f2ba3b4332f1623c8)]:
  - @real-router/core@0.130.0

## 0.9.16

### Patch Changes

- Updated dependencies [[`8266141`](https://github.com/greydragon888/real-router/commit/8266141e61597bf4cd83ba7d6c38a0f11db31c1c)]:
  - @real-router/core@0.129.0

## 0.9.15

### Patch Changes

- Updated dependencies [[`5ea7504`](https://github.com/greydragon888/real-router/commit/5ea75040d87450269f7990dd1f5bcfcff26b59ff)]:
  - @real-router/core@0.128.0

## 0.9.14

### Patch Changes

- Updated dependencies [[`2cf4754`](https://github.com/greydragon888/real-router/commit/2cf4754458284abf5b89be09f88ecf55b5c31ae9)]:
  - @real-router/core@0.127.0

## 0.9.13

### Patch Changes

- [#2186](https://github.com/greydragon888/real-router/pull/2186) [`c3b5662`](https://github.com/greydragon888/real-router/commit/c3b566254822f5ac3e18c5e82734aea563947272) Thanks [@greydragon888](https://github.com/greydragon888)! - The shared browser sleeve reads the fragment slot once and snapshots nested bags ([#2141](https://github.com/greydragon888/real-router/issues/2141))

  **The fragment slot is gated and printed from ONE read.** `createPluginBuildUrl`
  and `createReplaceHistoryState` each asked `opts.hash === undefined` and then
  normalised `opts.hash` — two reads of an object the application owns, so a value
  answering differently between them was admitted on one and used from the other.
  Measured: the gate saw `FIRST` and the URL carried `SECOND`.

  **A restored entry's NESTED bags are snapshotted too.** [#1837](https://github.com/greydragon888/real-router/issues/1837) pinned the four
  top-level members of `history.state`; the nested `params` / `search` went into
  that snapshot BY REFERENCE, and `isStateStrict` screens both by VALUE — so the
  guard walked the caller's object and `makeState` walked it again. A key inside
  either could answer one thing to the verdict and another to the commit.

  ⚠ Reachability, because it decides the priority: a real browser runs
  StructuredSerializeForStorage on `pushState`, so a genuine entry cannot drift.
  This is the synthetic-`PopStateEvent` and jsdom path — the test environment. What
  it buys is that a test cannot construct a committed state the guard never
  approved.

  ⚠ The nested copy turns on the PROTOTYPE, not on `typeof`, and the first form of
  it got that wrong: `{ id: "1", __proto__: {…} }` sets the prototype and creates
  no own key, so a `typeof`-gated spread handed the guard a plain object and the
  existing `security.test.ts` went from REFUSING that entry to committing it. One
  term short and the copy laundered exactly the shape the guard exists to refuse.

- Updated dependencies [[`c3b5662`](https://github.com/greydragon888/real-router/commit/c3b566254822f5ac3e18c5e82734aea563947272), [`c3b5662`](https://github.com/greydragon888/real-router/commit/c3b566254822f5ac3e18c5e82734aea563947272)]:
  - @real-router/core@0.126.12

## 0.9.12

### Patch Changes

- Updated dependencies [[`48ac003`](https://github.com/greydragon888/real-router/commit/48ac0035f14e7ba8ddf073b96d6df9c2acfe90fd)]:
  - @real-router/core@0.126.0

## 0.9.11

### Patch Changes

- Updated dependencies [[`b34ff6c`](https://github.com/greydragon888/real-router/commit/b34ff6cb71fea684105f69839c653e369a0aa6a0)]:
  - @real-router/core@0.125.0

## 0.9.10

### Patch Changes

- Updated dependencies [[`a859a82`](https://github.com/greydragon888/real-router/commit/a859a82b900124f6ade96e32056a7b9f5828b848)]:
  - @real-router/core@0.124.0

## 0.9.9

### Patch Changes

- Updated dependencies [[`0fd94e5`](https://github.com/greydragon888/real-router/commit/0fd94e56611b763280b277063171f57c93b4fc73)]:
  - @real-router/core@0.123.0

## 0.9.8

### Patch Changes

- Updated dependencies [[`75c0ad3`](https://github.com/greydragon888/real-router/commit/75c0ad3bfb5f573e518bf8ac6e18eb4bdbd77dc2), [`75c0ad3`](https://github.com/greydragon888/real-router/commit/75c0ad3bfb5f573e518bf8ac6e18eb4bdbd77dc2)]:
  - @real-router/core@0.122.0

## 0.9.7

### Patch Changes

- Updated dependencies [[`1cff33c`](https://github.com/greydragon888/real-router/commit/1cff33cee5656c264a02ded60a895909d837166f)]:
  - @real-router/core@0.121.0

## 0.9.6

### Patch Changes

- [#2076](https://github.com/greydragon888/real-router/pull/2076) [`5a672d3`](https://github.com/greydragon888/real-router/commit/5a672d314016f9f88e4ccb8f548f9b757dd998f2) Thanks [@greydragon888](https://github.com/greydragon888)! - The navigation records read a captured `Object.freeze` ([#2073](https://github.com/greydragon888/real-router/issues/2073))

  A value this package freezes at RUNTIME was frozen through the live
  `Object.freeze`, so an application that re-pointed the intrinsic after boot got
  back an object that is not frozen at all. It now reads a module-load capture.

  ⚠ Capture narrows the window from "any time after boot" to "before this module
  loads"; a shim evaluated ahead of the router still wins ([#1798](https://github.com/greydragon888/real-router/issues/1798)). It is robustness
  against polyfills, instrumentation, extensions and test doubles, not a security
  boundary. Module-scope constants are out of scope by the same argument — they are
  frozen before any application code can run.

- Updated dependencies [[`5a672d3`](https://github.com/greydragon888/real-router/commit/5a672d314016f9f88e4ccb8f548f9b757dd998f2), [`5a672d3`](https://github.com/greydragon888/real-router/commit/5a672d314016f9f88e4ccb8f548f9b757dd998f2)]:
  - @real-router/core@0.120.1

## 0.9.5

### Patch Changes

- Updated dependencies [[`b35222d`](https://github.com/greydragon888/real-router/commit/b35222d062fad5b17c1939f64c685ac7ace27931)]:
  - @real-router/core@0.120.0

## 0.9.4

### Patch Changes

- [#2068](https://github.com/greydragon888/real-router/pull/2068) [`11db2e0`](https://github.com/greydragon888/real-router/commit/11db2e0999cb3e556729d24cb35821a59bca4740) Thanks [@greydragon888](https://github.com/greydragon888)! - A refused `traverseToLast()` no longer hijacks the next navigation ([#1802](https://github.com/greydragon888/real-router/issues/1802))

  `traverseToLast` stages a pending traverse record before starting the
  navigation that consumes it, and the three lifecycle hooks were its only
  readers. A navigation refused **synchronously** at the facade — the reentrancy
  ban, which an app reaches by calling `traverseToLast` from a `router.subscribe`
  listener — emits no hook at all, so the record stayed set: the next, unrelated
  `navigate()` sent the browser to the stale entry while the router committed a
  different route, and that transition wore the traverse's metadata
  (`navigationType: "traverse"`) instead of its own.

  The record is now retired on that door too, through the single helper the
  cancel and error hooks already share.

- Updated dependencies [[`11db2e0`](https://github.com/greydragon888/real-router/commit/11db2e0999cb3e556729d24cb35821a59bca4740)]:
  - @real-router/core@0.119.1

## 0.9.3

### Patch Changes

- Updated dependencies [[`9553b9f`](https://github.com/greydragon888/real-router/commit/9553b9f879e4a7d6535b2243bc8e9fbbbc41a9b1)]:
  - @real-router/core@0.119.0

## 0.9.2

> ⚠ **Never published** — there is no `0.9.2` on npm and no git tag for it. The release run that allocated this number never reached the registry; the entries below ship in **0.9.3**.

### Patch Changes

- Updated dependencies [[`c6aff93`](https://github.com/greydragon888/real-router/commit/c6aff93137d7833df2adec104790187ff2d19399)]:
  - @real-router/core@0.118.0

## 0.9.1

### Patch Changes

- Updated dependencies [[`505ec29`](https://github.com/greydragon888/real-router/commit/505ec29c62b5bb80492378e3d12cd89556a6226f)]:
  - @real-router/core@0.117.0

## 0.9.0

### Minor Changes

- [#2044](https://github.com/greydragon888/real-router/pull/2044) [`9305e56`](https://github.com/greydragon888/real-router/commit/9305e56f0e3d76c4ac5694367f876d778bf13e0e) Thanks [@greydragon888](https://github.com/greydragon888)! - A `RouterError` this package throws is frozen ([#1964](https://github.com/greydragon888/real-router/issues/1964))

  Aligns with core, where every thrown `RouterError` has been frozen since [#1960](https://github.com/greydragon888/real-router/issues/1960).
  Measured on the `onTransitionError` channel: ONE instance is handed to every
  plugin hook of a dispatch, so an in-place write by one rewrites what the next one
  reads — and a consumer catching an error could not tell which package produced
  the shape it got.

  **Behaviour change:** annotating a caught `RouterError` from this package (`err.appCode = 1`)
  now throws, as it already does for core’s. Swept across the repository before shipping —
  no test or source annotates one.

### Patch Changes

- Updated dependencies [[`9305e56`](https://github.com/greydragon888/real-router/commit/9305e56f0e3d76c4ac5694367f876d778bf13e0e), [`9305e56`](https://github.com/greydragon888/real-router/commit/9305e56f0e3d76c4ac5694367f876d778bf13e0e), [`9305e56`](https://github.com/greydragon888/real-router/commit/9305e56f0e3d76c4ac5694367f876d778bf13e0e)]:
  - @real-router/core@0.116.0

## 0.8.37

### Patch Changes

- Updated dependencies [[`9134481`](https://github.com/greydragon888/real-router/commit/913448155c181b6f712a9e9d0da4b949d80703a4)]:
  - @real-router/core@0.115.0

## 0.8.36

### Patch Changes

- Updated dependencies [[`fda4b60`](https://github.com/greydragon888/real-router/commit/fda4b60c0fe87b03d45d9058af150ae55d250a4c)]:
  - @real-router/core@0.114.0

## 0.8.35

### Patch Changes

- Updated dependencies [[`47bc18d`](https://github.com/greydragon888/real-router/commit/47bc18dbbbc77b5c71b34fc0f587bc3084756493), [`47bc18d`](https://github.com/greydragon888/real-router/commit/47bc18dbbbc77b5c71b34fc0f587bc3084756493), [`47bc18d`](https://github.com/greydragon888/real-router/commit/47bc18dbbbc77b5c71b34fc0f587bc3084756493), [`47bc18d`](https://github.com/greydragon888/real-router/commit/47bc18dbbbc77b5c71b34fc0f587bc3084756493)]:
  - @real-router/core@0.113.0

## 0.8.34

### Patch Changes

- Updated dependencies [[`96d0400`](https://github.com/greydragon888/real-router/commit/96d0400d823c3aed9d9afc0044ebee663b8669bb)]:
  - @real-router/core@0.112.0

## 0.8.33

### Patch Changes

- Updated dependencies [[`d448814`](https://github.com/greydragon888/real-router/commit/d448814d224c1fb1e6d3288843ea7851a5c253a6)]:
  - @real-router/core@0.111.0

## 0.8.32

### Patch Changes

- Updated dependencies [[`e96dea4`](https://github.com/greydragon888/real-router/commit/e96dea4757742fabc07d74752f1a24eab56512dc), [`e96dea4`](https://github.com/greydragon888/real-router/commit/e96dea4757742fabc07d74752f1a24eab56512dc), [`e96dea4`](https://github.com/greydragon888/real-router/commit/e96dea4757742fabc07d74752f1a24eab56512dc), [`e96dea4`](https://github.com/greydragon888/real-router/commit/e96dea4757742fabc07d74752f1a24eab56512dc)]:
  - @real-router/core@0.110.0

## 0.8.31

### Patch Changes

- [#1995](https://github.com/greydragon888/real-router/pull/1995) [`b202851`](https://github.com/greydragon888/real-router/commit/b202851411afb5a66af5db36d67086e5d628d195) Thanks [@greydragon888](https://github.com/greydragon888)! - Deciding intrinsics in the shared sources are captured at module load ([#1971](https://github.com/greydragon888/real-router/issues/1971))

  This package bundles `shared/browser-env`, whose reads of
  `Object.keys` / `hasOwn` / `entries` / `values` / `getPrototypeOf` went to the
  live global and can be re-pointed after boot. They are now read once at module
  load, the doctrine `guards.ts` states for core and the sweep in [#1971](https://github.com/greydragon888/real-router/issues/1971) extended
  to the shared half.

  ⚠ **Three of the reads in `shared/browser-env` FAIL OPEN**, which is what makes
  this half sharper than core's. Measured by re-pointing each after boot:

  ```
  Object.getPrototypeOf -> null   a Date instance ACCEPTED into state.params
  Object.values         -> []     a nested function ACCEPTED
  Object.keys           -> []     base:"/a/../b" accepted, the '..' rule bypassed
  ```

  The guard's verdict flipped to _valid_ for input it exists to reject, rather than
  degrading toward refusal.

  ⚠ **What capture does NOT buy**, stated because the doctrine states it: it
  narrows the window from "any time after boot" to "before the module loads". A
  shim evaluated ahead of the module still wins ([#1798](https://github.com/greydragon888/real-router/issues/1798)).
  This is robustness against polyfills, RUM/APM instrumentation, browser extensions
  and test doubles — not a security boundary, since re-pointing `Object.keys`
  already requires script execution.

  No behaviour change in a healthy environment: an intrinsic nobody touched answers
  the same either way.

- Updated dependencies [[`b202851`](https://github.com/greydragon888/real-router/commit/b202851411afb5a66af5db36d67086e5d628d195)]:
  - @real-router/core@0.109.2

## 0.8.30

### Patch Changes

- Updated dependencies [[`1ff2fc2`](https://github.com/greydragon888/real-router/commit/1ff2fc24ec85219c894e3886a85808180211ce49)]:
  - @real-router/core@0.109.0

## 0.8.29

### Patch Changes

- Updated dependencies [[`3369572`](https://github.com/greydragon888/real-router/commit/3369572353709f405f74f4abc0c9663bfbf2f1b7), [`3369572`](https://github.com/greydragon888/real-router/commit/3369572353709f405f74f4abc0c9663bfbf2f1b7), [`3369572`](https://github.com/greydragon888/real-router/commit/3369572353709f405f74f4abc0c9663bfbf2f1b7), [`3369572`](https://github.com/greydragon888/real-router/commit/3369572353709f405f74f4abc0c9663bfbf2f1b7)]:
  - @real-router/core@0.108.0

## 0.8.28

### Patch Changes

- Updated dependencies [[`133eb3c`](https://github.com/greydragon888/real-router/commit/133eb3c39c124754c1a400c908cad5eb91e2df60), [`133eb3c`](https://github.com/greydragon888/real-router/commit/133eb3c39c124754c1a400c908cad5eb91e2df60)]:
  - @real-router/core@0.107.0

## 0.8.27

> ⚠ **Never published** — there is no `0.8.27` on npm and no git tag for it. The release run that allocated this number never reached the registry; the entries below ship in **0.8.28**.

### Patch Changes

- Updated dependencies [[`7136e7f`](https://github.com/greydragon888/real-router/commit/7136e7f999560f8a617a7d6c2d1aa6c49c3f89fc)]:
  - @real-router/core@0.106.0

## 0.8.26

### Patch Changes

- Updated dependencies [[`5e7d2d8`](https://github.com/greydragon888/real-router/commit/5e7d2d8e4f2042af8d51797cac9b230437bae39e)]:
  - @real-router/core@0.105.0

## 0.8.25

### Patch Changes

- Updated dependencies [[`71b13c3`](https://github.com/greydragon888/real-router/commit/71b13c3793eea298fdb0606f0a282c5d7a77b1c4), [`71b13c3`](https://github.com/greydragon888/real-router/commit/71b13c3793eea298fdb0606f0a282c5d7a77b1c4)]:
  - @real-router/core@0.104.0

## 0.8.24

### Patch Changes

- Updated dependencies [[`aa9d6a7`](https://github.com/greydragon888/real-router/commit/aa9d6a75331609d8ff8cabf814af4ff9bd7076d6), [`aa9d6a7`](https://github.com/greydragon888/real-router/commit/aa9d6a75331609d8ff8cabf814af4ff9bd7076d6)]:
  - @real-router/core@0.103.0

## 0.8.23

### Patch Changes

- Updated dependencies [[`b7e3ac6`](https://github.com/greydragon888/real-router/commit/b7e3ac6dd7f7e1717797b70d234d3fe822c64038), [`b7e3ac6`](https://github.com/greydragon888/real-router/commit/b7e3ac6dd7f7e1717797b70d234d3fe822c64038)]:
  - @real-router/core@0.102.0

## 0.8.22

### Patch Changes

- Updated dependencies [[`7f24406`](https://github.com/greydragon888/real-router/commit/7f24406ac163810e616bf6fa0960478af2fea10b)]:
  - @real-router/core@0.101.0

## 0.8.21

### Patch Changes

- [#1936](https://github.com/greydragon888/real-router/pull/1936) [`1459ecb`](https://github.com/greydragon888/real-router/commit/1459ecbca2f3af2c6c6011f31165cbf5aab47033) Thanks [@greydragon888](https://github.com/greydragon888)! - Keep an escaped reserved character intact across a page reload ([#1920](https://github.com/greydragon888/real-router/issues/1920))

  `safelyEncodePath` was `encodeURI(decodeURI(path))`, and those two are not
  inverses over the escapes of reserved characters: `decodeURI` preserves them by
  design, and `encodeURI` then escaped the surviving `%`. The plugin composes it in
  `navigation-browser.ts` on the same reload path as the other two URL plugins, so
  a param carrying `/`, `?`, `#` or `&` came back with its escape doubled.

  The function now escapes what is not escaped yet and leaves alone what already
  is — including an escape whose literal form needs none (`%41` is no longer
  normalised to `A`), since the rule is now about the escape and not about what it
  encodes. Its totality is unchanged: `encodeURI` still throws on a lone surrogate,
  and that is still caught.

- [#1936](https://github.com/greydragon888/real-router/pull/1936) [`1459ecb`](https://github.com/greydragon888/real-router/commit/1459ecbca2f3af2c6c6011f31165cbf5aab47033) Thanks [@greydragon888](https://github.com/greydragon888)! - Read the scheme only where a scheme can be ([#1921](https://github.com/greydragon888/real-router/issues/1921), [#1836](https://github.com/greydragon888/real-router/issues/1836))

  `safeParseUrl` located the scheme with an unanchored `indexOf("://")`, so for a
  relative URL the first `://` was whatever the query or fragment happened to
  carry, and everything before it was discarded — path and entire query alike.

  The plugin reaches it through `matchUrl`, which is typed `(url: string) => State
| undefined` with no absolute-URL precondition, so
  `matchUrl("/login?returnTo=https://app.io/dashboard")` resolved the route from
  the query parameter's path. Its other uses — the Navigation API's
  `event.destination.url` and `entry.url` — are absolute by contract and were
  already correct.

  The scheme is now matched against RFC 3986's shape in first position only.

## 0.8.20

### Patch Changes

- [#1909](https://github.com/greydragon888/real-router/pull/1909) [`44f11bb`](https://github.com/greydragon888/real-router/commit/44f11bb63dfd278b44cf16880a6e11bce721ec34) Thanks [@greydragon888](https://github.com/greydragon888)! - An option key that is not an option is skipped, whatever it is called ([#1838](https://github.com/greydragon888/real-router/issues/1838))

  `validateOptions` (`shared/browser-env/validation.ts`, shared by all three URL
  plugins) asked `key in defaults`, and `defaults` is a plain object literal — so
  the walk reached `Object.prototype` and answered for every one of its own
  members, which were then type-checked against the inherited method it found.

  Measured through the public factory before the fix, all twelve threw:

  ```
  nonsenseKey  accepted (skipped as unknown)   ← the intended behaviour
  toString     THROWS  Invalid type for 'toString': expected function, got string
  __proto__    THROWS  Invalid type for '__proto__': expected object, got string
  ```

  The asymmetry was the defect: a typo'd option was forgiven, and a typo that
  happened to collide with a prototype member was a hard error about a type the
  caller never declared. It is `Object.hasOwn(defaults, key)` now, so an unknown
  key is skipped whatever it is called — while a REAL option with a wrong type
  still throws exactly as before.

  Part of [#1901](https://github.com/greydragon888/real-router/issues/1901).

## 0.8.19

### Patch Changes

- Updated dependencies [[`ee5c63c`](https://github.com/greydragon888/real-router/commit/ee5c63c9901b9c9543af07843871c349567bb855), [`ee5c63c`](https://github.com/greydragon888/real-router/commit/ee5c63c9901b9c9543af07843871c349567bb855), [`ee5c63c`](https://github.com/greydragon888/real-router/commit/ee5c63c9901b9c9543af07843871c349567bb855), [`ee5c63c`](https://github.com/greydragon888/real-router/commit/ee5c63c9901b9c9543af07843871c349567bb855), [`ee5c63c`](https://github.com/greydragon888/real-router/commit/ee5c63c9901b9c9543af07843871c349567bb855)]:
  - @real-router/core@0.100.0

## 0.8.18

### Patch Changes

- Updated dependencies [[`e093c82`](https://github.com/greydragon888/real-router/commit/e093c82931ab92ae0651b482e52d12e797265966)]:
  - @real-router/core@0.99.0

## 0.8.17

### Patch Changes

- Updated dependencies [[`821af3f`](https://github.com/greydragon888/real-router/commit/821af3f2f3f3696fe9612dc75cb38f07bf4018d2), [`821af3f`](https://github.com/greydragon888/real-router/commit/821af3f2f3f3696fe9612dc75cb38f07bf4018d2), [`821af3f`](https://github.com/greydragon888/real-router/commit/821af3f2f3f3696fe9612dc75cb38f07bf4018d2)]:
  - @real-router/core@0.98.0

## 0.8.16

### Patch Changes

- Updated dependencies [[`54ef7cb`](https://github.com/greydragon888/real-router/commit/54ef7cbb3b0455fcdebe3546c4be5ef3104b2759), [`54ef7cb`](https://github.com/greydragon888/real-router/commit/54ef7cbb3b0455fcdebe3546c4be5ef3104b2759)]:
  - @real-router/core@0.97.0

## 0.8.15

### Patch Changes

- Updated dependencies [[`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c)]:
  - @real-router/core@0.96.0

## 0.8.14

### Patch Changes

- Updated dependencies [[`386b30c`](https://github.com/greydragon888/real-router/commit/386b30cb750d66a836ebe6f5a2da58d4217b7b93), [`386b30c`](https://github.com/greydragon888/real-router/commit/386b30cb750d66a836ebe6f5a2da58d4217b7b93), [`386b30c`](https://github.com/greydragon888/real-router/commit/386b30cb750d66a836ebe6f5a2da58d4217b7b93)]:
  - @real-router/core@0.95.0

## 0.8.13

### Patch Changes

- Updated dependencies [[`38d4059`](https://github.com/greydragon888/real-router/commit/38d40595953c5bb09e4158f28ca3e821ed93e3f8)]:
  - @real-router/core@0.94.0

## 0.8.12

### Patch Changes

- Updated dependencies [[`52c8108`](https://github.com/greydragon888/real-router/commit/52c81087cb09adcca8951ca6d06e2aa18336b1c2)]:
  - @real-router/core@0.93.0

## 0.8.11

### Patch Changes

- Updated dependencies [[`11f22b1`](https://github.com/greydragon888/real-router/commit/11f22b1d161b8d3c1bc8a676f0e01cbdeb2febc7)]:
  - @real-router/core@0.92.0

## 0.8.10

### Patch Changes

- Updated dependencies [[`69beff3`](https://github.com/greydragon888/real-router/commit/69beff3f6b2c0f4348a71366be113ea2a05c5936)]:
  - @real-router/core@0.91.0

## 0.8.9

### Patch Changes

- Updated dependencies [[`d41e09f`](https://github.com/greydragon888/real-router/commit/d41e09f7318bec5d1647955c74a254f5e21cff6a), [`d41e09f`](https://github.com/greydragon888/real-router/commit/d41e09f7318bec5d1647955c74a254f5e21cff6a), [`d41e09f`](https://github.com/greydragon888/real-router/commit/d41e09f7318bec5d1647955c74a254f5e21cff6a), [`d41e09f`](https://github.com/greydragon888/real-router/commit/d41e09f7318bec5d1647955c74a254f5e21cff6a)]:
  - @real-router/core@0.90.0

## 0.8.8

### Patch Changes

- [#1718](https://github.com/greydragon888/real-router/pull/1718) [`8979d46`](https://github.com/greydragon888/real-router/commit/8979d46d22fac24c0d8f7fffde5f4dfb37c43f10) Thanks [@greydragon888](https://github.com/greydragon888)! - Read `forceDeactivate` and `base` defaults from the shared `browser-env` object ([#1651](https://github.com/greydragon888/real-router/issues/1651))

  `defaultOptions` now spreads `sharedUrlPluginDefaults` from `shared/browser-env/defaults.ts`, the single value read by `browser-plugin`, `hash-plugin` and `navigation-plugin`. Values are unchanged (`forceDeactivate: false`, `base: ""`) — the point is that "does browser Back honour `canDeactivate`" stops being three independently editable copies, the arrangement whose drift reached users in [#524](https://github.com/greydragon888/real-router/issues/524)/[#1645](https://github.com/greydragon888/real-router/issues/1645).

## 0.8.7

### Patch Changes

- Updated dependencies [[`76a4dfb`](https://github.com/greydragon888/real-router/commit/76a4dfb4337bfc46a24ac0aac45819484d171992)]:
  - @real-router/core@0.89.0

## 0.8.6

### Patch Changes

- Updated dependencies [[`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161)]:
  - @real-router/core@0.88.0

## 0.8.5

### Patch Changes

- Updated dependencies [[`ade54fa`](https://github.com/greydragon888/real-router/commit/ade54fa31b137410ad6d71aa42f3313306b1f084), [`ade54fa`](https://github.com/greydragon888/real-router/commit/ade54fa31b137410ad6d71aa42f3313306b1f084), [`ade54fa`](https://github.com/greydragon888/real-router/commit/ade54fa31b137410ad6d71aa42f3313306b1f084)]:
  - @real-router/core@0.87.0

## 0.8.4

### Patch Changes

- Updated dependencies [[`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a), [`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a), [`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a), [`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a), [`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a)]:
  - @real-router/core@0.86.0

## 0.8.3

### Patch Changes

- Updated dependencies [[`9df8c95`](https://github.com/greydragon888/real-router/commit/9df8c95d243a56c548be367390513400585e2e6b)]:
  - @real-router/core@0.85.0

## 0.8.2

### Patch Changes

- Updated dependencies [[`f8ae8a6`](https://github.com/greydragon888/real-router/commit/f8ae8a6b34e587180dcdcfb0a21c5387309325f5)]:
  - @real-router/core@0.84.0

## 0.8.1

### Patch Changes

- Updated dependencies [[`585f435`](https://github.com/greydragon888/real-router/commit/585f4358d1beec9dccae8688d3878f5d589fad89)]:
  - @real-router/core@0.83.0

## 0.8.0

### Minor Changes

- [#1587](https://github.com/greydragon888/real-router/pull/1587) [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507) Thanks [@greydragon888](https://github.com/greydragon888)! - Adapt `buildUrl` / `replaceHistoryState` + `NavigationHistoryEntry` state to the RFC-4 M2 params/search slot-shift ([#1548](https://github.com/greydragon888/real-router/issues/1548))

  `buildUrl(name, params?, search?, options?)` **and**
  `replaceHistoryState(name, params?, search?, options?)` gain the query channel at
  position 3; the `{ hash }` options object shifts to position 4. The navigate-event
  handler passes the query channel through to `buildUrl`, a caller-supplied `search`
  on `replaceHistoryState` lands in the built state / URL, and the `history.state`
  buffer written into each `NavigationHistoryEntry` now carries the `search` field
  alongside `{ name, params, path }` — so `entry.getState()` reflects the path/query
  split.

  **Breaking (pre-1.0, positional slot-shift):** `buildUrl` / `replaceHistoryState`
  callers passing `{ hash }` at position 3 move it to position 4 (query channel now
  occupies 3). `entry.getState()` consumers gain a `search` field.

### Patch Changes

- [#1587](https://github.com/greydragon888/real-router/pull/1587) [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507) Thanks [@greydragon888](https://github.com/greydragon888)! - Keep the query channel on traverse and on guard-rejection recovery ([#1586](https://github.com/greydragon888/real-router/issues/1586))

  Two call sites written before the RFC-4 M2 channel split ([#1548](https://github.com/greydragon888/real-router/issues/1548)) rebuilt a
  navigation from a state's `name` + `params` alone, silently dropping its query:

  - `traverseToLast(name)` committed `navigate(matchedState.name, matchedState.params)`.
    The browser still traversed to the entry's full URL, so pressing Back onto a
    page whose URL had `?tab=a` landed on the page without it — address bar and
    router describing different pages, and a second Back/Forward round trip
    disagreeing with what was displayed. This is the output half of the journey
    [#449](https://github.com/greydragon888/real-router/issues/449) fixed on the input side: `matchedState.search` has been populated since
    that fix, and this call threw it away one line later.
  - `syncUrlToRouterState` (the `CANNOT_DEACTIVATE` / crash-recovery path) rebuilt
    the URL with `undefined` in the query slot and wrote a buffered entry state
    without `search`. A guard that blocked a back-navigation away from
    `?tab=a&sort=z` left the user on the bare path while `state.path` still held
    the query, and made recovery the one writer producing a narrower history entry
    than every other.

- [#1587](https://github.com/greydragon888/real-router/pull/1587) [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507) Thanks [@greydragon888](https://github.com/greydragon888)! - Migrate `replaceHistoryState` internals off the removed `PluginApi.buildState` ([#1548](https://github.com/greydragon888/real-router/issues/1548))

  Internal refactor in the shared `browser-env` plugin-utils: `createReplaceHistoryState` now resolves the target route via `buildNavigationState`. Observable behavior is unchanged — same existence check (throws for an unknown route), same forwardTo resolution, and the caller's `search` remains the only query source for the `history.state` record.

- [#1587](https://github.com/greydragon888/real-router/pull/1587) [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507) Thanks [@greydragon888](https://github.com/greydragon888)! - Keep a forwarding route's query defaults in the `replaceHistoryState` record ([#1574](https://github.com/greydragon888/real-router/issues/1574))

  `createReplaceHistoryState` (shared `browser-env`) built the `history.state`
  record from the caller's raw `search` while taking `name`/`params` from the
  resolved state. That asymmetry dropped every query value the caller did not
  spell out — above all the query half of a `forwardTo` chain's own
  `defaultParams`, which exists only after resolution.

  Measured on `archive → posts` with `archive.defaultParams = {id, tab}` and
  `posts = "/posts/:id?tab"`: the record read `{params: {id: "7"}, search: {},
path: "/posts/7"}` while the address bar carried the query. The path half of the
  same `defaultParams` bag survived, the query half did not — and a Back that
  restored that record committed the page without its query.

  Both channels now come from the one resolution: the caller's `search` is passed
  INTO `buildNavigationState` (the third slot added in [#1571](https://github.com/greydragon888/real-router/issues/1571)) and the record is
  rebuilt from `state.search`. An explicit caller value still beats the hop
  default it collides with — `separateChannels` spreads the caller's bag last —
  so this only adds back what was silently lost.

  Passing `search` in also means the `forwardState` seam finally sees the query
  channel, so a `search-schema` or `persistent-params` interceptor registered on
  it observes what the caller actually sent instead of `undefined`.

  The URL half is untouched: it still comes from the plugin's `buildUrl`, and its
  own divergence for a forwarding route (`buildPath` prints the SOURCE path) is a
  separate, tracked `buildPath` defect.

- [#1587](https://github.com/greydragon888/real-router/pull/1587) [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507) Thanks [@greydragon888](https://github.com/greydragon888)! - Build `replaceHistoryState`'s URL from the resolved state, and drop the redundant rebuild ([#1585](https://github.com/greydragon888/real-router/issues/1585))

  The record written to history has come from `buildNavigationState` since [#1574](https://github.com/greydragon888/real-router/issues/1574),
  so it carries the resolved channels — `forwardTo` applied, plus whatever a
  `forwardState` interceptor (`persistent-params`, `search-schema`) injected into
  the query. The URL written beside it was still built from the caller's raw
  arguments, which reach the public `buildPath` — and that neither resolves
  `forwardTo` nor runs the seam. The two therefore disagreed on exactly the keys
  the seam contributes:

  ```
  record  /posts/9?tab=new&sort=date&lang=de
  URL     /posts/9?tab=new&sort=date            <- injected key missing
  ```

  and, for a forwarding route, the record said `posts` while the address bar said
  `/old`. `navigate` has always kept the pair equal; `replaceHistoryState` was the
  only history writer of the five reading the caller's bag instead of a resolved
  state.

  The same change retires the `makeState` rebuild that followed
  `buildNavigationState`. It produced a byte-identical state — a leftover from
  `buildState`, which built no path of its own — and cost a third trip through the
  `buildPath` interceptor chain per history record. Two remain by construction.

- Updated dependencies [[`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507)]:
  - @real-router/core@0.82.0

## 0.7.34

### Patch Changes

- Updated dependencies [[`4ded052`](https://github.com/greydragon888/real-router/commit/4ded052cea81388ea1085653a26631a83da119ca)]:
  - @real-router/core@0.81.0

## 0.7.33

### Patch Changes

- Updated dependencies [[`22e7d44`](https://github.com/greydragon888/real-router/commit/22e7d4441fbf5f70c55f50a8ab08615991a4d427)]:
  - @real-router/core@0.80.0

## 0.7.32

### Patch Changes

- Updated dependencies [[`9b7e541`](https://github.com/greydragon888/real-router/commit/9b7e541f12a2a65148a777eb57ed0212821ab1e0)]:
  - @real-router/core@0.79.0

## 0.7.31

### Patch Changes

- [#1521](https://github.com/greydragon888/real-router/pull/1521) [`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122) Thanks [@greydragon888](https://github.com/greydragon888)! - Bundle the browser-env state guard directly (dissolved `type-guards`) ([#1520](https://github.com/greydragon888/real-router/issues/1520))

  The symlinked `shared/browser-env` now carries `isStateStrict` as a local `state-guard.ts` twin, so navigation-plugin no longer force-bundles the dissolved `type-guards` package. Internal refactor — no public API or runtime-behaviour change.

- [#1521](https://github.com/greydragon888/real-router/pull/1521) [`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122) Thanks [@greydragon888](https://github.com/greydragon888)! - Source types from `@real-router/core` (was the now-folded `@real-router/types`) ([#1520](https://github.com/greydragon888/real-router/issues/1520))

  Type imports move `@real-router/types` → `@real-router/core`, and the `StateContext`
  module augmentation retargets `declare module "@real-router/types"` → `"@real-router/core/types"`
  (wave-2 fold). Internal repackaging — no public API or runtime-behaviour change.

- Updated dependencies [[`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122), [`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122), [`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122), [`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122)]:
  - @real-router/core@0.78.0

## 0.7.30

### Patch Changes

- Updated dependencies [[`9d1b1b7`](https://github.com/greydragon888/real-router/commit/9d1b1b77a85442cdb46a5ec9dea798a09f6c8243)]:
  - @real-router/core@0.77.0

## 0.7.29

### Patch Changes

- Updated dependencies [[`943fa4e`](https://github.com/greydragon888/real-router/commit/943fa4efc26a68ad7b5d75d6a4a91ac485cdd10d)]:
  - @real-router/core@0.76.0

## 0.7.28

### Patch Changes

- Updated dependencies [[`baf1769`](https://github.com/greydragon888/real-router/commit/baf17694d75a1d23d2cf0a23ad3bfbc0bcc5d4bc), [`baf1769`](https://github.com/greydragon888/real-router/commit/baf17694d75a1d23d2cf0a23ad3bfbc0bcc5d4bc)]:
  - @real-router/core@0.75.0

## 0.7.27

### Patch Changes

- [#1393](https://github.com/greydragon888/real-router/pull/1393) [`ea2d08a`](https://github.com/greydragon888/real-router/commit/ea2d08ae04f527d2e544a09e599aa65d7221b835) Thanks [@greydragon888](https://github.com/greydragon888)! - Strictly-decoded `hash` contract ([#1211](https://github.com/greydragon888/real-router/issues/1211)) — `normalizeHashInput` no longer decodes

  The `hash` option (`navigate({ hash })`, `buildUrl({ hash })`, `replaceHistoryState({ hash })`) is a DECODED fragment and is now encoded verbatim. `normalizeHashInput` previously stripped the leading `#` **and decoded** — a second decode that corrupted literal-percent fragments (`"a%20b"` → `"a b"`, redirect URLs / serialized tokens broken) and split the plugin↔adapter policy. It now strips `#` only. `{ hash: "a%20b" }` is the literal fragment `a%20b` → `#a%2520b` (was `#a%20b`). **Breaking** for callers who passed raw, percent-encoded `location.hash` — pass a decoded fragment. Part of the wave-2 hash cluster FORM axis; the framework adapters' `<Link>` encoder is aligned in their patch.

## 0.7.26

### Patch Changes

- [#1382](https://github.com/greydragon888/real-router/pull/1382) [`3cfa3e8`](https://github.com/greydragon888/real-router/commit/3cfa3e8514799f4f70c6323d7a4d5157baf0ed22) Thanks [@greydragon888](https://github.com/greydragon888)! - Fix: factory-pool `stop()`/`dispose()` of an earlier router no longer disconnects the live router's navigate listener ([#1213](https://github.com/greydragon888/real-router/issues/1213))

  When one plugin factory is shared across multiple routers (a pool), the last router to `start()` owns the shared navigate-event listener slot (last-wins, [#758](https://github.com/greydragon888/real-router/issues/758)). But `createNavigateLifecycle`'s `onStop`/`teardown` cleared that slot **unconditionally**, so stopping or disposing an _earlier_ router removed the _active_ router's listener — the live router went deaf to browser navigate events. The lifecycle now captures its own remover at `onStart` and clears the shared slot only while it still owns it. (Confirmed as the third env-plugin instance of the same shared-slot ownership pattern, alongside browser-plugin and hash-plugin.)

## 0.7.25

### Patch Changes

- Updated dependencies [[`2e5bb3d`](https://github.com/greydragon888/real-router/commit/2e5bb3d6e26524745fd1539b56b64ed708a23910)]:
  - @real-router/core@0.74.0

## 0.7.24

### Patch Changes

- Updated dependencies [[`67ac26a`](https://github.com/greydragon888/real-router/commit/67ac26a943389fa85c888e21699c164aaa43a7ab), [`67ac26a`](https://github.com/greydragon888/real-router/commit/67ac26a943389fa85c888e21699c164aaa43a7ab)]:
  - @real-router/core@0.73.0

## 0.7.23

### Patch Changes

- Updated dependencies [[`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33), [`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33), [`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33), [`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33), [`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33), [`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33)]:
  - @real-router/core@0.72.0

## 0.7.22

### Patch Changes

- Updated dependencies [[`4416900`](https://github.com/greydragon888/real-router/commit/4416900d1dde1d6e7948a1ea3b3fdede8db256d2), [`4416900`](https://github.com/greydragon888/real-router/commit/4416900d1dde1d6e7948a1ea3b3fdede8db256d2)]:
  - @real-router/core@0.71.0

## 0.7.21

### Patch Changes

- Updated dependencies [[`13504a6`](https://github.com/greydragon888/real-router/commit/13504a638f614c5b24b73a68dc367ecb48dee7da), [`13504a6`](https://github.com/greydragon888/real-router/commit/13504a638f614c5b24b73a68dc367ecb48dee7da)]:
  - @real-router/core@0.70.0

## 0.7.20

### Patch Changes

- Updated dependencies [[`381c597`](https://github.com/greydragon888/real-router/commit/381c5974fd0899390f37bc0b793f2c728f494fa3), [`381c597`](https://github.com/greydragon888/real-router/commit/381c5974fd0899390f37bc0b793f2c728f494fa3)]:
  - @real-router/core@0.69.0
  - @real-router/types@0.39.0

## 0.7.19

### Patch Changes

- Updated dependencies [[`0b229e8`](https://github.com/greydragon888/real-router/commit/0b229e88bd57029dab2a7df32189fb52f247f730), [`0b229e8`](https://github.com/greydragon888/real-router/commit/0b229e88bd57029dab2a7df32189fb52f247f730), [`0b229e8`](https://github.com/greydragon888/real-router/commit/0b229e88bd57029dab2a7df32189fb52f247f730)]:
  - @real-router/core@0.68.0

## 0.7.18

### Patch Changes

- Updated dependencies [[`3561406`](https://github.com/greydragon888/real-router/commit/3561406478cc5d00a012eebeca656e1b3b3d61d3), [`3561406`](https://github.com/greydragon888/real-router/commit/3561406478cc5d00a012eebeca656e1b3b3d61d3), [`3561406`](https://github.com/greydragon888/real-router/commit/3561406478cc5d00a012eebeca656e1b3b3d61d3), [`3561406`](https://github.com/greydragon888/real-router/commit/3561406478cc5d00a012eebeca656e1b3b3d61d3)]:
  - @real-router/core@0.67.0

## 0.7.17

### Patch Changes

- Updated dependencies [[`e07838f`](https://github.com/greydragon888/real-router/commit/e07838f7ad20e5bb3352735bb11f260f686d7c22)]:
  - @real-router/core@0.66.0

## 0.7.16

### Patch Changes

- Updated dependencies [[`fb99baf`](https://github.com/greydragon888/real-router/commit/fb99bafcfec02d876d3107c620d62b23e192be47), [`fb99baf`](https://github.com/greydragon888/real-router/commit/fb99bafcfec02d876d3107c620d62b23e192be47), [`fb99baf`](https://github.com/greydragon888/real-router/commit/fb99bafcfec02d876d3107c620d62b23e192be47), [`fb99baf`](https://github.com/greydragon888/real-router/commit/fb99bafcfec02d876d3107c620d62b23e192be47)]:
  - @real-router/core@0.65.0

## 0.7.15

### Patch Changes

- Updated dependencies [[`f80df75`](https://github.com/greydragon888/real-router/commit/f80df75ae7d3b007f3606f0b9446a01e79ab87b8), [`f80df75`](https://github.com/greydragon888/real-router/commit/f80df75ae7d3b007f3606f0b9446a01e79ab87b8)]:
  - @real-router/core@0.64.0

## 0.7.14

### Patch Changes

- Updated dependencies [[`25d6fd8`](https://github.com/greydragon888/real-router/commit/25d6fd856c68d8d75cecd14815972415480a7677)]:
  - @real-router/core@0.63.0

## 0.7.13

### Patch Changes

- Updated dependencies [[`7971e79`](https://github.com/greydragon888/real-router/commit/7971e7962652c924744a01350ea345b1bc6f6db5), [`7971e79`](https://github.com/greydragon888/real-router/commit/7971e7962652c924744a01350ea345b1bc6f6db5), [`7971e79`](https://github.com/greydragon888/real-router/commit/7971e7962652c924744a01350ea345b1bc6f6db5), [`7971e79`](https://github.com/greydragon888/real-router/commit/7971e7962652c924744a01350ea345b1bc6f6db5), [`7971e79`](https://github.com/greydragon888/real-router/commit/7971e7962652c924744a01350ea345b1bc6f6db5), [`7971e79`](https://github.com/greydragon888/real-router/commit/7971e7962652c924744a01350ea345b1bc6f6db5)]:
  - @real-router/core@0.62.0
  - @real-router/types@0.38.0

## 0.7.12

### Patch Changes

- Updated dependencies [[`70eae16`](https://github.com/greydragon888/real-router/commit/70eae16d05ccfd0195e50483ddcf52246801c6d4), [`70eae16`](https://github.com/greydragon888/real-router/commit/70eae16d05ccfd0195e50483ddcf52246801c6d4), [`70eae16`](https://github.com/greydragon888/real-router/commit/70eae16d05ccfd0195e50483ddcf52246801c6d4)]:
  - @real-router/core@0.61.0
  - @real-router/types@0.37.0

## 0.7.11

### Patch Changes

- Updated dependencies [[`f87881d`](https://github.com/greydragon888/real-router/commit/f87881d1a9125c55a0a9ff9354f309d87e16e2a6), [`f87881d`](https://github.com/greydragon888/real-router/commit/f87881d1a9125c55a0a9ff9354f309d87e16e2a6), [`f87881d`](https://github.com/greydragon888/real-router/commit/f87881d1a9125c55a0a9ff9354f309d87e16e2a6), [`f87881d`](https://github.com/greydragon888/real-router/commit/f87881d1a9125c55a0a9ff9354f309d87e16e2a6)]:
  - @real-router/core@0.60.0

## 0.7.10

### Patch Changes

- Updated dependencies [[`e3caf73`](https://github.com/greydragon888/real-router/commit/e3caf7398daf17a85fc652fd4209aa6c5acd6cc1)]:
  - @real-router/core@0.59.0

## 0.7.9

### Patch Changes

- Updated dependencies [[`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b)]:
  - @real-router/core@0.58.0

## 0.7.8

### Patch Changes

- Updated dependencies [[`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16)]:
  - @real-router/core@0.57.0

## 0.7.7

### Patch Changes

- Updated dependencies [[`2cf5293`](https://github.com/greydragon888/real-router/commit/2cf529322894f48f96152e767bf303806397cfae), [`2cf5293`](https://github.com/greydragon888/real-router/commit/2cf529322894f48f96152e767bf303806397cfae), [`2cf5293`](https://github.com/greydragon888/real-router/commit/2cf529322894f48f96152e767bf303806397cfae), [`2cf5293`](https://github.com/greydragon888/real-router/commit/2cf529322894f48f96152e767bf303806397cfae)]:
  - @real-router/core@0.56.0
  - @real-router/types@0.36.0

## 0.7.6

### Patch Changes

- Updated dependencies [[`268dc3e`](https://github.com/greydragon888/real-router/commit/268dc3e7cb29e41f5f524f5644ad64be23eadde4)]:
  - @real-router/core@0.55.0

## 0.7.5

### Patch Changes

- [#695](https://github.com/greydragon888/real-router/pull/695) [`51b993e`](https://github.com/greydragon888/real-router/commit/51b993e7877e2b12f4e6ca0b8078f7ab4629501f) Thanks [@greydragon888](https://github.com/greydragon888)! - Suppress `scroll: "after-transition"` in `event.intercept()` to avoid fighting user scroll on plugin-originated re-emits ([#575](https://github.com/greydragon888/real-router/issues/575))

  `NOOP_INTERCEPT` now passes `scroll: "manual"` alongside the no-op handler. The Navigation API spec defaults `event.intercept({ handler })` to `scroll: "after-transition"`, which auto-scrolls the new URL fragment into view after every navigation. For router-driven re-emits (scroll-spy hash-only nav, scroll-restoration URL sync) the router has already committed the transition and the app owns scroll position — auto-scroll fights against the user's own scroll motion.

  Concrete bug closed: scroll-spy emit during a slow user scroll → viewport jump on every emit. Aligns with `browser-plugin` (History API has no auto-scroll on programmatic URL changes). Apps that want hash-anchor auto-scroll opt in via `createScrollRestoration({ anchorScrolling: true })` — the only `scroll` option of `event.intercept()` is `"manual"` vs `"after-transition"`; richer behaviour belongs in the scroll-restoration utility, not the navigate handler.

  No public API change. Both router-driven and user-driven navigations under `navigation-plugin` now skip the Navigation API's built-in scroll-to-fragment.

## 0.7.4

### Patch Changes

- Updated dependencies [[`5313156`](https://github.com/greydragon888/real-router/commit/531315635e0635f1fe98975e74d3bb0d1e14421f)]:
  - @real-router/core@0.54.0

## 0.7.3

### Patch Changes

- [#646](https://github.com/greydragon888/real-router/pull/646) [`4d5ef9a`](https://github.com/greydragon888/real-router/commit/4d5ef9a6deaba291a0e791cd0dc2fcca047961dd) Thanks [@greydragon888](https://github.com/greydragon888)! - Fix render-loop in Tauri release build on macOS 26.2 (Safari 26.2 WKWebView) ([#580](https://github.com/greydragon888/real-router/issues/580))

  Root cause was a Safari WKWebView quirk under custom protocols (`tauri://`, `app://`): `navigation.navigate(url, { history: "replace" })` against an effectively-same URL is treated as a **cross-document navigation** that discards the JS context. The plugin's `onTransitionSuccess` issues exactly this call on the initial transition to mark the current history entry with router state — the bootstrap script then re-runs, the plugin re-issues the same call, and the cycle becomes a render-loop the user perceives as flicker (the JS context is born and dies every ~50ms).

  Captured trace from a Tauri release run on macOS 26.2:

  ```
  13ms [#1](https://github.com/greydragon888/real-router/issues/1) init {reinitCount:1, href:"tauri://localhost",  activationType:"push"}
  16ms [#2](https://github.com/greydragon888/real-router/issues/2) router:transitionStart  {to:"/"}
  16ms [#3](https://github.com/greydragon888/real-router/issues/3) router:transitionSuccess {to:"/"}
  16ms [#4](https://github.com/greydragon888/real-router/issues/4) call:nav.navigate {url:"/", history:"replace", info:"…:syncing"}
  70ms [#5](https://github.com/greydragon888/real-router/issues/5) init {reinitCount:2, href:"tauri://localhost/", activationType:"replace"}
  …  // same pattern repeats
  ```

  Between `[#4](https://github.com/greydragon888/real-router/issues/4)` and `[#5](https://github.com/greydragon888/real-router/issues/5)` there is no `event:navigate` — WKWebView did a cross-document reload directly instead of dispatching the event same-document. The previous `SyncingFlag` mechanism (and the `event.info === PLUGIN_SYNC_INFO` short-circuit added in the same PR) cannot help because the handler never runs — the JS context is gone.

  **Fix**: detect "same-URL transition" in `onTransitionSuccess` and write router state via `navigation.updateCurrentEntry({state})` instead of `navigation.navigate(url, {history:"replace"})`. Both leave a single history entry carrying the new state, but `updateCurrentEntry` does not fire a navigate event and (critically for [#580](https://github.com/greydragon888/real-router/issues/580)) does not trigger WKWebView's cross-document fallback.

  The comparison (`isSameHref` in `src/href-utils.ts`) is component-wise — protocol, host, pathname (with empty pathname normalised to `"/"`), search, hash — rather than raw `.href` string equality. This matters for non-special schemes (`tauri://`, `app://`) where the URL parser preserves `pathname === ""` for authority-only URLs: `new URL("tauri://localhost").href === "tauri://localhost"` while `new URL("/", "tauri://localhost").href === "tauri://localhost/"`. A raw `.href` check would have called `nav.navigate` on the first iteration after a cold start, surviving exactly one cross-document reload before the URL stabilised in the trailing-slash form. Component-wise comparison closes that first-iteration hole.

  **Companion change**: replaced the synchronous `SyncingFlag` mechanism (timing-dependent) with an identity-based `event.info === PLUGIN_SYNC_INFO` sentinel. This was the originally hypothesised fix; in practice WKWebView never delivered the event to the handler (cross-document reload, see above), but the sentinel approach is still strictly better than the flag for any future async-delivery edge case on Chromium and removes the implicit dependency on synchronous event dispatch.

  **Internal API removed** (never exported from the package barrel):
  - `SyncingFlag` interface
  - `wrapNavigationBrowserWithSyncing` helper
  - `isSyncingFromRouter` field on `createNavigateHandler` deps

  **Newly exported**: `PLUGIN_SYNC_INFO` constant. Consumers supplying a custom `NavigationBrowser` should pass this value as `info` in their `nav.navigate` / `nav.traverseTo` calls so the handler can recognise plugin-originated events. The built-in factory path does this automatically. See `packages/navigation-plugin/CLAUDE.md` for the full rationale.

  **Behaviour change to be aware of**: a transition that resolves to the same URL (initial transition into a same-path route, `router.navigate(name, params, {reload: true})` to current state, redirects via `forwardTo` that don't change the path) no longer fires a navigate event — the plugin updates state in-place. Consumers branching on navigate events for state-only changes should subscribe to `router.subscribe` instead; `state.context.navigation.navigationType` still reflects the logical type (`reload` / `replace` / etc.).

- [#646](https://github.com/greydragon888/real-router/pull/646) [`4d5ef9a`](https://github.com/greydragon888/real-router/commit/4d5ef9a6deaba291a0e791cd0dc2fcca047961dd) Thanks [@greydragon888](https://github.com/greydragon888)! - Fix `normalizeHashInput` non-idempotence on multi-`#` input ([#647](https://github.com/greydragon888/real-router/issues/647))

  `normalizeHashInput` in `shared/browser-env/url-context.ts` previously stripped only the FIRST leading `#`, so `normalize("##") === "#"` while `normalize("#") === ""` — calling it twice on `"##"` produced a different result. Property test G9 (`normalize(normalize(x)) === normalize(x)`) caught this under fast-check seed `-746842783` with counterexample `"##"`. Pre-existing since [#532](https://github.com/greydragon888/real-router/issues/532)/[#567](https://github.com/greydragon888/real-router/issues/567); only surfaced now because the seed had not generated the corner case before.

  `normalizeHashInput` now strips ALL leading `#` characters in a loop. Idempotence holds for every input.

  **Behavioural change for navigation-plugin consumers**:
  - `router.navigate(name, params, { hash: "##foo" })` previously produced fragment `"#foo"`; now produces `"foo"`.
  - `router.buildUrl(name, params, { hash: "##foo" })` and `router.replaceHistoryState(name, params, { hash: "##foo" })` follow the same change.
  - `<Link hash="##foo">` (via React/Preact/Vue/Solid/Svelte/Angular adapters) now resolves to fragment `"foo"`.

  A monorepo grep confirmed zero production or example call sites pass `"##..."` as a hash value, so the behavioural change is empirically inert.

  Updated G10 property test in `tests/property/hash-encoding.properties.ts` — previously documented the old single-strip behaviour, now asserts the new invariant ("ALL leading '#' chars are stripped — the result never starts with '#'"). G9 idempotence passes for all inputs.

## 0.7.2

### Patch Changes

- [#643](https://github.com/greydragon888/real-router/pull/643) [`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c) Thanks [@greydragon888](https://github.com/greydragon888)! - Fix duplicate history entry on initial transition ([#642](https://github.com/greydragon888/real-router/issues/642))

  After `router.start()` resolved a cross-document load (URL bar entry, page reload, Playwright `goto`), the plugin pushed a second `navigation.entries()` row for the URL the browser had **already** committed. Result: stack length 2 for a perceived-fresh tab, `canGoBack()` returned `true`, and `peekBack()` resolved to the current route — violating the documented `canGoBack()` contract and breaking smart back-button UIs (`examples/web/react/navigation-api` Scenario 1; `examples/desktop/tauri/react-navigation` canGoBack/canGoForward toggle).

  **Root cause**: the constructor's "Cross-document Activation Priming" ([#531](https://github.com/greydragon888/real-router/issues/531)) sets `#capturedMeta.navigationType` from `navigation.activation.navigationType` — typically `"push"`. In `onTransitionSuccess` the `navigationType !== "push"` check then evaluated to `false`, so the plugin physically pushed instead of replacing.

  **Fix**: when `fromState === undefined` (first transition after start), the plugin now physically `replace`s the entry — the browser's own entry stays as the single stack row. `state.context.navigation.navigationType` metadata is **unchanged** (`"push"` / `"reload"` / `"replace"` continue to flow to consumers) — scroll restoration ([#497](https://github.com/greydragon888/real-router/issues/497)) and direction tracker logic are not affected.

  **Verified**: 236 unit tests + 37/37 react-navigation-api e2e + 8/8 tauri-react-navigation e2e pass.

- Updated dependencies [[`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c), [`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c), [`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c)]:
  - @real-router/core@0.53.0

## 0.7.1

### Patch Changes

- Updated dependencies [[`99a8c3f`](https://github.com/greydragon888/real-router/commit/99a8c3f4722c16d78d322eccb775fb29cc0fd783)]:
  - @real-router/core@0.52.0

## 0.7.0

### Minor Changes

- [#567](https://github.com/greydragon888/real-router/pull/567) [`e8f4a5c`](https://github.com/greydragon888/real-router/commit/e8f4a5c578f1094059d500b0f44ddd7ce788c534) Thanks [@greydragon888](https://github.com/greydragon888)! - Add URL fragment ("hash") support via `state.context.url` ([#532](https://github.com/greydragon888/real-router/issues/532))

  The plugin now publishes a shared `url` namespace under `state.context` containing
  the decoded fragment and a `hashChanged` signal. Subscribers can branch on
  `state.context.url.hashChanged` instead of disambiguating via the overloaded
  `force` flag.
  - `router.buildUrl(name, params, { hash })` accepts an options object with the
    decoded fragment (no leading `#`).
  - `router.replaceHistoryState(name, params, { hash })` mirrors the same widening.
  - `router.navigate(name, params, { hash })` exposes a tri-state `hash` option:
    `undefined` preserves the current fragment, `""` clears it, a non-empty value
    sets it.
  - The `navigate` event handler detects `event.hashChange` and forwards
    `force: true, hashChange: true` so same-path hash-only clicks are not swallowed
    by the SAME_STATES short-circuit.
  - Cross-path navigation now preserves the current fragment by default, fixing
    the previous `shouldPreserveHash` workaround which dropped the hash on every
    path change.
  - Recovery (`syncUrlToRouterState`) reads the fragment from
    `state.context.url.hash` so guard rejection or unmatched URLs do not strip the
    fragment from the visible URL.

## 0.6.3

### Patch Changes

- [#564](https://github.com/greydragon888/real-router/pull/564) [`a90f9cf`](https://github.com/greydragon888/real-router/commit/a90f9cfb88ac155478fd9a2f628cb4f68258c70a) Thanks [@greydragon888](https://github.com/greydragon888)! - Use `api.navigateToState` in the navigate-event handler ([#525](https://github.com/greydragon888/real-router/issues/525))

  `navigate-handler.ts` now hands the `State` produced by `api.matchPath(url)`
  directly to `api.navigateToState(state, opts)` inside `event.intercept(...)`,
  instead of re-deconstructing it as
  `router.navigate(state.name, state.params, opts)`. This avoids running
  `forwardState` and `buildPath` a second time on the navigate-event hot
  path, and (most importantly) preserves the trailing slash from the source
  URL through to `state.path` in `trailingSlash:"preserve"` mode.

  Affected file: `packages/navigation-plugin/src/navigate-handler.ts` —
  `event.intercept(...)` body now calls `api.navigateToState(matched, …)`.

  No public API change for plugin consumers. Inherits the 5–20% reduction
  per navigate event ([#525](https://github.com/greydragon888/real-router/issues/525)).

- Updated dependencies [[`a90f9cf`](https://github.com/greydragon888/real-router/commit/a90f9cfb88ac155478fd9a2f628cb4f68258c70a), [`a90f9cf`](https://github.com/greydragon888/real-router/commit/a90f9cfb88ac155478fd9a2f628cb4f68258c70a), [`a90f9cf`](https://github.com/greydragon888/real-router/commit/a90f9cfb88ac155478fd9a2f628cb4f68258c70a)]:
  - @real-router/core@0.51.0
  - @real-router/types@0.35.0

## 0.6.2

### Patch Changes

- [#559](https://github.com/greydragon888/real-router/pull/559) [`3dc46c2`](https://github.com/greydragon888/real-router/commit/3dc46c201189ce6d9b916dda2dbed4fdd5326adc) Thanks [@greydragon888](https://github.com/greydragon888)! - Flatten plugin-utils into shared/browser-env ([#527](https://github.com/greydragon888/real-router/issues/527))

  Removed `packages/navigation-plugin/src/plugin-utils.ts` — its `createStartInterceptor` and `createReplaceHistoryState` duplicates now resolve through `shared/browser-env` via the structural `LocationSource` and `ReplaceStateBrowser` types.

  The "syncing" invariant — `navigation.navigate({history:"replace"})` and `navigation.navigate(...)` fire navigate events synchronously, and the plugin's own writes must short-circuit the handler — moved from manual `try/finally` blocks in `plugin.ts` and `navigate-handler.ts` to a `wrapNavigationBrowserWithSyncing` helper applied uniformly in `factory.ts` to any `NavigationBrowser` (built-in or user-supplied). No user-visible behavior change.

## 0.6.1

### Patch Changes

- [#557](https://github.com/greydragon888/real-router/pull/557) [`b85dbb3`](https://github.com/greydragon888/real-router/commit/b85dbb3e4b066674d1726e4447de2e040dcdd81d) Thanks [@greydragon888](https://github.com/greydragon888)! - Report `navigationType` correctly after cross-document load ([#531](https://github.com/greydragon888/real-router/issues/531))

  After F5 (`location.reload()`), browser back/forward across the JS context boundary, or a fresh URL bar entry, the plugin used to emit the initial transition with `state.context.navigation.navigationType === "replace"` regardless of how the document was actually loaded. The fallback in `onTransitionSuccess` derived the type only from `navOptions`, which always resolves to `"replace"` on the very first transition.

  The plugin now reads `navigation.activation.navigationType` ([Baseline 2026](https://html.spec.whatwg.org/multipage/nav-history-apis.html#dom-navigationactivation-navigationtype): Chrome 123+, Edge 123+, Firefox 147+, Safari 26.2+) in its constructor and primes `state.context.navigation` for the first transition. Affected types correctly reported now: `"reload"`, `"traverse"` (cross-document back/forward), `"push"` (typed URL / external link), `"replace"`. On browsers without `navigation.activation` the plugin falls back to the existing derivation.

  Fixes scroll position restoration after F5 in `createScrollRestoration` (`shared/dom-utils/scroll-restore.ts`) — the `"reload"` branch is now reachable end-to-end, not just under synthetic fake-router tests.

  The new `NavigationBrowser.getActivationType()` method has a no-op SSR fallback returning `undefined`.

## 0.6.0

### Minor Changes

- [#526](https://github.com/greydragon888/real-router/pull/526) [`076203e`](https://github.com/greydragon888/real-router/commit/076203ed1b4b61596c7689fe054bc29960000124) Thanks [@greydragon888](https://github.com/greydragon888)! - Fix canDeactivate guard contract on browser back/forward ([#524](https://github.com/greydragon888/real-router/issues/524))

  Two related defects made `canDeactivate` guards effectively unusable under `@real-router/navigation-plugin` for the documented "confirm-on-back" dirty-form pattern:

  **A. `forceDeactivate` default flipped from `true` → `false`.**
  Previously every browser back/forward silently bypassed `canDeactivate` guards. The same user code that works under `@real-router/browser-plugin` stopped working under `navigation-plugin` with no visible signal. New default respects guards; apps that need the old bypass behaviour opt in explicitly via `navigationPluginFactory({ forceDeactivate: true })`. Pre-1.0, so this ships as a minor bump; migration is a one-line opt-in.

  **B. `withRecovery` now explicitly syncs URL back on `RouterError`.**
  `navigate-handler.ts` used to silently swallow `RouterError` thrown from `router.navigate()` (`CANNOT_DEACTIVATE`, `CANNOT_ACTIVATE`, `SAME_STATES`, etc.). The intercept handler then returned a resolved promise, and the Navigation API committed the URL change even though the router had rejected the transition — leaving URL and router state desynchronized.

  Now, when `router.navigate()` rejects with `RouterError`, the plugin calls `syncUrlToRouterState` — `browser.navigate({ history: "replace" })` to the current router state — so URL and state stay consistent. `finished` resolves (URL is valid, just back at the previous state); observers that need the rejection get it through the router's existing `TRANSITION_ERROR` / `TRANSITION_CANCEL` events. Manual sync is used instead of relying on Navigation API's built-in rollback on intercept rejection, which leaves a visible "committed-then-reverted" URL window in Chromium headless and some cross-origin setups.

  Non-`RouterError` exceptions still go through the pre-existing `recoverFromNavigateError` path (now refactored to call the same `syncUrlToRouterState` helper + log a critical-error line).

  Four new regression tests under "canDeactivate guard contract — [#524](https://github.com/greydragon888/real-router/issues/524)" in `tests/functional/navigate.test.ts` pin the combined contract:
  - `forceDeactivate default is false (respect guards)`
  - `browser-initiated navigate triggers canDeactivate guard by default`
  - `guard rejection syncs URL back and leaves router state unchanged`
  - `explicit forceDeactivate: true still bypasses guards (opt-in escape hatch)`

  Two existing tests that assumed the old behaviour are updated:
  - `does NOT recover on RouterError (expected behavior)` — clarifies that the crash-recovery logging path stays quiet for `RouterError`; `finished` resolves normally after manual sync.
  - `direction is "unknown" when traversing to the current entry (equal indices)` — asserts the captured meta persists across the `SAME_STATES` rejection path.
  - `recovery itself fails gracefully (double error)` — updated log-message assertion to the new `Failed to sync URL to router state` marker (the helper was renamed during refactor to decouple logging from URL-sync semantics).

  ### Migration

  If your app relied on browser back/forward skipping `canDeactivate` guards, pass `forceDeactivate: true` explicitly:

  ```ts
  router.usePlugin(navigationPluginFactory({ forceDeactivate: true }));
  ```

  Most apps will not need this — the new default aligns with `browser-plugin` and with the `canDeactivate` contract in `@real-router/core`.

### Patch Changes

- [#526](https://github.com/greydragon888/real-router/pull/526) [`076203e`](https://github.com/greydragon888/real-router/commit/076203ed1b4b61596c7689fe054bc29960000124) Thanks [@greydragon888](https://github.com/greydragon888)! - Fix `extractPath` matching non-segment-boundary base prefix ([#446](https://github.com/greydragon888/real-router/issues/446))

  `extractPath("/application/users", "/app")` incorrectly stripped the base, returning `/lication/users`. Now enforces `/`-delimited segment boundaries: only exact match (`pathname === base`) or segment-boundary match (`pathname.startsWith(base + "/")`) triggers stripping.

- [#526](https://github.com/greydragon888/real-router/pull/526) [`076203e`](https://github.com/greydragon888/real-router/commit/076203ed1b4b61596c7689fe054bc29960000124) Thanks [@greydragon888](https://github.com/greydragon888)! - Fix `buildUrl("/", base)` producing trailing-slash index URLs ([#526](https://github.com/greydragon888/real-router/issues/526))

  `buildUrl("/", "/app")` previously returned `"/app/"` (with trailing slash) for the index route under a non-empty base. That disagreed with the canonical form `normalizeBase("/app/") === "/app"` and produced asymmetric URLs in `browser.history`. The function now collapses index-under-base to the bare base (`"/app"`), keeping URLs symmetric. Roundtrip is preserved: `extractPath("/app", "/app") === "/"`.

  Fix is in the shared `browser-env` source (`shared/browser-env/url-utils.ts`) consumed by `browser-plugin`, `hash-plugin`, and `navigation-plugin` via symlink. Each consumer gets its own patch changeset.

- [#526](https://github.com/greydragon888/real-router/pull/526) [`076203e`](https://github.com/greydragon888/real-router/commit/076203ed1b4b61596c7689fe054bc29960000124) Thanks [@greydragon888](https://github.com/greydragon888)! - Fix `#pendingTraverseKey` leak when `browser.traverseTo` throws ([#526](https://github.com/greydragon888/real-router/issues/526))

  If `browser.traverseTo` rejected inside `onTransitionSuccess` (e.g., the target entry was evicted by the Navigation API under memory pressure), `#pendingTraverseKey` was left set — the next transition would then replay the traverse against the same broken key. The key is now consumed **before** the call, so any throw at the traverse site cannot poison subsequent transitions. Symmetric with the existing `isSyncingFromRouter` reset in `finally`.

## 0.5.1

### Patch Changes

- [#520](https://github.com/greydragon888/real-router/pull/520) [`3d6ee88`](https://github.com/greydragon888/real-router/commit/3d6ee88e4aa04979d1c44b9e6d251ef9d3b53ae0) Thanks [@greydragon888](https://github.com/greydragon888)! - Fix cross-document reload loop under router-syncing navigation events ([#518](https://github.com/greydragon888/real-router/issues/518))

  When the plugin's `onTransitionSuccess` hook called `browser.navigate()` to sync
  the URL after a successful transition, the dispatched `navigate` event was
  short-circuited by the handler via a bare `return` while `isSyncingFromRouter`
  was `true`. Per the Navigation API spec, a same-origin `canIntercept` event
  with **no** `event.intercept()` call falls back to a cross-document navigation
  (full page reload). In headless Chromium (Playwright + `vite preview`) this
  triggered an infinite loop: every reload re-ran the app bootstrap, which
  re-entered the same `browser.navigate → navigate event → bare return → reload`
  cycle hundreds of times per second. `page.goto()` could never reach the `load`
  event, breaking Playwright e2e for every example that relied on the plugin
  (e.g. `examples/tauri/react-navigation`).

  The handler now calls `event.intercept({ handler: async () => {} })` on the
  syncing branch — cancelling the cross-document fallback without running any
  router logic (state is already committed). Non-syncing events keep their
  previous behaviour.

  The bug was invisible to the existing test suite because `MockNavigation` did
  not model the cross-document fallback — an un-intercepted event was silently
  committed rather than producing the observable reload. `MockNavigation` now
  has an opt-in `enableStrictIntercept()` mode that mirrors Chromium's behaviour,
  and the fix is covered by four new regression tests under `[#518](https://github.com/greydragon888/real-router/issues/518)`.

## 0.5.0

### Minor Changes

- [#511](https://github.com/greydragon888/real-router/pull/511) [`12f81b4`](https://github.com/greydragon888/real-router/commit/12f81b4daeaef26e443d3ab9ad5b2cf491583d15) Thanks [@greydragon888](https://github.com/greydragon888)! - Desktop environments support (Electron, Tauri) ([#496](https://github.com/greydragon888/real-router/issues/496))

  `safeParseUrl` (shared with `browser-plugin`) no longer depends on `globalThis.location.origin` and no longer filters by scheme. The plugin now works in desktop webviews with non-HTTP origins, subject to Navigation API availability (Safari 26.2+, WebKitGTK 2.52+, Chromium-based webviews).

  **What changed**
  - URL parsing is now scheme-agnostic. `matchUrl()`, `peekBack()`, `peekForward()`, `hasVisited()`, `getVisitedRoutes()`, `traverseToLast()`, `canGoBackTo()` work against any `NavigationHistoryEntry.url`, regardless of scheme.
  - `extractPathFromAbsoluteUrl` / `urlToPath` signatures dropped the unused `context` parameter; the parser is total (always returns a string).

  **Migration**

  No source changes required. For developers targeting WKWebView (macOS/iOS ≤ 26.1) or WebKitGTK ≤ 2.50, prefer `@real-router/browser-plugin` — `navigation-plugin` extensions (`peekBack`, `peekForward`, `traverseToLast`, etc.) have no automatic downgrade and will throw at runtime if the Navigation API is missing.

### Patch Changes

- [#511](https://github.com/greydragon888/real-router/pull/511) [`12f81b4`](https://github.com/greydragon888/real-router/commit/12f81b4daeaef26e443d3ab9ad5b2cf491583d15) Thanks [@greydragon888](https://github.com/greydragon888)! - Replace `new URL()` with `safeParseUrl()` on the navigate-event hot path ([#496](https://github.com/greydragon888/real-router/issues/496))

  `handleNavigateEvent` used `new URL(event.destination.url)` to extract
  `pathname` + `search`. The `safeParseUrl` manual parser (already on the
  hot path via `entryToState`) is 4–6× faster and allocates no `URL` object.

  This removes one `URL` construction per browser-initiated navigation
  (back/forward, link click, programmatic `navigation.navigate()`).
  No behavior change — the Navigation API guarantees absolute URLs, and
  `safeParseUrl` returns identical `pathname`/`search` for them.

- [#511](https://github.com/greydragon888/real-router/pull/511) [`12f81b4`](https://github.com/greydragon888/real-router/commit/12f81b4daeaef26e443d3ab9ad5b2cf491583d15) Thanks [@greydragon888](https://github.com/greydragon888)! - Fix `replaceHistoryState` hash preservation and guard `isSyncingFromRouter` against stuck state ([#496](https://github.com/greydragon888/real-router/issues/496))

  Two related correctness fixes in the navigation-plugin internals:

  **1. `replaceHistoryState` now preserves `location.hash`** — symmetric with `onTransitionSuccess`.

  ```ts
  // URL before: /home#anchor
  router.replaceHistoryState("users.view", { id: "123" });
  // URL after:  /users/view/123#anchor  (hash preserved)
  ```

  This matches the behavior already documented in `CLAUDE.md` and the wiki.
  Previously the local `createReplaceHistoryState` implementation dropped the
  hash, while the equivalent helper in `browser-plugin` kept it — causing a
  subtle divergence between the two plugins.

  **2. `isSyncingFromRouter` is now released in a `finally` block** at all three
  set-sites (`onTransitionSuccess`, `createReplaceHistoryState`, and the
  navigate-error recovery path). If the internal `browser.navigate` /
  `browser.replaceState` / `browser.traverseTo` call throws, the sync flag
  will no longer get stuck in the `true` state, which previously caused
  all subsequent browser-initiated navigations to be silently ignored.

  This enforces invariant D4 from `INVARIANTS.md` ("isSyncingFromRouter Error
  Recovery") — see `packages/navigation-plugin/INVARIANTS.md`.

## 0.4.0

### Minor Changes

- [#487](https://github.com/greydragon888/real-router/pull/487) [`8e4551f`](https://github.com/greydragon888/real-router/commit/8e4551f36af69732c0889f92a08e593a723b76c6) Thanks [@greydragon888](https://github.com/greydragon888)! - **BREAKING:** navigate event on unmatched URL in strict mode no longer silently redirects to `defaultRoute` ([#483](https://github.com/greydragon888/real-router/issues/483))

  When `allowNotFound: false` and a navigate event targets a URL that matches no registered route, the plugin used to silently call `router.navigateToDefault()` inside `event.intercept`. This hid the error from logs, analytics, and the `onTransitionError` plugin hook.

  **New behaviour:**
  - `$$error` event is emitted with `ROUTE_NOT_FOUND` — reaches `Plugin.onTransitionError` hooks and `router.addEventListener("$$error", ...)` listeners.
  - `event.intercept()` handler rejects, so the Navigation API automatically rolls back the URL (no manual `browser.navigate()` call needed).
  - Router state is unchanged.

  The `defaultRoute` option now has a single purpose: it is only consulted by an **explicit** `router.navigateToDefault()` call.

  **Migration** — if you relied on the silent fallback:

  ```ts
  router.usePlugin(() => ({
    onTransitionError(_toState, _fromState, err) {
      if (err.code === "ROUTE_NOT_FOUND") {
        void router.navigateToDefault({ replace: true });
      }
    },
  }));
  ```

### Patch Changes

- Updated dependencies [[`8e4551f`](https://github.com/greydragon888/real-router/commit/8e4551f36af69732c0889f92a08e593a723b76c6)]:
  - @real-router/core@0.50.0

## 0.3.1

### Patch Changes

- Updated dependencies [[`4db4ada`](https://github.com/greydragon888/real-router/commit/4db4ada42154d4101bd7fde6a7e9fa041ca35e23), [`4db4ada`](https://github.com/greydragon888/real-router/commit/4db4ada42154d4101bd7fde6a7e9fa041ca35e23)]:
  - @real-router/core@0.49.0

## 0.3.0

### Minor Changes

- [#472](https://github.com/greydragon888/real-router/pull/472) [`a550f40`](https://github.com/greydragon888/real-router/commit/a550f4011ce499a1a56706a89e588652747cd944) Thanks [@greydragon888](https://github.com/greydragon888)! - Fix URL helpers and harden options validation ([#470](https://github.com/greydragon888/real-router/issues/470))

  **URL helpers (from shared `browser-env`)**
  - `normalizeBase` now collapses any run of slashes to a single `/` (previously `"/app//"` → `"/app/"`, `"//"` → `"/"`). Result is canonical: empty or starts with `/`, no trailing `/`, no `//` anywhere.
  - `extractPath` now guarantees a leading slash in the no-match branch.
  - `buildUrl` inserts the `/` separator when the path doesn't already start with one.
  - New `extractPathFromAbsoluteUrl(url, base, context)` helper — alias of `urlToPath` with explicit defensive semantics. Used in `entryToState` and the entry URL path to swallow malformed Navigation API URLs as `null` instead of throwing.

  **Plugin behavior**
  - Entry URL parsing (`entryToState`, `#buildEntryUrl`) now uses the defensive `extractPathFromAbsoluteUrl`. Malformed entry URLs (e.g., from mocks, extensions, or non-spec sources) no longer throw from the Navigation API event handler — they resolve to `undefined` / trigger the "no matching route" branch.
  - `browser.navigate(url, options)` now forwards the full `options` object to `nav.navigate` instead of picking only `state` and `history`. Lets callers pass `info`, `downloadRequest`, and any future Navigation API options transparently.
  - `replaceHistoryState` now preserves `location.hash` — symmetric with `onTransitionSuccess`.
  - `base` option is now validated against control characters and `..` segments (via the shared `safeBaseRule`).
  - Dropped the unused third `title?: string` parameter from `replaceHistoryState` type augmentation.
  - `shouldReplaceHistory` behavior for `{ replace: false, fromState: undefined }` is now confirmed as `false` (explicit user override). The invariant G4 description was rewritten — it no longer claims the function throws.

  **Internal / performance**
  - `onTransitionSuccess` now composes the URL via `buildUrl(toState.path, base)` instead of `router.buildUrl` dispatch — saves one method lookup per navigation. Tests spying on `router.buildUrl` inside `onTransitionSuccess` must spy on the browser-env `buildUrl` instead.
  - The hash-preservation branch skips the `url + ""` concatenation when the hash is empty.
  - Extracted `withRecovery(run)` helper in `navigate-handler.ts` — dedupes the two `try { await ... } catch { recoverFromNavigateError }` blocks.

  **Breaking (pre-1.0):**
  - `replaceHistoryState(name, params, title)` no longer type-checks — drop the third argument.
  - `base: "../evil"` and `base: "/app\nX"` now throw at factory time instead of silently passing through.

## 0.2.3

### Patch Changes

- [#458](https://github.com/greydragon888/real-router/pull/458) [`0b58799`](https://github.com/greydragon888/real-router/commit/0b5879966d2ea68e9ad18add8622cfe3cae2a940) Thanks [@greydragon888](https://github.com/greydragon888)! - Fix `computeDirection` returning "back" for traverse with equal indices ([#448](https://github.com/greydragon888/real-router/issues/448))

  `computeDirection("traverse", i, i)` now correctly returns `"unknown"` instead of `"back"` when destination and current indices are equal.

## 0.2.2

### Patch Changes

- [#454](https://github.com/greydragon888/real-router/pull/454) [`c835bfa`](https://github.com/greydragon888/real-router/commit/c835bfaec7d4fd6ca64525757e6cfc8092c11969) Thanks [@greydragon888](https://github.com/greydragon888)! - Fix `extractPath` matching non-segment-boundary base prefix ([#446](https://github.com/greydragon888/real-router/issues/446))

  `extractPath("/application/users", "/app")` incorrectly stripped the base, returning `/lication/users`. Now enforces `/`-delimited segment boundaries: only exact match (`pathname === base`) or segment-boundary match (`pathname.startsWith(base + "/")`) triggers stripping.

- [#453](https://github.com/greydragon888/real-router/pull/453) [`27e788a`](https://github.com/greydragon888/real-router/commit/27e788a4b240657205a6abea473b310bfc2287fe) Thanks [@greydragon888](https://github.com/greydragon888)! - Fix entryToState discarding query string and remove redundant shouldReplaceHistory call ([#449](https://github.com/greydragon888/real-router/issues/449), [#450](https://github.com/greydragon888/real-router/issues/450))

  **Bug fix ([#449](https://github.com/greydragon888/real-router/issues/449)):** `entryToState` now includes `url.search` when matching history entries, aligning with `traverseToLast` and `handleNavigateEvent` which already preserved query strings. Previously, history extensions like `peekBack`, `hasVisited`, `canGoBackTo`, and `getVisitedRoutes` would fail to match entries whose URLs contained query parameters.

  **Performance ([#450](https://github.com/greydragon888/real-router/issues/450)):** `onTransitionSuccess` no longer calls `shouldReplaceHistory()` a second time — the push/replace decision is derived from the already-computed `navigationType` on `capturedMeta`.

- [#452](https://github.com/greydragon888/real-router/pull/452) [`d337422`](https://github.com/greydragon888/real-router/commit/d337422785674a5a0801d44cc1b99647562f0080) Thanks [@greydragon888](https://github.com/greydragon888)! - Fix TypeError in `shouldReplaceHistory` when `replace:false` + `fromState:undefined` ([#447](https://github.com/greydragon888/real-router/issues/447))

  Added optional chaining (`fromState?.path`) to prevent crash when the `??` operator preserves an explicit `false` for `replace`, bypassing the `!fromState` null guard and reaching `fromState.path` with `undefined`.

## 0.2.1

### Patch Changes

- Updated dependencies [[`cd12f8a`](https://github.com/greydragon888/real-router/commit/cd12f8a5046e95dff8d162b9264076684a838b38), [`cd12f8a`](https://github.com/greydragon888/real-router/commit/cd12f8a5046e95dff8d162b9264076684a838b38)]:
  - @real-router/core@0.48.0
  - @real-router/types@0.34.0

## 0.2.0

### Minor Changes

- [#443](https://github.com/greydragon888/real-router/pull/443) [`7801bad`](https://github.com/greydragon888/real-router/commit/7801bad69d20728a0816f4d84c42cb8fbcf30a97) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `@real-router/internal-source` export condition for monorepo-internal src resolution ([#431](https://github.com/greydragon888/real-router/issues/431))

  A new scoped export condition `@real-router/internal-source` is added to the package exports. Monorepo-internal TypeScript checking (via `tsconfig.json` `customConditions`) and Vitest (via the `workspaceSourceAliases` helper) now resolve `@real-router/*` imports to their `src/*.ts` files directly — no `dist/` artifacts required.

  External consumers (Vite, Webpack, Node.js) don't recognize this scoped condition name, so they continue to resolve via `import` / `require` → `dist/` exactly as before. The `@real-router/internal-source` entry is invisible to non-monorepo tools and doesn't change published package behavior.

  This structurally eliminates the race condition that caused flaky CI type-checks ([#431](https://github.com/greydragon888/real-router/issues/431)) and makes the monorepo resilient to incomplete `.d.ts` generation from tsdown + rolldown RC ([#425](https://github.com/greydragon888/real-router/issues/425)).

### Patch Changes

- Updated dependencies [[`7801bad`](https://github.com/greydragon888/real-router/commit/7801bad69d20728a0816f4d84c42cb8fbcf30a97)]:
  - @real-router/core@0.47.0

## 0.1.1

### Patch Changes

- [#440](https://github.com/greydragon888/real-router/pull/440) [`5e38674`](https://github.com/greydragon888/real-router/commit/5e386740ae11bba7fe9b5227b59aac4750b80819) Thanks [@greydragon888](https://github.com/greydragon888)! - Replace `browser-env` workspace package with symlinked shared sources ([#437](https://github.com/greydragon888/real-router/issues/437))

  Internal refactor: `browser-env` infrastructure (tsdown config, package.json exports, docs) has been removed. Shared browser API abstractions now live as bare source files in `shared/browser-env/`, accessed through a git-tracked `src/browser-env` symlink inside this package. Imports use local paths (`./browser-env/index.js`). `type-guards` added to devDependencies (previously transitive via browser-env). No API changes, no bundle size difference — end users see no change.

## 0.1.0

### Minor Changes

- [#436](https://github.com/greydragon888/real-router/pull/436) [`8103290`](https://github.com/greydragon888/real-router/commit/8103290e7931c219ac0157423c51a2b85d98f156) Thanks [@greydragon888](https://github.com/greydragon888)! - feat(navigation-plugin): Navigation API browser plugin

  Drop-in replacement for `@real-router/browser-plugin` that uses the Navigation API instead of History API. Same compatible extensions (buildUrl, matchUrl, replaceHistoryState, start) plus exclusive route-level history extensions: peekBack, peekForward, hasVisited, getVisitedRoutes, getRouteVisitCount, traverseToLast, getNavigationMeta, canGoBack, canGoForward, canGoBackTo.

  Ref: [#293](https://github.com/greydragon888/real-router/issues/293)
