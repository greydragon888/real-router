# @real-router/preact — Invariants

Invariants verified by property-based tests in `tests/property/`.

## areLinkPropsEqual (Link memo comparator)

File: `tests/property/link.properties.ts`. Each comparison is asked in both directions.

| # | Invariant | Why it must hold |
|---|-----------|-----------------|
| 1 | **Same values, same content** — props are equal when each holds the same value (`Object.is`) and each content prop (`routeParams`, `routeSearch`, `to`, `routeOptions`, `dangerouslySetInnerHTML`) an object with the same content, in any order | A parent that writes its objects inline must not render every link |
| 2 | **Another value** of any other prop makes them unequal, whether or not the link knows the prop | The link hands the props it does not know to its `<a>`, which would keep the old attribute or run the old handler |
| 3 | **A prop that comes or goes** makes them unequal, whatever its value | The `<a>` must get the attribute, or lose it |
| 4 | **One undefined prop in the place of another** makes them unequal | The same number of props does not mean the same props |
| 5 | **Content props, one level deep** — equal to a new object with the same content; unequal when a value inside is another one, when the prop is `undefined`, or when an object inside is a new one | Locks the documented "no deep compare" gotcha (CLAUDE.md, "Object Params and Memoization") |
| 6 | **Identity in the other props** — an object in any other prop equals itself alone | A function has no keys of its own, so by content a new handler can pass for the old one |
| 7 | **The link is its `<a>`** — after the first render, and after one that changes one prop or two, the `<a>` of a `<Link>` has the attributes, the html and the `onMouseOver` of the `<a>` that the page would write itself | What the comparator is for: a skipped render must not show |

## isSegmentMatch (RouteView helper)

File: `tests/property/routeView.properties.ts`

| # | Invariant | Why it must hold |
|---|-----------|-----------------|
| 1 | **Exact self-match** — `isSegmentMatch(name, name, true) === true` | A route must always match itself in exact mode |
| 2 | **Exact mismatch** — `isSegmentMatch(a, b, true) === false` when `a !== b` | Exact mode must reject different names |
| 3 | **Parent prefix matches child** — `isSegmentMatch("parent.child", "parent", false) === true` | Non-exact mode must recognize ancestor relationships |
| 4 | **Child does not match parent** — `isSegmentMatch("parent", "parent.child", false) === false` | A parent route name cannot start with a child's longer name |
| 5 | **Shared prefix without segment boundary does not match** — `isSegmentMatch("usersAdmin", "users", false) === false` | Prefix match requires a segment boundary (`.`), not raw string startsWith |
| 6 | **Empty `fullSegmentName` always returns false** — early return guard | Empty-segment match is undefined behaviour; the guard protects callers from ambiguous results |
| 7 | **Extended ASCII alphabet** (digits, `_`, `-`, mixed case) preserves Inv 1, 3, 5 | route-utils' `SAFE_SEGMENT_PATTERN` (`/^[\w.-]+$/`) accepts the full ASCII surface; real routes use `users-list`, `posts_2024` — invariants must hold beyond the default lowercase alpha-only generator |
| 8 | **Wide-depth route names** (1–6 segments) preserve Inv 1, 3 | Deeply nested names exercise the regex-construction path of `startsWithSegment` (escape + dotOrEnd) at depths the default 1–4-segment generator misses |
| 9 | **Strict monotonicity** — `isSegmentMatch(a, b, true) === true` ⇒ `isSegmentMatch(a, b, false) === true` | Exact match is a specialisation of non-exact (a route that matches `name === segment` always satisfies `startsWithSegment(name, segment)`). A regression that broke this would mean a route exactly matches a segment but is rejected by the prefix check — impossible by the segment-boundary regex construction; the invariant locks the relationship |

## shallowEqual (DOM-utils comparator for the content props of a link)

File: `tests/property/shallowEqual.properties.ts`

| # | Invariant | Why it must hold |
|---|-----------|-----------------|
| 1 | **Reflexivity** — `shallowEqual(o, o) === true` (Object.is fast-path) | Same-reference comparisons must short-circuit without iterating keys |
| 2 | **Symmetry** — `shallowEqual(a, b) === shallowEqual(b, a)` | Memo verdict must not depend on which side is iterated |
| 3 | **NaN-aware (Object.is, not `===`)** — `NaN === NaN` records compare equal; `+0` vs `-0` records compare unequal | `Object.is` semantics are documented in CLAUDE.md, "Object Params and Memoization"; strict equality would invert both cases |
| 4 | **Nullable short-circuit** — `(undefined, record)` and `(record, undefined)` both `false`; `(undefined, undefined)` `true` | Guards against NPE in the iteration loop and preserves Object.is fast-path on both-nil |
| 5 | **Key-count short-circuit** — different `Object.keys.length` → immediate `false` | Perf invariant; also rejects supersets without per-key iteration |
| 6 | **Key-order insensitivity** — `{a:1, b:2}` ≡ `{b:2, a:1}` | Documented public contract (CLAUDE.md, "Object Params and Memoization"); iteration uses one side's keys with lookups in the other |
| 7 | **Symbol values (Object.is by reference)** — same Symbol ref → `true`; distinct Symbol refs → `false` | Symbols are identity-only; `===` and `Object.is` agree on them, but coverage must explicitly exercise the path |
| 8 | **Date values (Object.is by reference, not by epoch)** — same Date ref → `true`; distinct Date with identical `valueOf()` → `false` | Locks the no-value-equality contract for objects passed as params; consumers stabilize Date refs themselves if they want memo reuse |
| 9 | **Nested objects compared by reference (no deep compare)** — structurally-identical nested objects with distinct refs → `false`; shared nested ref → `true` | Documented gotcha (CLAUDE.md "Object Params and Memoization"); a deep-compare regression would silently change Link re-render behaviour |
| 10 | **Explicit-undefined value counts as a present key** — `shallowEqual({a:1, b:undefined}, {a:1}) === false` (symmetric) | `Object.keys` includes own-properties whose value is `undefined`, so the length short-circuit fires. A "fix" that filtered undefined values would break the contract on consumers who toggle an optional field between absent and explicitly-`undefined` (e.g. controlled vs. uncontrolled form binding) |
| 11 | **Prototype-pollution lock — inherited keys do not count as own** — `shallowEqual(Object.create({shared:1}), {own:1, shared:1}) === false` | Implementation looks each `prev` key up in the list of the own keys of `next`. A regression to plain `key in next` would accept inherited properties; the generator alphabet (`[a-z]{1,4}`) never exercises this path, so the lock is a reified example covering the prototype chain |

## buildActiveClassName (DOM-utils CSS-class composer)

File: `tests/property/linkUtils.properties.ts`

| # | Invariant | Why it must hold |
|---|-----------|-----------------|
| 1 | **No double spaces** — when `isActive=true`, result never contains `"  "` | Regression lock for a bug where active concat produced `"base  active"`; whitespace-padded base strings must collapse to single-space joins |
| 2 | **Active token present** — when `isActive=true` with non-empty `activeClassName`, the result contains the active token | The whole purpose of the helper — active state must be reflected in CSS |
| 3 | **Active token never added twice** — a single-token `activeClassName` is added once when absent from `base`; a `base` that already holds it keeps its own count (§5.4) | Prevents accidental `class="active active"` when `activeClassName` already exists in `base` |
| 4 | **Base preserved when inactive** — `isActive=false` returns `baseClassName` verbatim | The helper must be a no-op for inactive Links — preserves consumer-supplied class string exactly |
| 5 | **Whitespace-only `activeClassName` falls back to base verbatim** — `??`, not `?:` | Empty-string `base` is preserved verbatim and not coerced to `undefined` |
| 6 | **Strict idempotency** — `f(true, a, f(true, a, base)) === f(true, a, base)` | The first apply normalizes whitespace; the second over the normalized output reproduces the exact same string (not just the same token set) — catches token reordering or re-padding regressions |
| Behaviour lock | Dedup applies to the active token only, NOT to pre-existing duplicates in `base` | The helper uses `Set` for membership but pushes onto the original `baseTokens` array; locking this behaviour prevents a silent contract change during refactoring |

> **`parseTokens` (private helper) contract.** `parseTokens(s)` uses `/\S+/g`,
> so empty / whitespace-only input produces zero tokens, and tabs / newlines /
> CR collapse to single-space joins. The contract is locked through
> `buildActiveClassName` ("parseTokens — contract locks" describe block in
> `linkUtils.properties.ts`): a regression to `/[^ ]+/g` would leave `\t`/`\n`
> as tokens and surface as a meaningful failure rather than a generic Inv 1
> hit on double-space output.

## buildHref (DOM-utils href builder)

File: `tests/property/linkUtils.properties.ts`

| # | Invariant | Why it must hold |
|---|-----------|-----------------|
| 1 | **`buildUrl=()=>undefined` falls back to the RESOLVING door** | Memory-plugin and console UIs have no `buildUrl`; the helper must still produce an href, and it comes from `forwardState` + `buildPathResolved` so `forwardTo` resolves without the commit-time diagnostic (#2250 / #2248) |
| 2 | **Prefers `buildUrl` when it returns a string** | Browser/Navigation/Hash plugins own URL encoding; their result must win over the core fallback |
| 3 | **A throw → `undefined` and one `console.error`** — "Route … is not defined" for a route the table lacks, "The href of route … could not be built" with the error for any other | Render-time recovery: neither a bad `routeName` nor a callback that throws may crash the tree; `<a>` renders without `href`, and the line says which of the two it was |
| 4 | **Hash encoding (RFC 3986 + `%23` for `#`)** — the no-URL-plugin fallback path appends `#${encodeURI(stripped).replaceAll("#", "%23")}`; `#` must not appear in the fragment portion | #532; guards against a future refactor swapping in a less strict encoder |
| 5 | **Leading `#` is stripped** — `<Link hash="#x">` and `<Link hash="x">` produce identical href | The leading `#` is a consumer convenience, not part of the fragment |
| 6 | **`buildUrl` receives `options=undefined` (no-hash) or `{ hash: <stripped> }` (with-hash)** — never `{ hash: undefined }` | Plugins distinguish "no hash intent" (`options === undefined`) from "explicit empty fragment" (`{ hash: "" }`); the helper must preserve that distinction |

## RouteView pipeline (`collectElements` + `buildRenderList` + `appendFallback`)

File: `tests/property/routeView.pipeline.properties.ts`

| # | Invariant | Why it must hold |
|---|-----------|-----------------|
| 1 | **`collectElements` preserves source order** — `result[i].type === input[i].type` | RouteView relies on insertion order to derive first-match-wins; a reorder would change which Match activates first |
| 2 | **`collectElements` result is flat** — contains only `Match`/`Self`/`NotFound`, never `Fragment` / arrays / DOM elements | Pipeline assumes flat input; a leaked Fragment would crash `processMatch` on a missing `segment` prop |
| 3 | **`buildRenderList` is deterministic** — two calls with same `(elements, routeName, nodeName)` produce structurally equal `{ rendered, activeMatchFound }` | Pure function contract; a stray Date/Math.random would surface here and silently break SSR/CSR parity |
| 4 | **First-match wins** — N copies of `<Match segment=X>` with `routeName=X` → exactly one render entry; first Match suppresses any later one that would also match | `processMatch.alreadyActive` is the only guard against double-activation; a regression renders all matching segments simultaneously |
| 5 | **First `<Self>` wins** — N copies of `<Self>` with `routeName === nodeName` → exactly one Self render under key `__route-view-self__` | Symmetric with first-Match; `recordFallback` short-circuits on `slots.selfFound` |
| 6 | **NotFound ahead of Self** — `<Self>+<NotFound>` with `routeName === nodeName` → only NotFound appears on `UNKNOWN_ROUTE` and only Self on any other node, regardless of source order (§6 Inv 8) | The `nodeName` of a view that follows the route is `UNKNOWN_ROUTE` on a 404; `appendFallback` asks for the 404 first, or the index page would stand at an unknown URL |
| 7 | **Active Match suppresses fallbacks** — any activating Match suppresses both Self and NotFound | `appendFallback` is gated by `!activeMatchFound`; without this, a user-route Match could co-render with a NotFound and produce duplicate content |
| 8 | **NotFound only on `UNKNOWN_ROUTE`** — non-UNKNOWN_ROUTE + no Match → NotFound NOT rendered; UNKNOWN_ROUTE + no Match → NotFound rendered under key `__route-view-not-found__` | Locks the fallback semantic: NotFound is not a generic "no Match" catch-all, it is route-name-specific |

## navigateWithHash (DOM-utils click handler for `<Link hash>`, #532)

File: `tests/property/navigateWithHash.properties.ts`

These properties drive a structural double: its own `isActiveRoute` decides, and `getPluginApi` refuses it, so the helper's second arm never runs here. On a real router, a link core refuses because it prints the committed path with other values — `[]`, `null` under `nullFormat: "hidden"` — gets the page re-committed with the bypass (#3040); `packages/react/tests/property/dom-utils/navigateWithHash-same-page.properties.ts` holds that arm, and `shared/dom-utils/CLAUDE.md` names its exceptions.

| # | Invariant | Why it must hold |
|---|-----------|-----------------|
| 1 | **Same route + same hash → no auto `force`/`hashChange`** | Adding flags would force an extra transition where core's `SAME_STATES` would correctly reject |
| 2 | **Same route + different hash → `force: true, hashChange: true`** | Hash-only navigation would otherwise silently no-op against `SAME_STATES`; subscribers disambiguate via `state.context.url.hashChanged` |
| 3 | **Different route → no auto-bypass** even if hash differs | `force`/`hashChange` are exclusively the same-route hash-change signal |
| 4 | **`opts.hash` propagation** — `undefined` → key absent; defined → forwarded verbatim | Plugins distinguish "preserve current hash" from "explicit hash value" |
| 5 | **No current state → pass-through** (no `force` logic) | Initial navigation has no current state to compare against — the auto-bypass branch must short-circuit |
| 6 | **Same route + `hash === undefined` → preserve current hash, no force** | `hash ?? currentHash` makes `newHash === currentHash`, so the `currentHash !== newHash` branch never fires; passing `undefined` is the documented "don't change the fragment" signal and must not trigger the bypass flags |

## shouldNavigate (DOM-utils click-gate)

File: `tests/property/shouldNavigate.properties.ts`

`shouldNavigate(evt)` decides whether a `<Link>` click should call
`preventDefault()` and route programmatically vs. let the browser follow the
href natively (new-tab middle-click, modifier-click, secondary-click). The
decision matrix is `evt.button === 0 && !meta && !alt && !ctrl && !shift`.

| # | Invariant | Why it must hold |
|---|-----------|-----------------|
| 1 | **`button !== 0` always returns `false`** for every modifier combination | Middle-click (button=1) opens a new tab; right-click (button=2) shows the context menu. A regression that returned `true` here would hijack both UX gestures |
| 2 | **Any modifier set on `button=0` returns `false`** — result equals `(button === 0 && no modifiers set)` | meta/ctrl-click opens a new tab, shift-click opens a new window, alt-click triggers download in some browsers. None should route programmatically — those are browser-native gestures the consumer expects to keep working |
| 3 | **Plain primary click (`button=0`, no modifiers) → `true`** | The default-navigate path must always succeed; otherwise no Link in the app would respond to a plain click |
| 4 | **Totality** — never throws on any `(button, modifiers)` input | Called inside every adapter's click handler; a runtime throw surfaces as an unhandled error in the consumer's app |
| 5 | **Purity** — same input yields same output across calls | No hidden state; a memoization regression keyed on event identity could flake on re-fired synthetic events |

## applyLinkA11y (DOM-utils a11y helper)

File: `tests/property/applyLinkA11y.properties.ts`

`applyLinkA11y(el)` adds `role="link"` + `tabindex="0"` to non-anchor /
non-button elements that act as Links (e.g. `<div>`, `<span>`). Frozen API in
`shared/dom-utils/`; consumed by every framework adapter's `Link` /
directive. (Preact's `Link.tsx` currently renders `<a>` natively so does not
call the helper, but the function must still hold its contract for other
adapters and for consumers who build their own custom Link surface.)

| # | Invariant | Why it must hold |
|---|-----------|-----------------|
| 1 | **Idempotency** — calling twice yields the same attribute state on the element | Re-mounts and parent re-renders must not duplicate or thrash attributes; a regression that dropped the `!element.hasAttribute(...)` guard would surface as attribute writes on every effect re-run |
| 2 | **Pre-existing `role` / `tabindex` is preserved** — values set by the consumer (including empty string) are never overwritten | Consumers may declare `role="menuitem"` / `tabindex="-1"` on the wrapper. Uses `hasAttribute` (not `getAttribute`), so any present value counts as "consumer-owned" |
| 3 | **Anchor / button are no-op** — `<a>` and `<button>` never gain `role` or `tabindex` | `<a>` is natively focusable and announces as a link; adding `role="link"` causes screen readers to double-announce. `<button>` is similarly self-describing — `instanceof HTMLAnchorElement` / `HTMLButtonElement` short-circuits both |
| 4 | **Generic element gains `role="link"` + `tabindex="0"`** when neither attribute pre-exists | Canonical WAI-ARIA recipe for non-anchor link surfaces; the positive contract that justifies the helper's existence |

## keyOf (scroll-restore storage key)

File: `tests/property/scrollRestoreKey.properties.ts`

A helper in `shared/dom-utils/scroll-restore.ts`, exported for testing and
imported by that file directly — **not replicated**. The replica this suite
carried drifted the moment the key changed and stayed green, which is why the
import is the invariant that guards the rest.

`keyOf(state)` derives the `sessionStorage` bucket for saved scroll positions,
and it names a LOCATION: it reads `state.path` (#1923).

| # | Invariant | Why it must hold |
|---|-----------|-----------------|
| 1 | **Determinism** — `keyOf(state) === keyOf(state)` across calls | scroll-restore calls `keyOf` at save time (subscribeLeave) and load time (mount restore). Drift between the two would cause silent UX loss — back-button never finds the saved position |
| 2 | **The key IS the printed path** — `keyOf(state) === state.path` | Any transformation makes this a second place that has to know how a value prints, and the two directions disagree: a `<Link>` hands `"2"`, the URL parses `2`. One location, two buckets, and `?? 0` cannot tell "nothing saved" from "saved at the top" |
| 3 | **Location-injectivity** — different `path` → different key | Otherwise navigating `/users` (scrolled) → `/posts` → back-to-`/users` could restore the wrong position. The converse is the deliberate trade: two states printing one URL share one bucket |

## encodeFragmentInline (private hash encoder)

File: `tests/property/encodeFragmentInline.properties.ts`

Private 1-line helper in `shared/dom-utils/link-utils.ts`:
`encodeURI(decoded).replaceAll("#", "%23")`. Used by `buildHref`'s fallback
path (when no `buildUrl` plugin is installed) to encode the fragment portion
of the rendered href. Covered indirectly by `buildHref` Inv 4; this section
locks the modular contract so regressions surface with a meaningful failure.

| # | Invariant | Why it must hold |
|---|-----------|-----------------|
| 1 | **No literal `#` in output** — for any input (ASCII or full-Unicode), every `#` becomes `%23` | `encodeURI` does NOT escape `#` (reserved fragment delimiter in the source spec); the helper's defensive `.replaceAll` exists precisely to guarantee this. A regression dropping it would break the URL parser at the next hop |
| 2 | **Totality** — never throws on any well-formed Unicode input (ASCII + grapheme units) | Called from buildHref's fallback on every Link render with `hash`; a runtime throw would leave the link without an `href` ("could not be built" in the console, from `buildHref`'s try/catch) |
| 3 | **Empty string round-trip** — `encodeFragmentInline("") === ""` | Defensive: `buildHref` skips the `#fragment` suffix on falsy `normHash`, so this should never actually be invoked with `""` — but the contract is locked for robustness |
| 4 | **Sub-delims preserved verbatim** — `& = ? :` survive unchanged | RFC 3986 fragment grammar permits these; `encodeURI` already preserves them. Locking guards against a refactor that swaps in `encodeURIComponent` (which would percent-encode them and break query-style fragments like `#tab=1&q=x`) |
| 5 | **NOT idempotent over already-encoded input** — `%E0…` becomes `%25E0…` (double-encoded); contract requires DECODED input | Locks the documented gotcha so a consumer who passes already-encoded input gets predictable (if wrong) output rather than silent "looks decoded" coincidence |

## createHttpStatusSink (SSR utility)

File: `tests/property/httpStatusSink.properties.ts`

`createHttpStatusSink()` returns a mutable `{ code: number | undefined }`
object per call — one sink per request, written by `<HttpStatusCode>` during
render, read by the server after `renderToString`.

| # | Invariant | Why it must hold |
|---|-----------|-----------------|
| 1 | **Each call returns a fresh object** — N invocations produce N distinct references; writing `sink.code` on one never affects another | A regression returning a singleton (or module-level cached object) would cause cross-request status code leakage on a multi-tenant SSR server |
| 2 | **Initial `code === undefined`** | The server interprets `undefined` as "no `<HttpStatusCode>` rendered" → default to 200. A non-undefined default would silently override the server's status decision |

## A page that waits for its data

File: `tests/property/waitingPage.properties.ts`

Up to three parts under one `<Suspense>`, each of which waits for its own data and
stands right in the boundary, in an element, in a layout or in a `memo()` inside one.
The page is drawn anew, or taken over from the server. The user goes from one address
to another, and the data come, in any order.

| # | Invariant | Why it must hold |
|---|-----------|-----------------|
| 1 | **The page ends as that of its last address** — its markup is the markup of the same page opened there with its data loaded | A part that keeps the page the user has left, or lands beside another one, is on the screen until something else draws it. Preact does both to a hydrated page whose parts wait (#3479), and `mendSuspense()` mends it |
