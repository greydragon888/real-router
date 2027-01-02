# @real-router/navigation-plugin

> Navigation API integration for browser URL synchronization

## Options

```typescript
navigationPluginFactory({
  forceDeactivate: false, // default: false — run canDeactivate on every navigation the router did not start (back/forward, links, other scripts' pushState). Set true to bypass (a navigation onto no route still asks).
  base: "/app", // default: "" — base path for all routes
});
```

Same two options as `browser-plugin`. Plugins are interchangeable at the options level — literally: both read `sharedUrlPluginDefaults` (`shared/browser-env/defaults.ts`), as does `hash-plugin`, because "does Back honour `canDeactivate`" is one product decision, not three (the former copies drifted and the drift reached users: #524 → #1645).

## Navigation Flow

```
Router Navigation:
  navigate() → Promise<State> → onTransitionSuccess → navigation.navigate()

Browser Navigate Event:
  navigate event → handler → api.readPath(path) → intercept: reading.navigate()
                           → or no intercept: the browser performs it (see Gotchas)
                 (with precommit handlers, a navigation that leaves the document
                  is redirected to the router's URL before its commit, #2751)
```

### Promise-Based API

All navigation methods return `Promise<State>`:

- `router.start(path?)` — path made optional via `createStartInterceptor` which injects `browser.getLocation()` when no path given
- `api.readPath(path).navigate()` — what the navigate handler calls inside `withRecovery`, and `traverseToLast()` for the entry it reaches. The address is read once, before `event.intercept()`, and core decides what it is: a route's state is navigated to, an unmatched one that stays in this document commits the not-found page under `allowNotFound: true` and rejects with `ROUTE_NOT_FOUND` without it, and what a route's codec, `forwardTo` or a `forwardState` interceptor throws rejects with that object. No silent `navigateToDefault()` fallback (see #483). A not-found page the router shows at that path stays: a fragment that changes on it publishes no `state.context.url`, as under browser-plugin
- A rejection takes the browser back to the entry the navigation started from and rejects the intercept (#2740). Core has reported it by then — `onTransitionError`, and one log line for an unexpected failure — so the handler writes none. `Critical error in navigate handler` is for a call that throws before its navigation begins, which core does not hear of. A call core refuses, from inside a router notification among others, gets no line, unless its address could not be read: then the line carries what reading it threw
- `router.traverseToLast()` — hands back the promise of the reading's `navigate()` as it is, so once the navigation starts, a call nobody awaits leaves what `router.navigate()` leaves. Anything thrown before that promise exists — among them no entry of the route, a browser without a current entry, a synchronous refusal of the call — rejects through `reportUnawaited` (`@real-router/core/utils`): one `Unexpected traverseToLast error` line unless the caller handles it before yielding, never an unhandled rejection or a synchronous throw. `tests/functional/traverse-to-last-unawaited-2848.test.ts` owns the tables (#2848)

## Gotchas

### Navigations the browser performs are not intercepted (#2724)

`handleNavigateEvent` returns without `event.intercept()`, and the browser performs the navigation as it does under browser-plugin (which listens to `popstate` only), for:

- a download (`event.downloadRequest`) or a POST form submission (`event.formData`), whatever the URL;
- a reload (`navigationType === "reload"`) — `location.reload()` and `navigation.reload()` reload the document. The browser's own reload button fires no interceptable event at all;
- a navigation that would load a new document (`destination.sameDocument === false`) to a URL no route matches — a link, `location.assign()` / `replace()`, `navigation.navigate()`, a GET form. A URL a route matches and refuses to read is not one of these: the handler takes it, and the navigation is refused. A codec that wants the browser to load such a URL throws `noMatch()`; a catch-all route, where there is one, takes it instead.

These checks run before the handler reads the navigation's metadata, so none of these navigations stages a record. So `canDeactivate` is never consulted for these, and strict mode raises no `ROUTE_NOT_FOUND` for them. A same-document navigation to an unmatched URL — `history.pushState`, a traverse inside the document — is still the router's. `tests/functional/browser-owned-navigations-2724.test.ts` owns the table, on a `MockNavigation` whose `destination.sameDocument` follows the channel.

Each of these ends a navigation the router is still taking, and that one's URL is committed already: "Overlapping Navigations" says what becomes of it.

### Overlapping Navigations

The Navigation API keeps one ongoing navigation: a new one aborts it, and its `event.signal` cancels the router's transition. No deferred queue is needed (unlike browser-plugin's popstate handling). The browser has committed the entry of the aborted navigation, and the router still shows the page it started from, so something has to decide about the URL.

**What has ended a navigation decides, its own handler does not (#3354).** When the user starts the newer one — a second press on a slow link, a second Back — the browser aborts the first, runs the microtasks, and only then announces the second (measured on Chromium 159, Firefox 159 and WebKit 27.2). A return in those microtasks would end a navigation nobody has told the handler of. So `withRecovery` leaves an aborted navigation alone, whatever it was refused with, and one of these decides:

- **The event of a navigation the router takes.** It inherits the origin of the one it has ended, and returns there when it is refused — see the next section.
- **The user's own return**, a Back or a Forward to the entry the router stands on. The page has not changed, so the handler intercepts it as it does the plugin's own traversal (`NOOP_INTERCEPT`), and the router is asked for nothing: it would answer `SAME_STATES`, which an error boundary shows.
- **The event of a navigation the browser performs** (`leave`), which takes the record over. A push — a page of the server, another site, a POST form, `mailto:` — leaves the entry of the held navigation behind, so the browser is asked back within the event, and the load goes on. Asked a microtask later, the return ends a load no element has started in WebKit (`location.assign()`, `location.replace()`); a task later, any load in Chromium; and a write ends the load in the three engines even within the event. WebKit gives a return within the event up for the load. It takes one on the next task and keeps the load when a link or a form has started it (`event.sourceElement`), so the browser is asked again then (measured on WebKit 27.2). After a download the browser is asked on the next task alone: with no entry to go back to the return is a write, and that would cancel the download within its event. A replace, a reload and a traversal leave nothing behind, and nothing is asked.
- **The next task, when no such event has come** (`follow`): `window.stop()`, or a navigation a listener of the app cancels. The browser goes back then. The event of a newer navigation comes within the task of the abort, whoever starts it. A navigation cancelled within its own event never was: the record of the one before it is the last again.

**The router's own navigation decides first** (`waits`). A guard's redirect or a `router.navigate()` cancels the browser's navigation, whose handler waits for the end of it (#2802). Nothing takes the browser back meanwhile, whatever ends the browser's navigation: the router is about to write the entry the browser stands on, and after a return a redirect with `replace: true` would write over the page behind. A guard that itself starts a file, a `mailto:` or a download and redirects with `replace: true` can lose that page after a plain link, as such a redirect does after `<Link>`: with a file or a `mailto:` in Chromium and Firefox, with a download in WebKit too (measured on Chromium 159, Firefox 159 and WebKit 27.2).

**The router holds nothing at the path and the query it shows** (`isOfPage`, which compares them as the browser spells them: it writes the `'` of a query as `%27`, and the router prints it as it is). The entry of a dialog — `history.pushState()` of the URL in view — is one: it is answered at once, and its handler hears so a few microtasks later. It leaves no record, so it stays when the same task starts a `mailto:`, a file or a download, as under browser-plugin. A link there that opens another page of the address is held as any other navigation (#3320). A navigation that brings the page a fragment to publish is held as any other.

A navigation the router refuses returns from its own handler. The rejection aborts its signal too, so the handler takes its abort listener off when it ends. Every navigation the plugin starts itself clears the record of the last one taken — `router.replaceHistoryState()` starts one — so a URL it wrote is never taken back, and a router stopped by then takes nothing back.

**The URL stays on the held navigation's when the newer one loads nothing** — a file the server sends as a download, a 204, a `mailto:` — in WebKit when no element has started it (`location.assign()`, `location.href`, a guard's own among them); in every engine after a newer `location.replace()`; and when the entry to go back to is gone: a held `location.replace()` took it, or a later push removed it. The record stays as well, so a download, the next navigation the router refuses, or a Back of the user returns to the entry the router stands on. In Chromium a download, or a navigation a listener cancels, over a `location.replace()` that is still loading takes the browser back and ends that load (measured on Chromium 159); in WebKit the download itself does.

`tests/functional/overtaken-navigation-3354.test.ts` owns the table; `tests/property/refused-navigation.properties.ts` holds the rule for random pairs of navigations. `MockNavigation` starts a navigation in the user's order with `byUser(make)`; a bare call aborts and dispatches within the call, as a script's does. `giveReturnsUp()` makes it treat a return over a load as WebKit does, and `abortLeftNavigations()` aborts the signal of a navigation left to the browser as Chromium does.

### Two pages of one address (#3320)

Two pages can stand at one address: a 404 that a page showed in its place with `navigateToNotFound()`, the 404 of an address whose route came after it, an index route and its parent. Core tells them apart by the route name, so a navigation to the other one is a transition, not a `SAME_STATES`. The two share a history entry:

- **A navigation to another page of the address takes the entry**, as a click on a link to the current URL does in a browser: `navigationType` is `"replace"` (`"reload"` with `reload: true`), `direction` is `"unknown"`, and Back goes to the entry before it. From a route, `{ hash }` for a fragment the page does not have makes another URL, and the navigation is a push, unless it carries `replace: true` or `reload: true`. From a 404 core replaces the entry, a new fragment included. The rule asks the page the router shows, not the entry the browser stands on: a navigation to the other page of the address made while a Back is held, by an async guard or a leave animation, takes the entry that Back has reached. This is not supported.
- **An event within the document that brings no other fragment leaves the page that is shown**: `history.pushState()` and `replaceState()` of the URL in view, a Back or a Forward between the entries of the address, a link to the fragment it has. Where the address opens another page, the router is asked for nothing, so no observer hears a `SAME_STATES`.
- **A navigation that leaves the document opens the page of the address**: a link, a GET form, `location.assign()` or `replace()`, `navigation.navigate()`. Under browser-plugin the browser loads the document for these, and the router starts on that page. Whether one adds an entry is the browser's to decide: a GET form adds one, and `location.assign()` does in WebKit.
- **So does an event that brings another fragment**, a skip link to `#main` for one.
- **A traversal from another address does too**: the plugin reads the entry's URL, not the page the entry recorded. After index → parent, a Back and a Forward show the index route.

Measured on Chromium 160, Firefox 159 and WebKit 27.2. `tests/functional/another-page-at-the-address-3320.test.ts` owns the tables.

### Base Path Normalization

```typescript
{
  base: "/app/";
} // Input
{
  base: "/app";
} // Normalized (no trailing slash, via normalizeBase from browser-env)
```

### replaceHistoryState vs navigate

```typescript
router.replaceHistoryState(name, params); // URL only, no transition
router.navigate(name, params, undefined, { replace: true }); // Full transition
```

### buildUrl vs buildPath

```typescript
router.buildPath("users", { id: 1 }); // "/users/1" (core)
router.buildUrl("users", { id: 1 }); // "/app/users/1" (plugin, with base)
```

The two differ on more than the base. **`buildUrl` resolves `forwardTo`; `buildPath` does not** (#2250) — on a source `old → fresh`, `buildUrl("old")` prints the target's URL and `buildPath("old")` prints `/old`. A URL is where the click lands, so the plugin door — the shared `createPluginBuildUrl` — resolves the chain through `forwardState` and prints with `buildPathResolved`, one pass of the chain (#2260); it does not ask `buildNavigationState`, whose `reportUndeclaredParamKey` is advice about a state you are about to persist (#2248). `buildPath` is LITERAL by record (core INVARIANTS `makeState` row 8), which is what lets a plugin build a state for an alias without being teleported off it.

### Hash Fragment Support (#532)

URL fragments are first-class state, owned by the plugin (not by core). Stored decoded in `state.context.url` (shared namespace claimed by both URL plugins; mutually exclusive with `@real-router/hash-plugin` at runtime).

- **State namespace**: `state.context.url = { hash: string; hashChanged: boolean }` — hash is decoded, no leading `#` (symmetric to params). `hashChanged` is `true` when the committed hash differs from the previous transition's `state.context.url.hash` — any hash change, browser-driven (`bringsFragment`) or programmatic (`navigate({ hash })`).
- **Tri-state `opts.hash`** in `router.navigate(name, params, search?, { hash })` (options at position 4, #1548): `undefined` preserves current hash, `""` clears, non-empty value sets. Same widening on `router.buildUrl` and `router.replaceHistoryState`.
- **A fragment the browser brings to the page the router shows**: `navigate-handler.ts` forwards `{ force: true, hashChange: true, hash }` to the reading's `navigate()` — bypasses core's `SAME_STATES` rejection. `bringsFragment` tells one, see "A navigation the browser starts rewrites its own entry (#2744)". Subscribers disambiguate via `state.context.url.hashChanged`, not via the overloaded `force` flag.
- **Recovery paths preserve hash**: a refused navigation returns to the entry it started from, whose URL carries its own fragment; the rewrite a refused `replace` takes, `syncUrlToRouterState`, reads `currentState.context.url.hash` to rebuild the URL — without this, `CANNOT_DEACTIVATE` would silently strip the fragment.
- **F5 / cold-load: lazy read in `onTransitionSuccess`**. When `opts.hash` is omitted, `onTransitionSuccess` reads the destination fragment with `getDecodedHash(browser)` — on the first transition as on every later one; the previous hash comes from `fromState.context.url.hash`. **NOT in the constructor** — by the time `onTransitionSuccess` fires, `location.hash` already reflects the destination URL, so F5 on `/page#section` is recovered without explicit priming. This is **separate** from the `navigationType` priming via `getActivationType()` documented in "Cross-document Activation Priming" — that priming is Navigation-API-only metadata and does not touch the URL fragment.

See [IMPLEMENTATION_NOTES.md](../../IMPLEMENTATION_NOTES.md) section "URL Fragment ('hash') Support" for the full design rationale.

### Navigation API Not Supported

If `"navigation" in globalThis` is false and no custom `browser` is injected, the factory throws immediately:

```
Error: [navigation-plugin] Navigation API is not supported. Use @real-router/browser-plugin instead.
```

### SSR Safety

```typescript
// factory.ts picks the browser impl via `"navigation" in globalThis`:
//   - true  → createNavigationBrowser(base) (real Navigation API wrapper)
//   - false → createNavigationFallbackBrowser("navigation-plugin") (no-op)
// `isBrowserEnvironment()` from browser-env is only used by the upfront
// throw-check (refuses SSR + real environment without Navigation API).
```

### A refused navigation returns to the entry it started from (#2740)

The Navigation API commits an intercepted navigation before its handler runs and does not roll it back when the handler rejects — measured on Chromium 153, the URL and the entry stay where the navigation put them. When the router refuses — a guard, `ROUTE_NOT_FOUND`, a crash inside the transition — `returnToOrigin` in `navigate-handler.ts` takes the browser back with `browser.traverseTo` to the entry the router stands on. That is the entry the navigation started from — `handleNavigateEvent` reads its key off `browser.currentEntry` before the commit — unless an earlier navigation the router took has not brought it to its destination — cancelled by this one, or still running: the browser has committed that one's entry, unless a redirect held it before the commit (#2751), and the router has not moved, so this one inherits that one's origin. "Has not moved" is the router's state object: a commit makes a new one, and a navigation that reaches the router's own state (`SAME_STATES`) drops the inherited origin. A navigation that reaches its destination drops its own record only: one the browser started after the commit, before the handler resumed, keeps its record and the origin it inherits. The return moves no entry: the page a refused Back left behind is still one Back away. The traversal carries `PLUGIN_SYNC_INFO`, so it reaches no router transition.

A refused push leaves its own entry one step ahead of the origin, and the next push from the origin replaces it. Until then the history extensions see it: `canGoForward()` is `true`, `peekForward()` returns the refused route, and the visit counts include it.

A refused `replace` keeps the key of the entry it replaced, so origin and destination are one entry, and `syncUrlToRouterState` rewrites it — `browser.navigate({ history: "replace" })` to the current router state. So does a recovery that finds no origin entry (`originOf`) — a custom `NavigationBrowser` with no `currentEntry`, an entry a later push has removed or a `replace` the router held has taken — or whose `traverseTo` throws, which is logged as `Failed to return to the entry the navigation started from`. A navigation the router committed between the refusal and the recovery — a redirect a `TRANSITION_ERROR` listener queues — owns the URL, and nothing is written. Nor is anything written while the browser stands on that entry — its key and its URL, which a `replace` changes while the key stays: a navigation a redirect held, cancelled before its commit by a download, never left it (#2751). An entry whose URL already is the router's is left alone, as `onTransitionSuccess` leaves it (#580).

That rewrite carries the query channel: its URL is the state's own `path`, as `onTransitionSuccess` writes it — the query included, and a trailing slash `trailingSlash: "preserve"` keeps, which a rebuild from the route name drops — and the buffered entry state carries `search`. Drop either and recovery becomes the one writer producing a narrower entry than every other (#1586) — a blocked navigation away from `?tab=a` leaves the user on the bare path while `state.path` still holds the query.

`withRecovery` does nothing for a navigation the browser has ended ("Overlapping Navigations"), and the handler resolves. Otherwise it handles the two error classes:

- **Non-`RouterError`** (unexpected crashes) → `returnToOrigin`; the intercept rejects with the error, which core has logged.
- **`RouterError`** — `TRANSITION_CANCELLED` waits until a look finds none of the router navigations announced while this one ran — one that a `TRANSITION_CANCEL` listener registered before this navigation's handler ran starts in a microtask after the cancel included — still running (`watchNewerNavigations`, `browser-env`), and the intercept stays pending meanwhile. The watch looks a microtask after the navigation running ends, unless a later end comes first, and the handler's read looks too, unless a look is queued then; a look that finds none running stands even when it comes before the read, and one after the read hands over a task later, so a redirect the application commits in reaction to that end within that task — from a `.catch()`, an `await`, a listener's `setTimeout(0)` — owns the URL (#2879). Then, while another navigation owns the URL → nothing, and the handler resolves. The owner is one the router committed by the time the handler asks, or one of the browser's that has ended this one meanwhile; a `stop()` that cancels the router's navigations commits none. The plugin's write of that commit aborts this navigation while it waits, so its `finished` rejects with `AbortError`, and the browser skips the scroll it applies when a navigation finishes (measured on Chromium 153, Firefox 155 and WebKit 26.6); a commit to the URL this navigation reached only updates that entry's state, and it finishes. With none — a guard cancelled this navigation quietly (#933, #2796), or the router's newer navigation was refused or cancelled in turn (#2802) — `returnToOrigin`, and the intercept rejects, as for a refusal. The watch takes a listener on each of start, success, error and cancel; a router whose listener limit leaves no room on one of them refuses it: nothing waits, and the URL is left to the other navigations. `SAME_STATES` → `syncUrlToRouterState` for an entry at another path or query than the router's (#2744), and the intercept resolves — a navigation the handler redirected stands on the router's URL already, and the write ends any other: its `finished` rejects with `AbortError`, and the plugin asks for the scroll the browser skipped (#2751), unless the page restores a traversal's scroll or the navigation only writes the history (#3036); any other code (guard refusal, `ROUTE_NOT_FOUND`, …) → `returnToOrigin`, no logging, and the intercept rejects with the refusal. Router already emitted `TRANSITION_ERROR` / `TRANSITION_CANCEL` — observers can subscribe there.

**The intercept rejects after a return, so the browser applies no scroll.** A navigation whose handler resolves has the browser restore the scroll position of the entry it reached onto the page the router stayed on — measured on Chromium 153 for a refused Back. So `finished` of a refused navigation rejects and `navigateerror` fires. The browser marks `finished` as handled: a caller that does not await it sees no `unhandledrejection` (measured on Chromium 153; `MockNavigation` does the same).

**A navigation that commits while the plugin's traversal travels writes where it lands (#2879).** A write while a `traverseTo()` travels races it: the traversal lands after the write and takes the URL off the router's, or the write aborts it and the browser reports an unhandled `AbortError` (measured on Chromium 153, Firefox 155 and WebKit 26.6). `createNavigationBrowser` holds `navigate`, `replaceState` and `updateCurrentEntry` while a `traverseTo` travels (`createHeldWrites`, `browser-env`), each with a copy of its state, until its `committed` settles or ten ticks of 100 ms pass: `committed` may never settle (measured on Firefox 155). Meanwhile `currentEntry` answers a snapshot of the entry the traversal goes to (`key`, `id`, `index`, `url`), at the URL the held writes leave it, so the plugin's same-URL decisions read the entry the write lands on. A later `traverseTo` drops the writes held before it: the router has moved past them. Removing the navigate listener drops them too: without it a write is a navigation that loads a document. The router moves at once and the entries catch up at the landing, so a subscriber that reads `peekBack()`, `canGoBack()` or a visit count in that moment gets the history before the write, and no event says when it lands. A custom `NavigationBrowser` holds nothing: the mechanism lives in `createNavigationBrowser`. `tests/functional/return-keeps-redirect-2879.test.ts` owns the arcs.

**A traversal's rejections are the plugin's, a write's stay the browser's (#2877).** The browser marks `finished` of a navigation it starts as handled and leaves `committed` unmarked, and a call it refuses at once — an unknown key, a `state` it cannot clone — rejects both unmarked (measured on Chromium 153, Firefox 155 and WebKit 26.6). `createNavigationBrowser` takes the `committed` of its `traverseTo`, whose key comes from `entries()`. A write held for the traversal runs once the traversal commits and before it finishes, so its `finished` rejects with `AbortError` and `navigateerror` fires for it (measured on Chromium 153, Firefox 155 and WebKit 26.6). A write's `committed` rejects only for a write that did not happen — a navigate listener's `preventDefault()`, a call refused at once, or a `beforeunload` listener in a WebKit build that runs it for `navigation.navigate()` (wiki page, Edge Cases), among others — and it is the only signal of that the plugin gets, so the plugin leaves it. `MockNavigation` marks `finished` of a navigation it starts and leaves `committed` unmarked, as the browser does; `tests/functional/navigation-browser.test.ts` owns the cells.

An address with no route returns the same way and rejects too: the not-found page refused by `canDeactivate` (`CANNOT_DEACTIVATE`, or what the guard threw) and strict mode's `ROUTE_NOT_FOUND`. `tests/functional/refused-navigation-returns-2740.test.ts` owns the table of arcs, `tests/functional/superseded-navigation-2802.test.ts` the arcs a router navigation cancels; `tests/property/refused-navigation.properties.ts` holds the class.

**A route the router keeps refusing to enter turns Back away each time.** An entry whose route a `canActivate` guard closes for good — an authenticated page after logout — stays in history, and every Back onto it returns; the user steps past it from the browser's history menu.

**The handler runs no transition in a `precommitHandler`.** A transition run there commits before the browser does, so `router.subscribe` sees the previous URL after every navigation the browser starts and the router allows (measured on Chromium 153). A traversal without a user activation cannot take one, and Safari before 27.3 has none, so the return would stay anyway. IMPLEMENTATION_NOTES "URL Plugins: a Refused Navigation Returns to the Entry It Started From (#2740)" records the measurement. The precommit handler the plugin does pass only redirects a navigation to the router's URL — see "A navigation the router rewrites gets the browser's scroll (#2751)".

See #524 for why the "swallow silently" path was broken (URL committed, router state frozen, observable desync).

### Router-driven mutations re-enter the navigate handler (#518, #580)

`nav.navigate(...)` and `nav.traverseTo(...)` fire navigate events. Chromium delivers them synchronously inside the call; Safari 26.2 WKWebView delivers them on a subsequent task (#580 — render-loop in Tauri release on macOS 26.2). The handler must short-circuit events fired by the plugin's own writes regardless of delivery timing — otherwise it treats those events as user-initiated and re-issues `router.navigate(...)` in a loop.

Mechanism: `createNavigationBrowser` (`navigation-browser.ts`) tags every router-driven mutation with `info: PLUGIN_SYNC_INFO` — a stable string sentinel exported alongside it. The handler in `navigate-handler.ts` checks `event.info === PLUGIN_SYNC_INFO` at entry and intercepts with a noop handler. The bare `return` is not enough — per Navigation API spec, a same-origin `canIntercept` event left un-intercepted triggers Chromium's cross-document fallback (full reload). The noop intercept cancels the fallback without running router logic; state was already committed by the synchronous call site.

Why `info` rather than a synchronous flag: identity travels with the event, so the check is timing-independent — a flag raised around the call is already lowered by the time WKWebView delivers the event on a later task. `updateCurrentEntry` is **not** tagged: it dispatches `currententrychange`, not `navigate`, so there is no event to short-circuit.

Consumers supplying a custom `NavigationBrowser` must pass `PLUGIN_SYNC_INFO` as `info` in their `nav.navigate` / `nav.traverseTo` calls (the constant is exported from the package barrel) — otherwise the handler will treat plugin-driven events as user-initiated under any browser. The built-in factory path (`createNavigationBrowser` and `createNavigationFallbackBrowser`) does this automatically.

### Error Recovery

`withRecovery` in `navigate-handler.ts` takes the browser back to the entry the navigation started from on a non-`RouterError` exception, as a refusal does (see above). `begin` runs the call that starts the navigation and writes the line for one that throws before it (see "Promise-Based API").

### A navigation's record belongs to the transition it starts (#2753, #2754)

A record is the metadata `state.context.navigation` publishes and, for `traverseToLast`, the entry the browser traverses to. It is staged for the length of the router call that starts the navigation, and core announces the transition within that call. `#stage` stages it for the transition the reading's `navigate()` starts — the handler's call or `traverseToLast`'s; `#stageCommit` stages it for the not-found page it commits without a transition:

- `onTransitionStart` takes the transition's record and files it under `toState.context`; guards read the metadata there. Every navigation's state gets a `context` of its own, and a transition commits a state carrying the one its start hook received (`completeTransition` spreads it), so `onTransitionSuccess` finds the record that transition took and no other — whichever navigation superseded it, whichever unrelated call was refused, whichever events core did not deliver in between. A cancelled or refused transition's record is never looked up again, so the plugin has no cancel hook, and its error hook drops no record: it notes that the start has failed (see "Cross-document Activation Priming").
- A success the plugin heard no start for — a commit that starts no transition, `navigateToNotFound()` among others, or a transition whose start core did not deliver to it — takes the record `#stageCommit` holds, or the activation's. `onTransitionStart` never reads a commit's record, and core refuses a transition a `canDeactivate` guard starts inside `navigateToNotFound()` (#2786).
- A record no transition took is dropped when its call returns: core refused the navigation without starting one — at the facade, as `SAME_STATES`, on an aborted signal, on a router that has not started, or by `canDeactivate` in `navigateToNotFound()`, among others. A commit's record is dropped when its call returns either way. `#stage` and `#stageCommit` put back what the slot held, so a navigation nested in another's call — one the browser handles synchronously inside a hook or a guard — leaves the outer record in place.
- `onStart` drops a staged transition record: a router that starts during a staging call was restarted from code that call ran before its own transition started, and its start transition is not the call's. Core refuses such a restart from a router notification and from the logger's callback (#2778, #2786); the drop does not rely on it.
- The slot cannot tell a commit an app makes during the plugin's not-found call from the plugin's own; core refuses one from a `canDeactivate` guard that call consults (#2786). A `replace()` from a listener of that call's announcement is one: core announces its revalidation within the call, and its success takes the record (#3192).

**Refused by core: a navigation an app starts from inside a router notification.** That covers a listener and the abort handler of the navigation a call supersedes, and a `stop()` + `start()` restart there too: core throws `REENTRANT_NAVIGATION` (#2778). So does a navigation or a restart from the logger's callback, or from a `canDeactivate` guard `navigateToNotFound()` consults (#2786). A listener's `stop()` alone is allowed: the call's navigation ends, or never starts, and its record reaches no later navigation. The cells that try a restart from a listener or the logger's callback, or a navigation from that guard, pin the refusal and what the plugin publishes after it.

The activation record waits in a slot of its own for the router's first transition or commit, which uses it up. `#takesActivation` says whether that one publishes it (see "Cross-document Activation Priming").

`tests/functional/transition-record-2753-2754.test.ts` owns the tables: a navigation that supersedes a held `router.navigate()` or `traverseToLast()` ends as it ends alone, a refusal that cancels nothing leaves the transition in flight its record, no navigation takes a record staged for another, and the activation's record reaches the router's first transition or commit, or, once the start has failed before one, only the page of another `start()` or one that stays at the address (#3364).

### NavigationMeta Undefined in Guards During Programmatic Navigation

For programmatic navigation (`router.navigate()`), meta is written in `onTransitionSuccess`. Guards run before that, so `toState.context.navigation` is `undefined`. For browser-initiated navigation, meta is written in `onTransitionStart` — available in guards.

Exception — first transition after a cross-document load: the constructor stages a record from `navigation.activation.navigationType` for it, so guards on the very first transition do see `toState.context.navigation` (with `userInitiated: false`, `direction: "forward"` for `push` else `"unknown"`). After a start that failed before it began a transition, only those of another `start()`, or of a page that stays at the address, do (#3364). See "Cross-document Activation Priming" below.

### Cross-document Activation Priming (#531)

On F5, browser back/forward across the JS context boundary, or a fresh URL bar entry, the prior JS context is destroyed. The `navigate` event handler in `onStart` never sees the activation event. Without priming, `deriveNavigationType` falls through to `"replace"` for every initial transition — breaking scroll restoration on reload (#497) and any consumer branching on `state.context.navigation.navigationType`.

The plugin reads `navigation.activation.navigationType` ([Baseline 2026](https://html.spec.whatwg.org/multipage/nav-history-apis.html#dom-navigationactivation-navigationtype): Chrome 123+, Firefox 147+, Safari 26.2+) **once in the constructor** via `browser.getActivationType()` and stages a record from it for the router's first transition — or for its first commit, when `start()` lands on a URL no route matches. The first transition start or commit the plugin hears takes it, and keeps it if that transition then fails; under the address hold, the commit that moves the router to the state the address shows takes it (see "The address hold (#3234)"). A `traverseToLast()` refused before the router starts leaves the record where it is. The constructor stages it only when `router.getState()` and `router.getPreviousState()` are both `undefined`, so a plugin installed while the router holds a page, as its current state or its previous one, stages none. Later transitions derive their metadata with `deriveNavigationType`.

**A `start()` that fails before it begins a transition keeps the record for the address (#3364).** No route matches the address, a codec refuses it, or a start interceptor throws: the router runs, and shows no page. Another `start()` publishes the record. So does a first page that stays at the address: a not-found page, which writes no URL, or the state that the address shows, for an app that adds the routes of the address after the refusal. Any other first page, the one that a link opens for one, derives its type, and uses the record up: with it, `createScrollRestoration` would take the page to the position it was left at before the reload. `#isLoadPending` says that a start has begun and has not failed: its page needs no look at the address. `onStart` sets it and `onTransitionError` takes it away, so a plugin installed after the failure goes by the address as well. Under the address hold the record is gone: the failed start releases the hold, and the release drops it.

Limitations:

- `userInitiated` is always `false` — the browser does not expose whether F5 came from a key press or `location.reload()`.
- `direction` for `traverse` is `"unknown"` — direction-from-activation (`from.index` vs. `entry.index`) is a possible follow-up; the conservative `"unknown"` matches the issue's acceptance criteria #4.
- Browsers without `navigation.activation` (Chrome 102–122, custom `NavigationBrowser` mocks) get `getActivationType() === undefined` — the plugin falls back to the legacy `deriveNavigationType` path. Acceptable for the sub-2% Chromium tail.

### The address hold (#3234)

`holdAddress()` and `getLocation()` are router extensions the plugin shares
with `browser-plugin` and `hash-plugin` (the hold is `browser-env`'s
`createAddressHold`). A held commit —
the first after the call, and each later commit of that same state — writes
nothing to the entry, neither its URL nor its state; a commit of another state
ends the hold and writes as any commit does. A held commit also takes no
activation record: its `navigationType` is derived (`"replace"` for the
start). The transition or commit that moves the router to the state the
address shows — the step `completeHydration()` takes — publishes the record,
unless the browser started it with a record of its own, and the commit that
ends the hold takes it: a move a newer navigation supersedes leaves it to the
next. A navigation to another state takes its own record, as without the
hold, and its commit drops the load's; one the router refuses leaves it to
the step, a link, a Back or a `history.pushState()` the browser starts
included. A release of the hold drops the record (the hold's `onRelease`),
whether or not it held a commit: the step's refusal releases it, and so does a
start that fails, after which the navigation that commits derives its type.
A start refused before it begins a transition releases it too, so the next
`start()`, and a page that stays at the address, derive their type where
without the hold they take the record: the hold does not track whether a
transition began under it.
`address-hold-3234.test.ts` holds the cells.

### UNKNOWN_ROUTE: updateCurrentEntry, Not navigate

When `navigateToNotFound` is called, the plugin uses `browser.updateCurrentEntry()` (not `browser.navigate()`). The URL remains unchanged — only the entry state is updated.

### Same-URL guard in onTransitionSuccess (#580)

When the target URL of a transition is canonically equal to the browser's current URL — for example the initial transition into a route whose path already matches the bootstrap URL, or `router.navigate(name, params, search, { reload: true })` to the current state — the plugin writes router state via `browser.updateCurrentEntry({ state })` instead of `browser.navigate(url, { history: "replace" })`. Both leave a single history entry with the new state, but `updateCurrentEntry` does not fire a navigate event.

This avoids two problems:

- **Chromium**: a same-URL `nav.navigate({history:"replace"})` would still fire a navigate event the handler must short-circuit via `event.info === PLUGIN_SYNC_INFO`. `updateCurrentEntry` skips that round-trip.
- **Safari 26.2 WKWebView under custom protocols** (`tauri://`, `app://`): same-URL `nav.navigate({history:"replace"})` is treated as a **cross-document** navigation. The JS context is discarded, the bootstrap re-runs, the plugin re-issues the call, and the cycle becomes a render-loop the user perceives as flicker (#580). The guard bypasses the broken code path entirely.

Comparison is via `isSameHref(finalUrl, browser.currentEntry?.url)` (`href-utils.ts`) — both URLs are run through the `URL` constructor so `scheme://host` and `scheme://host/` (special-scheme trailing-slash canonicalisation) compare equal. When `currentEntry?.url` is null or malformed the guard returns `false` and the plugin falls back to the navigate path.

**Behavioural consequence**: a same-URL transition fires no navigate event. Observe state-only changes with `router.subscribe`; `state.context.navigation.navigationType` still reflects the logical type (`reload` / `replace`).

### A navigation the browser starts rewrites its own entry (#2744)

The browser commits an intercepted navigation's entry before the router runs. The router can land on another URL than the one the navigation was given — a `forwardTo` source, a trailing slash `trailingSlash: "never"` strips, a query `defaultSearch` adds, among others. In a browser with precommit handlers, a navigation that leaves the document is redirected to the router's URL before its commit (#2751, below); for any other navigation, and in a browser without them, two places give the entry the router's URL:

- **`onTransitionSuccess`**, when the URLs differ, picks push or replace with `shouldReplaceHistory`, as browser-plugin and hash-plugin do. Every transition the navigate handler starts for a matched URL carries `replace: true`, so the plugin rewrites the committed entry rather than pushing a second one. `navigationType` does not decide the write, and stays `"push"` for a push.
- **`withRecovery`**, on `SAME_STATES` — the router already shows that route — calls `syncUrlToRouterState` when the entry carries another path or query, as the History API plugins resync on `SAME_STATES`. An entry at the router's own path and query is not written: a fragment-only difference is the page's, and a same-URL replace is a cross-document navigation in WKWebView (#580). A navigation the browser has ended writes nothing: the write would abort the newer one.

Another fragment the browser brings to the page the router shows forces a transition (`bringsFragment`): the handler adds `force` and `hashChange`, as browser-plugin does on `popstate`. Without them the navigation would end in `SAME_STATES`, and `state.context.url.hash` would keep the old fragment. What it is compared with depends on the URL (#3354):

- **At the router's own path and query, the fragment of the entry the router stands on** (`record.fromUrl`). `event.hashChange` compares with the entry the browser leaves, so it is `false` for a link that leaves the URL of a navigation the router holds. It is `false` as well for a link to the page without its fragment, which would load the document, in Chromium and Firefox, and `true` in WebKit (measured on Chromium 159, Firefox 159 and WebKit 27.2). A fragment that differs from the entry's forces a transition even when it is the published one: another script has written its own meanwhile, and a page that scrolls by itself scrolls on that commit. Without it such a link moves nothing in Firefox, which scrolls to the first fragment alone in intercepted navigations (measured on Firefox 159). A custom `NavigationBrowser` with no current entry has no URL to compare with, and `event.hashChange` answers there.
- **At an alias of the route, the published fragment**, whoever writes the URL: the entry gets the router's (`/old#part` from `/users/list`).

A navigation to the fragment the entry has starts no transition, whoever has written that one: a link to the section in view, or the Back that closes a dialog over the fragment of a scroll-spy. browser-plugin compares with the published fragment, so such a Back starts a transition there, with its leave listeners, its announcement and its scroll. A write of another script on the router's own path and query — `history.replaceState(null, "", "#x")` — starts none and is not rewritten, as under browser-plugin; `writesHistory` tells one by what its event lacks (#3036, below).

`tests/helpers/rewrittenUrls.ts` holds the table of rewrites; `tests/functional/browser-push-rewritten-url-2744.test.ts` owns the arcs and fragments over it, `tests/functional/published-fragment-3354.test.ts` the fragments on the router's own URL; `tests/property/history-model.properties.ts` holds the push of a `forwardTo` source under random sequences.

### A navigation the router rewrites gets the browser's scroll (#2751)

The plugin's write of the router's URL after the transition is a navigation of its own: it aborts the browser's navigation — `navigateerror` with `AbortError`, `finished` rejects — and the browser skips the scroll it applies when a navigation finishes: to the top, to the fragment, or, for a traversal, to the position the entry held (measured on Chromium 153, Firefox 155 and WebKit 26.6). Two helpers in `navigate-handler.ts` keep that scroll:

- **`redirectBeforeCommit`** gives a navigation that leaves the document (`destination.sameDocument === false`: a link, a GET form, `navigation.navigate()`, `location.assign()` or `replace()`) a `precommitHandler` that redirects it to `buildEntryUrl(matchedState.path, normalizeHashInput(hash), base)`. `matchPath` has applied `forwardTo` and the defaults, and the transition commits that state; `buildEntryUrl` (`href-utils.ts`) is the builder `onTransitionSuccess` writes with, and the fragment is the one it publishes. So the write finds the entry at its own URL and takes the same-URL path (#580), and nothing aborts the navigation. A `redirect()` that throws is caught: a precommit handler that throws cancels the navigation outright. A router still starting gets no redirect: its start can settle in the microtask the redirect holds the commit — a start route's guard that navigates the browser and refuses — and the navigation would no longer supersede it: `start()` would reject with the refusal (measured on Chromium 153, Firefox 155 and WebKit 26.6) instead of resolving with the browser's page. MDN lists precommit handlers in Chrome 141, Firefox 147 and Safari 27.3; a browser without them ignores the option (measured on Chromium 139).
- **`scrollIfAborted`** covers the navigations a redirect does not reach: `history.pushState()` and `replaceState()` — with a precommit handler they return before the URL changes —, a traversal, which `redirect()` refuses, every navigation in a browser without precommit handlers, and one made while the router starts. When the transition has arrived — or `navigateToNotFound()` has — and the navigation's signal is aborted, by the plugin's write or by the app's as the router lands, it calls `event.scroll()`, which the browser honours on an aborted navigation. A navigation a newer one aborted before its handler ran gets none: the newer one owns the scroll. Nor does a traversal whose scroll the page restores, or a write that keeps the path and the query — see the next two sections.

A redirected navigation commits one microtask after the call that starts it, and its transition starts then; without the redirect both happen within the call (measured on Chromium 153, Firefox 155 and WebKit 26.6). In between it is a pending navigation, so a newer navigation or a download cancels it before its commit, and its entry never appears. A router navigation started in that window runs first; one an async guard still holds when the redirected navigation commits is superseded by it — `navigation.navigate("/old"); router.navigate("about")` ends on `/old`'s route, where it ended on `about`. The handler reads the navigation's metadata off the event, whose origin entry the commit replaces, and stages it for the router call it makes, so a router navigation in the window does not publish it — see "A navigation's record belongs to the transition it starts".

Under `history.scrollRestoration` `"auto"`, a traversal onto an entry whose URL the router rewrites gets its position back in Chromium only; Firefox and WebKit end at the top (measured on Firefox 155 and WebKit 26.6).

`event.scroll()` scrolls even when another listener intercepted the navigation with `scroll: "manual"`, which the event does not report, and a navigation scrolls once: that listener's own `event.scroll()` afterwards throws `InvalidStateError` (measured on Chromium 153, Firefox 155 and WebKit 26.6).

`MockNavigation` runs precommit handlers before the commit and commits at the URL a handler redirected to; `disablePrecommit()` makes it ignore them, and a traversal takes none — it cannot be cancelled. A `replace` keeps the entry's key and gives it a new id. `mock.scrolls` records each scroll the browser applies: after the handlers of a navigation nothing aborted and nobody set to `scroll: "manual"`, or on `event.scroll()`. `tests/functional/rewritten-url-scroll-2751.test.ts` owns the table, with precommit handlers and without; `tests/property/history-model.properties.ts` asserts one scroll per push the router takes, per `history.pushState()` that changes the path or the query, and per Back and Forward while the sequence's mode is `"auto"`.

### A traversal in a page that restores its own scroll gets none from the browser (#3036)

`history.scrollRestoration === "manual"` declares that the page restores a traversal's position: `createScrollRestoration` sets it in modes `"restore"` and `"top"` and leaves it alone in `"native"`. Chromium and Firefox scroll an intercepted traversal whatever the mode, and Chromium does so after the utility's own scroll, so Back in mode `"top"` ended where the page was left (measured on Chromium 153 and Firefox 157; WebKit 27.2 applies no scroll under `"manual"`).

`handleNavigateEvent` decides once, when the navigate event fires (`pageRestoresScroll`): a traversal under `"manual"` gets `scroll: "manual"` in the matched and the not-found intercepts, and `scrollIfAborted` is skipped for it. A mode the page sets later changes neither: the browser took the option at the event. A push and a replace keep the browser's scroll under either mode, unless they only write the history (next section), and the plugin intercepts no reload.

The mode read is the one of the entry the traversal leaves: the browser keeps a mode per entry, a push copies the current one, and `history.scrollRestoration` reads the current entry's alone — the History API applies the destination's. Where there is no `history` — a custom `NavigationBrowser` outside a document — the plugin reads the mode as not `"manual"`.

Under `"manual"` nothing but the page scrolls a traversal:

- An application that sets `"manual"` itself restores the position itself, as under browser-plugin and hash-plugin.
- A traversal the router answers with `SAME_STATES` commits nothing, so the utility does not run. Back from a history-backed modal — `history.pushState(state, "")` of the URL the router shows — stays where the page is, as under browser-plugin: the push itself gets no scroll (next section).
- An entry that `createScrollRestoration`'s `destroy()` leaves at `"manual"` — it resets the active entry only — gives a traversal from it no scroll in mode `"native"` either: in the example `scroll-restoration`, switched from `"restore"` to `"native"`, the second Back onto the list left at 3000 lands at 0 (measured on Chromium 153). browser-plugin restores no traversal onto such an entry either (measured on Chromium 153, Firefox 157 and WebKit 27.2).

An entry made before the utility ran — under `"native"`, before a switch to `"restore"` or `"top"` — still reads `"auto"`, so a traversal from it keeps the browser's scroll, which in Chromium lands after the utility's own (measured on Chromium 153). browser-plugin races the same way on a traversal onto such an entry: the utility writes once, and Chromium restores after it.

`tests/functional/manual-scroll-traversal-3036.test.ts` owns the table; `tests/property/history-model.properties.ts` switches the mode between random pushes, Backs and Forwards.

### A History API write that keeps the path and the query gets no scroll (#3036)

The History API scrolls no write, and the browser scrolls a navigation the plugin intercepts when it finishes: to the top, or to the fragment. `writesHistoryOnly` in `navigate-handler.ts` picks out `history.pushState()` and `replaceState()` that keep the path and the query of the entry they leave — the state of a history-backed modal, the fragment a scroll-spy writes: a push or a replace that stays in the document, is no fragment navigation (`hashChange` is `false`), comes from no link (`sourceElement` is `null`), and whose URL without the fragment `isSameHref` finds equal to the origin entry's. Such a write gets `scroll: "manual"` in the matched and the not-found intercepts, and `scrollIfAborted` is skipped for it. `getsBrowserScroll` joins this rule with `pageRestoresScroll`, both read when the navigate event fires.

The event shows a write by what it lacks: a write that changes the fragment alone reports `hashChange` as `false`, as any write does, and carries no `sourceElement` (measured on Chromium 153, Firefox 157 and WebKit 27.2). `userInitiated` does not tell a write: WebKit 27.2 reports it `true` for `history.pushState()` from a script.

- A link to the URL with the fragment it has differs from a write in `sourceElement` alone, and keeps the browser's scroll: Chromium 153 and WebKit 27.2 scroll it to the fragment, and Firefox 157 applies none to it, as without the rule.
- `location.href = location.href` or `navigation.navigate(location.href)` at a URL with a fragment differs from a write in nothing, and gets no scroll; browser-plugin scrolls it to the fragment (measured on Chromium 153, Firefox 157 and WebKit 27.2). An application that wants the fragment in view calls `element.scrollIntoView()`.
- A custom `NavigationBrowser` with no current entry leaves a write the browser's scroll: nothing tells the path and the query it leaves.

`MockNavigation` reports `hashChange: false` for `historyPushState()` and `historyReplaceState()`, as the browser does, and `clickLink(url, link)` reports `link` as the event's `sourceElement`. `tests/functional/history-write-scroll-3036.test.ts` owns the table; `tests/property/history-model.properties.ts` asserts no scroll for a `history.pushState()` that keeps the path and the query.

### The focus ends where browser-plugin leaves it (#3354)

When the handlers of an intercepted navigation finish, a rejection included, the browser resets the focus: to the first element with `autofocus`, or to the `<body>`. It does not when the intercept says `focusReset: "manual"`, when an element has got the focus since the navigation started, or when the navigation was aborted (measured on Chromium 159, Firefox 159 and WebKit 27.2). The History API resets none. Every navigation the handler takes goes through `intercept()` in `navigate-handler.ts`, which says `"manual"` for all but two kinds:

- **One after which the browser would move the focus by itself** (`movesFocus`). A link, a GET form, `location.assign()` and `replace()`, `navigation.navigate()` would load a document (`destination.sameDocument === false`), and a document starts with the focus where the reset puts it. A link to a fragment takes the focus to the element it scrolls to, and the reset gives way to that scroll; `hasTarget` looks the element up as the browser does. A fragment no element has moves none: the `#` of a link that is a button, among others.
- **A write that ends such a navigation before its reset**: a redirect of a guard, `replaceHistoryState()` or `history.replaceState()` as the page lands, the plugin's write of a URL the router rewrites where no precommit handler redirects. An aborted navigation gets no reset, so the write that ends it makes the reset, and passes it on when it is ended in turn. The abort raises the flag `RESET_SKIPPED` until the next microtask: `navigation.navigate()` and `history.pushState()` abort the running navigation and dispatch the event of the new one within the call, with no microtask between them. The flag stands on `globalThis` under a `Symbol.for` key: another router of the page can handle that event, one of a second bundle with a copy of the module of its own included, and the last `intercept()` that names the option decides.

The write makes the reset whatever has got the focus by then: a menu gives it back to its button as the page lands, as a `<dialog>` that closes does, and the `autofocus` field of that page would go without.

Both kinds leave the option out rather than say `"after-transition"`, which would override a `"manual"` that a listener of the app asked for before the plugin's.

A link that ends otherwise passes no reset on, and the page that stays keeps the focus: a download, a `window.stop()`, a listener of the app that cancels it, a Back while a guard holds it. Before the event of a traversal the browser runs the microtasks, so the flag has fallen.

**What ends elsewhere than under browser-plugin.**

- A link a guard refuses keeps the page, and the browser resets the focus on it.
- A page that focuses its heading and then writes its URL as it opens loses the heading to the reset when a plain link has opened it.
- `router.navigate()` while a guard still holds a link makes that link's reset: a field the user types into meanwhile loses the focus once.
- A guard that sends a link elsewhere by `router.traverseToLast()` ends it with a traversal: `autofocus` of the page it opens is the browser's own, and Firefox leaves the focus on the `<body>`.
- `location.href` or `navigation.navigate()` to the fragment the URL has looks like a write (#3036) and leaves the focus; browser-plugin moves it to the fragment.
- Firefox scrolls to the first fragment alone in intercepted navigations (measured without the plugin on Firefox 159), so a later link to a fragment ends on the `<body>`.
- A Back over an entry a plain link has made leaves the focus; browser-plugin loads a document there.
- The browser's scroll to a fragment takes the focus along, whatever `focusReset` says: after a Back or a Forward onto an entry with a fragment, and after another script's `history.pushState()` to a fragment of another page. Under `history.scrollRestoration` `"manual"`, where the plugin names both options, such a Back moves the focus in Firefox alone. browser-plugin leaves it after such a `pushState()`, and after such a Back to another page in Firefox and WebKit.

`MockNavigation` resets the focus as the browser does, in its own document, and a deferred traversal aborts the running navigation a microtask checkpoint before its event. `tests/functional/focus-reset-3354.test.ts` owns the table; `tests/property/focus-reset.properties.ts` holds the rule for random sequences of navigations that overlap.

### History Extensions Use URL Matching (Not entry.getState())

`peekBack`/`peekForward`/`hasVisited`/`getVisitedRoutes`/`getRouteVisitCount`/`canGoBackTo` and the `traverseToLast` lookup use URL matching to resolve `NavigationHistoryEntry` → `State`. They do NOT read `entry.getState()`. Reason: entries before plugin init have no state; entries may be stale after route reconfiguration; entries from other SPAs have foreign state.

An entry that cannot be read — a route's `decodeParams` throws on its URL, a `forwardTo` or an interceptor throws, an `encodeParams` cannot print what was read — is no route's to any of them: `peekBack` and `peekForward` answer `undefined` for it, and the others go on without it. Each reading of it writes one `warn`: `The history entry "<url>" cannot be read, so it is skipped`, with the error (#3017). So a helper called in a render writes it on every render. None of them has a `catch`: `PluginApi.readPath` hands the refusal back instead of throwing it. `tests/functional/unreadable-entry-3017.test.ts` owns the table.

### Explicit `replace: false` on first navigation → push

`router.navigate(name, params, undefined, { replace: false })` before any successful navigation creates a **push** entry (not replace): `shouldReplaceHistory` replaces a first navigation only when `replace !== false`. Omit `replace` (or set `true`) if you want replace-on-first behavior.

### replaceHistoryState hash semantics

`replaceHistoryState(name, params, search?, options?)` accepts a `search` query channel (position 3, RFC-4 M2 #1548) and an optional `{ hash }` field with the same tri-state semantics as `router.navigate` (undefined preserves, `""` clears, value sets). When omitted, current `browser.getHash()` is preserved — symmetric with `onTransitionSuccess`.

**Both halves of the call come from the resolved state (#1585).** `replaceHistoryState`
resolves the target through `buildNavigationState` and then uses that state
VERBATIM — as the entry's state record AND, through its `path`, as the input to
`buildUrl`. Building the URL from the caller's raw arguments instead reaches a
plain `buildPath` — no `forwardTo` resolution, no `forwardState` seam — so the pair
disagrees about the very keys the seam contributes: a `persistent-params`
injection lands in the record and not in the URL beside it, and a forwarding
route writes the source name in the URL and the target in the record. The shared
factory does not re-make the state through `api.makeState` — the resolved state
already carries the path, so a rebuild would be redundant work per history record.

### traverseToLast skips the page the router shows and commits the entry's state (#3048, #3051)

`traverseToLast(routeName)` goes to the last entry matching `routeName` that is not the page the router shows. `findLastEntryForRoute` skips the current entry by its key, and every entry of that page: `printedPagePath` reads `router.getState()?.path` as an entry's URL is read — `readPath`, then `printedPath` (`buildPathResolved`) — and an entry is of the page when its state prints the same path. So the page with another fragment, the same URL visited earlier and, under the default `trailingSlash: "preserve"`, the same page with or without a trailing slash are skipped. A page that cannot be read so keeps its own path: one no route matches, or one a route's codec refuses to read or to print. With no other entry of the route the call rejects with `No history entry for route "<name>"`. `tests/functional/traverse-to-last-page-path-3048.test.ts` owns the tables; `tests/property/history-model.properties.ts` asserts the lookup and the call under random sequences.

It commits the state the entry's URL matches — `navigate()` of the reading the lookup made, the state the navigate handler commits for a Back onto that entry. `state.path` is the matched path: it keeps the entry's query (#1586) and the trailing slash `trailingSlash: "preserve"` keeps, which a navigation rebuilding the path from the route drops. The query reaches `matchedState` because `extractPathFromAbsoluteUrl`, which `findLastEntryForRoute` and `entryToState` call, keeps `url.search` before matching (#449), so an assertion stopping at `matchedState` proves nothing about the commit. `tests/functional/traverse-to-last-entry-path-3051.test.ts` owns the entry paths.

**A key that matching adds is in the router's path and not in the address bar.** A parameter `persistent-params-plugin` persists and the entry's URL lacks: `matchPath` adds it, so `state.path` carries it while the entry keeps its URL. A Back onto that entry rewrites the entry — `onTransitionSuccess` writes the router's URL (#2744) — and `traverseToLast` traverses and writes nothing.

## Navigation Metadata via State Context

The plugin claims **two** namespaces on `state.context`:

- `state.context.navigation` — `NavigationMeta` (this plugin only)
- `state.context.url` — `UrlContext = { hash, hashChanged }` (shared with `@real-router/browser-plugin`; mutually exclusive with `@real-router/hash-plugin`)

### Navigation Metadata

Navigation metadata is accessible via `state.context.navigation` (claim-based API):

```typescript
// In subscribe callbacks — the payload is { route, previousRoute }
router.subscribe(({ route }) => {
  const meta = route.context.navigation;
  console.log(meta?.navigationType); // "push" | "replace" | "traverse" | "reload"
  console.log(meta?.direction); // "forward" | "back" | "unknown"
  console.log(meta?.userInitiated); // true if user clicked back/forward/link
  console.log(meta?.sourceElement); // Element | null
  console.log(meta?.info); // data passed via navigation.navigate({ info })
});

// In guards (browser-initiated navigation)
// Available on toState.context.navigation — written in onTransitionStart
```

Meta is frozen via `Object.freeze()` for subscriber mutation protection.

### NavigationMeta type

| Field            | Type                                            | Description                                               |
| ---------------- | ----------------------------------------------- | --------------------------------------------------------- |
| `navigationType` | `"push" \| "replace" \| "traverse" \| "reload"` | Type of navigation                                        |
| `userInitiated`  | `boolean`                                       | Whether the user clicked back/forward/link                |
| `direction`      | `"forward" \| "back" \| "unknown"`              | Direction in the history stack                            |
| `sourceElement`  | `Element \| null`                               | DOM element that initiated the navigation                 |
| `info`           | `unknown`                                       | Ephemeral data passed via `navigation.navigate({ info })` |

### Claim-based API internals

The plugin claims the `"navigation"` namespace via `api.claimContextNamespace("navigation")`:

- `claim.write(state, meta)` — attaches `NavigationMeta` to `state.context.navigation`; the committed state's is frozen
- `claim.release()` — called in `teardown` to release the namespace

### Core vs Plugin signals — `state.transition` vs `state.context.navigation.navigationType`

`state.transition.{replace, reload, redirected}` (core, portable) and `state.context.navigation.navigationType` (this plugin, browser-specific) **complement** each other. They measure different things from different sources, so they coexist — neither deprecates the other.

| Layer  | Field                                            | Source                                                                                                                                                                                                | Availability                                |
| ------ | ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Core   | `state.transition.{replace, reload, redirected}` | `NavigationOptions` passed to `router.navigate(...)` (`replace` — and only `replace` — is also auto-modified, by `substituteForcedReplace` / `navigateToNotFound`; `redirected` is never set by core) | Always, under any URL plugin (or no plugin) |
| Plugin | `state.context.navigation.navigationType`        | Platform Navigation API event (`event.navigationType`) or History-stack derivation — how the **browser** classified the navigation                                                                    | Only under `@real-router/navigation-plugin` |

Semantic coverage at a glance:

| Question                                | Core portable signal                                                  | Plugin signal (this plugin only)                         |
| --------------------------------------- | --------------------------------------------------------------------- | -------------------------------------------------------- |
| Was this a replace transition?          | `state.transition.replace === true`                                   | `state.context.navigation.navigationType === "replace"`  |
| Was this a reload transition?           | `state.transition.reload === true`                                    | `state.context.navigation.navigationType === "reload"`   |
| Was this a redirect transition?         | **Not answerable** — `redirected` is only ever what the caller passed | (no plugin signal — core-level concept)                  |
| Was this a traverse (browser back/fwd)? | **Not covered** — traverse has no `opts.replace`/`reload`             | `state.context.navigation.navigationType === "traverse"` |
| Was this a push?                        | By elimination — none of the above flags                              | `state.context.navigation.navigationType === "push"`     |

Rule of thumb: read `transition.replace` (and `reload`/`redirected`) when you want to know **what the caller asked for** (or, for `replace` alone, what core auto-modified) — portable across URL plugins. Read `state.context.navigation.navigationType` when you need to know **how the Navigation API classified** the transition, including browser-driven `traverse`/`reload` events that don't flow through `router.navigate` options. The two can disagree: the page a `<Link>` opens after a failed `start()` has `navigationType: "replace"`, for it takes the entry of the refused address, and no `transition.replace`. So has a navigation with no options from an index route to its parent at the same address, or back (#3320).

Concrete consumer of both: `shared/dom-utils/scroll-restore.ts` reads `route.transition.reload || nav?.navigationType === "reload"`. The core arm covers programmatic reload (`router.navigate({reload:true})`); the plugin arm covers F5/cross-document via the [Cross-document Activation Priming](#cross-document-activation-priming-531) flow (`getActivationType()` primes `nav.navigationType === "reload"` while leaving `opts.reload` undefined on the initial transition). Dropping either side silently regresses one of the cases.

## State in NavigationHistoryEntry

```typescript
entry.getState() = {
  name: "users.view",
  params: { id: "123" },
  search: { tab: "posts" },
  path: "/users/123?tab=posts",
};
```

Note: the buffered state carries a dedicated `search` (query) channel alongside
path-only `params` (#1548) — `search` is a frozen `{}` when the route has no
query.

Note: no `meta` field (unlike browser-plugin's `history.state`). Navigation metadata lives on `state.context.navigation`, not in browser history state.

## Module Structure

```
src/
├── plugin.ts              — NavigationPlugin class (claim-based context API, wires NavigationBrowser with URL logic)
├── factory.ts             — navigationPluginFactory (validation, browser creation, instance creation)
├── types.ts               — Types (NavigationPluginOptions, NavigationBrowser, NavigationMeta, NavigationDirection, NavigationSharedState)
├── history-extensions.ts  — Navigation API history extensions (peekBack, peekForward, hasVisited, etc.)
├── navigate-handler.ts    — Navigate event handler (createNavigateHandler, withRecovery); checks `event.info === PLUGIN_SYNC_INFO` to short-circuit plugin-originated events
├── navigation-browser.ts  — NavigationBrowser implementation (createNavigationBrowser wraps globalThis.navigation, tags every router-driven mutation with `info: PLUGIN_SYNC_INFO`); exports PLUGIN_SYNC_INFO sentinel
├── href-utils.ts          — buildEntryUrl(path, hash, base), the URL onTransitionSuccess, a recovery and the precommit redirect use (#2751); isSameHref(target, currentHref), the same-URL guard's comparison (#580)
├── ssr-fallback.ts        — createNavigationFallbackBrowser (no-op fallback for SSR)
├── validation.ts          — Options validation (delegates to createOptionsValidator from browser-env)
├── constants.ts           — Constants (defaultOptions = sharedUrlPluginDefaults from browser-env, source, LOGGER_CONTEXT)
├── index.ts               — Public exports + module augmentation (@real-router/core/types for StateContext, @real-router/core for Router)
└── browser-env/           — Symlink to shared/browser-env (extractPath, buildUrl, urlToPath, shouldReplaceHistory, normalizeBase, createStartInterceptor, createReplaceHistoryState, etc.)
```

### Key dependency: `browser-env` (partial reuse)

navigation-plugin reuses URL and environment utilities from `shared/browser-env/` (symlinked as `src/browser-env`):

- `normalizeBase` — base path normalization in factory
- `createHeldWrites` — the writes that wait for a traversal in `navigation-browser.ts`
- `safelyEncodePath` — path encoding in `navigation-browser.ts`
- `safeParseUrl` — URL parsing (used internally by `urlToPath` in browser-env)
- `ownUrlToPath` — the router's `urlToPath`
- `shouldReplaceHistory` — push vs replace decision in `plugin.ts`
- `isBrowserEnvironment` — environment detection in factory
- `createWarnOnce` — SSR warning in `ssr-fallback.ts`
- `createOptionsValidator` — options validation
- `createStartInterceptor` — `router.start()` path injection (shared across browser-plugin/hash-plugin/navigation-plugin via the structural `LocationSource` type)
- `createReplaceHistoryState` — `router.replaceHistoryState(...)` extension (shared via the structural `ReplaceStateBrowser` type — works with both `Browser` and `NavigationBrowser`)
- `createAddressHold` — the `holdAddress()` extension, the verdict `onTransitionSuccess` asks and the one `onTransitionStart` peeks at before it hands out the activation record (#3234)

Unlike browser-plugin, navigation-plugin does **not** use `createSafeBrowser`, `createPopstateHandler`, `createPopstateLifecycle`, `updateBrowserState`, or `isStateStrict` from browser-env — those are History API specific.

## Router Extensions

Plugin uses `api.extendRouter()` to register all extensions. The returned unsubscribe function is called in `teardown`. Navigation metadata is delivered via `state.context.navigation` (claim-based API), not via a router extension.

### Compatible extensions (same as browser-plugin)

| Method                                                             | Returns              | Description                                                                                                                                                                                                  |
| ------------------------------------------------------------------ | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `buildUrl(name, params?, search?, options?: { hash? })`            | `string`             | Build full URL with base path. Query channel at position 3, options at position 4 (#1548). Optional `hash` (decoded, no leading `#`) is encoded via `encodeURI(s).replace(/#/g, "%23")` and appended. |
| `matchUrl(url)`                                                    | `State \| undefined` | Parse URL to router state                                                                                                                                                                                    |
| `urlToPath(url)`                                                   | `string \| undefined` | The router path a link of this application names, `undefined` for a URL of another origin or outside `base`. Looks up no route and calls no callback of one, so it never throws (#3017) |
| `getLocation()`                                                    | `string`             | The router path of the address the browser shows — what `start()` starts from without a path (#3234) |
| `holdAddress()`                                                    | `() => void`         | Holds the address until the returned function runs or the router commits another state — see "The address hold" (#3234) |
| `replaceHistoryState(name, params?, search?, options?: { hash? })` | `void`               | Update browser URL without triggering navigation. Tri-state `hash`: `undefined` preserves, `""` clears, value sets.                                                                                          |

### Exclusive extensions (Navigation API only)

| Method                          | Returns              | Description                                    |
| ------------------------------- | -------------------- | ---------------------------------------------- |
| `peekBack()`                    | `State \| undefined` | State of the previous history entry            |
| `peekForward()`                 | `State \| undefined` | State of the next history entry                |
| `hasVisited(routeName)`         | `boolean`            | Whether any history entry matches the route    |
| `getVisitedRoutes()`            | `string[]`           | Unique route names across all history entries  |
| `getRouteVisitCount(routeName)` | `number`             | How many history entries match the route       |
| `traverseToLast(routeName)`     | `Promise<State>`     | Navigate to the last history entry for a route |
| `canGoBack()`                   | `boolean`            | Whether there's a previous history entry       |
| `canGoForward()`                | `boolean`            | Whether there's a next history entry           |
| `canGoBackTo(routeName)`        | `boolean`            | Whether any previous entry matches the route   |
