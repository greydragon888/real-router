import { UNKNOWN_ROUTE } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import { putField } from "@real-router/core/utils";

import type {
  NavigationOptions,
  NavigationTarget,
  Params,
  Router,
  SearchParams,
  State,
} from "@real-router/core";

/**
 * Intrinsics captured at module load (#1971).
 *
 * ⚑ These DECIDE — they answer "what is on this object" for a value this module
 * did not build. Read off the live global they can be re-pointed after boot, and
 * `shared/` is the half where that fails OPEN: measured in `browser-env`, a
 * re-pointed `getPrototypeOf` admits a `Date` into `state.params` and a
 * re-pointed `keys` skips option validation entirely.
 *
 * ⚠ Capture narrows the window from "any time after boot" to "before this module
 * loads". It does not close it — a shim evaluated ahead of core still wins
 * (#1798), which is the doctrine's own caveat and travels with it.
 */
const objectKeys = Object.keys;
const hasOwn = Object.hasOwn;

/**
 * The brand `packages/core/src/internals.ts` puts on every router it registers,
 * RE-DECLARED rather than imported (#2294).
 *
 * ⚑ `Symbol.for` makes the two the same symbol, so **the STRING is the
 * contract** — change it in one place and this warning silently stops firing.
 * The same shape core already uses for `CONFIG_FAULT`, declared twice across a
 * boundary it cannot import over, and pinned the same way: the guard is vue's
 * `Link.reactive-router-2294.test.ts`, whose cell fails on exactly that drift.
 */
const ROUTER_BRAND = Symbol.for("real-router.router");

/**
 * Is this a real router that core cannot read — as opposed to the `Router`-SHAPED
 * double this helper accepts by contract?
 */
function isUnreadableRouter(candidate: unknown): boolean {
  return (
    (candidate as Record<symbol, unknown> | null | undefined)?.[
      ROUTER_BRAND
    ] === true
  );
}

/**
 * The registry lookup, ALONE — and standing alone is what makes the warning
 * correct (#2294).
 *
 * ⚑ Inside the resolve-and-print `try` this could not be told apart from a
 * `forwardState` that threw for a reason the arm handles deliberately. The
 * channel guard (#1572) is exactly that, and it fires on a router that IS
 * registered and IS branded — so a check made there would report duplicated core
 * on a perfectly healthy one.
 */
function readPluginApi(
  router: Router,
  routeName: string,
): ReturnType<typeof getPluginApi> | undefined {
  try {
    return getPluginApi(router);
  } catch {
    if (isUnreadableRouter(router)) {
      console.error(
        `[real-router] Route "${routeName}" rendered its LITERAL path: this IS a router, ` +
          "but not one this copy of @real-router/core built, so `forwardTo` was not resolved. " +
          "It is either wrapped in a Proxy (Vue `reactive()` / Pinia — store it with `markRaw`), " +
          "or your dependency tree holds two copies of @real-router/core — dedupe it to one.",
      );
    }

    return undefined;
  }
}

/**
 * Resolved navigation channels for a `<Link>` — the single `{ name, params,
 * search }` shape every adapter feeds into `buildHref` / `navigateWithHash` /
 * the active-route source, regardless of which prop form the consumer used.
 */
export interface ResolvedLinkTarget {
  name: string;
  params: Params | undefined;
  search: SearchParams | undefined;
}

/**
 * Collapses a `<Link>`'s two prop forms (RFC-4 M2 B2, #1548) into one channel
 * triple:
 *
 * - **Descriptor** — `to={{ name, params?, search? }}` (a `NavigationTarget`).
 * - **Channel props** — `routeName` + `routeParams?` + `routeSearch?`.
 *
 * The forms are mutually exclusive: the TS union on each adapter's `LinkProps`
 * rejects mixing them at compile time, and this helper is the runtime backstop —
 * when `to` is present it **wins**, and a `dev`-visible `console.warn` fires if
 * channel props were also supplied (a JS consumer, an object spread, or an
 * adapter without a strict union can still slip both through). `routeOptions` /
 * `hash` are separate props under BOTH forms (hash is not part of
 * `NavigationTarget` — #532), so they are resolved by the caller, not here.
 */
export function resolveLinkTarget(
  to: NavigationTarget | undefined,
  routeName: string,
  routeParams: Params | undefined,
  routeSearch: SearchParams | undefined,
): ResolvedLinkTarget {
  if (to !== undefined) {
    if (
      routeName !== "" ||
      routeParams !== undefined ||
      routeSearch !== undefined
    ) {
      console.warn(
        "[real-router] <Link> received both `to` and channel props " +
          "(routeName / routeParams / routeSearch). `to` wins; the channel " +
          "props are ignored. Use one form or the other.",
      );
    }

    return { name: to.name, params: to.params, search: to.search };
  }

  return { name: routeName, params: routeParams, search: routeSearch };
}

export function shouldNavigate(evt: MouseEvent): boolean {
  return (
    evt.button === 0 &&
    !evt.metaKey &&
    !evt.altKey &&
    !evt.ctrlKey &&
    !evt.shiftKey
  );
}

/**
 * Does an anchor's `target` send this navigation somewhere the router cannot
 * follow? (#1834)
 *
 * `target` names the browsing context the author wants the URL loaded into.
 * Three values are the router's — absent, empty, `_self` — and every other one
 * goes to the browser, the only thing that can resolve a context name.
 * Intercepting instead is how a `<Link target="_blank">` ends up reloading the
 * same tab rather than opening a new one. React Router's
 * `shouldProcessLinkClick` and TanStack Router's `handleClick` split the same
 * way; neither reproduces browsing contexts inside the router, and neither does
 * this.
 *
 * ⚠ The split is by SPELLING, not by where the value resolves to, and three
 * spellings resolve back to this context anyway: `_parent` and `_top` fall back
 * to `_self` in a document with no ancestor, and `_SELF` matches `_self`
 * ASCII-case-insensitively (MDN, `<a>` § target). All three are handed to the
 * browser, which reaches the right destination by a full page load instead of a
 * transition. Resolving them properly means reproducing frame ancestry and
 * keyword folding here; both reference routers decline, and the cost is a page
 * load rather than a wrong destination.
 *
 * ⚠ Ask this only about an `<a>`. On a `<button v-link>` or a `<div use:link>`
 * the attribute is inert markup the browser will not act on, so deferring there
 * would leave the activation unhandled by anyone. Callers that cannot assume an
 * anchor ask {@link anchorTargetsAnotherContext} instead, which narrows first;
 * `target-predicate-authority-1834` owns which call site is in which set.
 */
export function targetsAnotherContext(
  target: string | null | undefined,
): boolean {
  return Boolean(target) && target !== "_self";
}

/**
 * The same question, asked about an ELEMENT — for the `use:link` / `v-link`
 * forms, which attach to whatever element the consumer wrote and so cannot
 * assume an anchor (#1834). The `<Link>` components pass a value instead
 * (they render the anchor), and so does Angular's directive (its selector is
 * `a[realLink]`).
 *
 * ⚠ `tagName`, never `instanceof HTMLAnchorElement`, for the reason
 * `applyLinkA11y` sets out below: the constructor belongs to the realm this
 * module loaded in, so a real anchor from an iframe `contentDocument` or a
 * micro-frontend fails the check. Failing it HERE re-intercepts the very
 * `target="_blank"` click this predicate exists to leave alone.
 *
 * Anything that is not an HTML anchor answers `false`: `target` is
 * anchor-specific markup the browser will not act on, so a `<button use:link>`
 * or a `<div v-link>` carrying one must still navigate in-app.
 */
export function anchorTargetsAnotherContext(
  element: Element | null | undefined,
): boolean {
  if (element?.tagName !== "A") {
    return false;
  }

  return targetsAnotherContext(element.getAttribute("target"));
}

/**
 * What a browser follows to its `href`, one in an `<svg>` too. Its old `xlink:href`
 * does not count: happy-dom, where applications run their tests, throws on `a[*|href]`.
 */
const HYPERLINK = "a[href], area[href]";

/** What a browser clicks for Enter, unless the key is prevented. */
const CLICKED_BY_ENTER = [
  HYPERLINK,
  "button",
  "details > summary:first-of-type",
  "input[type=button]",
  "input[type=color]",
  "input[type=file]",
  "input[type=image]",
  "input[type=reset]",
  "input[type=submit]",
].join(", ");

/** A shadow root, the document and the window have no `matches`. */
const isHyperlink = (passed: EventTarget): boolean =>
  (passed as Partial<Element>).matches?.(HYPERLINK) === true;

/**
 * Whether a click or a key press on an element with `use:link` / `v-link` opens
 * its route, as far as the handlers that have run by now leave it.
 *
 * A prevented event is taken: a handler called it off, or a link inside the
 * element opened its own route. A click on a link inside that names another
 * browsing context is the browser's. Enter counts when it is pressed on the
 * element itself, and not where the browser turns it into a click.
 */
export function isLinkActivation(evt: Event, element: Element): boolean {
  const path = evt.composedPath();
  const inside = path.slice(0, path.indexOf(element)) as Element[];

  if (
    evt.defaultPrevented ||
    anchorTargetsAnotherContext(element) ||
    inside.some(
      (passed) =>
        isHyperlink(passed) &&
        targetsAnotherContext(passed.getAttribute("target")),
    )
  ) {
    return false;
  }

  return evt.type === "click"
    ? shouldNavigate(evt as MouseEvent)
    : (evt as KeyboardEvent).key === "Enter" &&
        path[0] === element &&
        !element.matches(CLICKED_BY_ENTER);
}

/**
 * Whether the browser follows a hyperlink for the event: the element or one around
 * it. The path has them for an element that a handler has taken off the page too.
 */
export function isInHyperlink(evt: Event, element: Element): boolean {
  const path = evt.composedPath();

  return path
    .slice(path.indexOf(element))
    .some((passed) => isHyperlink(passed));
}

/** Whether the browser loads a page for a click on the element, on the page or off it. */
export function leadsAway(element: Element): boolean {
  return element.matches('a[href]:not([href^="#"]):not([href^="javascript:"])');
}

/** Whether a handler has stopped the event. */
export function isPropagationStopped(evt: Event): boolean {
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- nothing else in the DOM tells it
  return evt.cancelBubble;
}

/**
 * RFC 3986 fragment encoding: preserve sub-delims (`&`, `=`, `?`, `:`),
 * encode space, `%`, control chars, non-ASCII via encodeURI; defensively
 * escape `#` (encodeURI does not). Kept BYTE-FOR-BYTE identical to
 * `encodeHashFragment` in `shared/browser-env/url-context.ts` — duplicated
 * because the shared/dom-utils symlink graph does not reach shared/browser-env;
 * a sync test (`link-utils` functional suite) asserts the two stay identical.
 *
 * **STRICTLY-DECODED contract (#1211 / D1=A).** The `<Link hash>` value is a
 * DECODED fragment (no leading `#`) and is encoded verbatim. This OVERTURNS
 * audit-2026-05-17 §5 E.1 — the earlier percent-escape probe (decode + re-encode
 * for copy-from-`location.hash` tolerance) is REMOVED, so both the adapter and
 * the plugin layer obey one contract: `<Link hash="a%20b">` renders `#a%2520b`
 * (the literal fragment `a%20b`) under every runtime. Consumers who want the
 * fragment `a b` pass `hash="a b"`; passing raw `location.hash` (percent-encoded)
 * is no longer supported — it was the source of the plugin↔adapter divergence.
 */
function encodeFragmentInline(decoded: string): string {
  return encodeURI(decoded).replaceAll("#", "%23");
}

// A router path whose leading `/` is followed by `/` or `\` names a host, and
// `/.` keeps it a path on the page's origin. A copy of `HOST_PREFIX` in
// `shared/browser-env/url-utils.ts`: the dom-utils symlink graph does not reach
// browser-env.
const HOST_PREFIX = /^\/[\t\n\r]*[/\\]/;

type BuildUrlFn = (
  name: string,
  params: Params,
  search?: SearchParams,
  options?: { hash?: string },
) => string | undefined;

/**
 * Builds an href for a `<Link>` element.
 *
 * - Prefers the URL plugin's `buildUrl` (browser-plugin, navigation-plugin,
 *   hash-plugin) when present.
 * - Falls back to the core's resolving door for runtimes without a URL plugin
 *   (memory-plugin, console UIs, NativeScript). In that fallback the hash
 *   is appended manually so the rendered href is still correct.
 * - The optional 5th argument is the decoded hash fragment (no leading "#";
 *   `<Link hash="#section">` is accepted defensively — leading "#" stripped),
 *   passed positionally to mirror `navigateWithHash(router, name, params,
 *   search, hash)` (#1442).
 */
export function buildHref(
  router: Router,
  routeName: string,
  routeParams: Params,
  routeSearch?: SearchParams,
  hash?: string,
): string | undefined {
  try {
    let normHash: string | undefined;

    if (hash !== undefined) {
      normHash = hash.startsWith("#") ? hash.slice(1) : hash;
    }

    const buildUrl = router.buildUrl as BuildUrlFn | undefined;

    if (buildUrl) {
      const url = buildUrl(
        routeName,
        routeParams,
        // Query channel at position 3 (RFC-4 M2 / #1548) — from the `routeSearch`
        // prop; hash options at position 4. `undefined` when the link has no
        // `routeSearch`. No query is read from `routeParams`: a key there that
        // names no path slot prints nothing, and a declared query key makes
        // `buildUrl` throw (the outer `catch` drops the href).
        routeSearch,
        normHash === undefined ? undefined : { hash: normHash },
      );

      // Accept only non-empty strings. The BuildUrlFn type contract is
      // `string | undefined`, but defensive against:
      //   - `""` (empty string) → would render `<a href="">`, which resolves
      //     to the current page URL → silent self-navigation on click.
      //   - `null` (type-contract violation) → would render `<a href={null}>`,
      //     stringified to `"null"` in some renderers.
      // Either case falls through to the `router.buildPath` fallback below.
      if (typeof url === "string" && url.length > 0) {
        return url;
      }
    }

    // ⚑ RESOLVE, then print (#2250). An href is a promise about where the click
    // lands, and the click resolves `forwardTo`. `router.buildPath` alone is
    // class LITERAL by record and answers about the route it was NAMED —
    // INVARIANTS #8 keeps that so a plugin can build a state for an alias
    // without being teleported off it — so the chain is resolved FIRST and the
    // printer prints the target. The door choice belongs here rather than one
    // layer down.
    //
    // ⚠ **The `??` is not reached by a name the table does not hold.** The
    // resolving door is `forwardState` (#2265), which ANSWERS for an unknown
    // route (measured — it does not validate the name), leaving the printer to
    // throw. `packages/react/INVARIANTS.md` row 3 holds — `Both throw →
    // undefined + console.error` — but it is reached by both printers throwing,
    // not by a `undefined` the `??` absorbs. What the `??` IS load-bearing for
    // is the two cases below.
    //
    // ⚠ **The fallback is also where the channel guard lands (#1572).** A route's
    // declared query name handed in the PATH bag makes the class-① door throw
    // where `buildPath` answers, so the `??` prints the literal path — the same
    // href this arm has always rendered. Under a URL plugin the guard is not
    // swallowed: `router.buildUrl` throws and the outer `catch` drops the href.
    //
    // ⚠ **The inner `try` keeps this helper's STRUCTURAL contract.** `buildHref`
    // is handed a `Router`-shaped object, not necessarily a registered one, and
    // `getPluginApi` resolves it through `getInternals` — a WeakMap keyed on
    // identity, which REFUSES a test double or a `Proxy` wrapper. Such a router
    // keeps the literal path; vue's `Link.reactive-router-2294.test.ts`, a
    // router behind `reactive()`, owns that.
    let resolved: string | undefined;
    const api = readPluginApi(router, routeName);

    try {
      // ⚠ **`forwardState`, not `buildNavigationState`.** Both resolve the whole
      // chain, and the href is identical — but the committing door opts into
      // `reportUndeclaredParamKey`, and an href COMMITS NOTHING. That diagnostic
      // is for a state you are about to persist, which is why `canNavigateTo`
      // is silent despite sharing `navigate`'s form (#2248 / #1581).
      // ⚑ **`buildPathResolved`, not `router.buildPath` — ONE href is ONE pass
      // of the chain (#2260).** The facade's printer runs the `forwardState`
      // seam a door lower (#2087), which is right for a caller holding a raw
      // intent and a SECOND pass for this one, which just resolved. Counted,
      // because nothing in either door's source says "twice": the second pass
      // is what two individually-correct doors compose to.
      //
      // ⚠ A plugin author registers one interceptor and has no reason to expect
      // two invocations per href — a stateful one double-counts. Cost is the
      // lesser half: +1333 ns per href with `search-schema` +
      // `persistent-params` installed, per `<Link>` per render.
      //
      // ⚠ `api?.` is a TYPE gate, not a runtime guard, and naming it so keeps it
      // from being read as one: calling `forwardState` on `undefined` throws
      // into the same `catch` for the same outcome, so a mutant dropping the
      // check is EQUIVALENT. What it buys is that TypeScript can see the call is
      // safe below a lookup that may have failed (#2294).
      const forwarded = api?.forwardState(routeName, routeParams, routeSearch);

      resolved =
        forwarded &&
        api?.buildPathResolved(
          forwarded.name,
          forwarded.params,
          forwarded.search,
        );
    } catch {
      resolved = undefined;
    }

    const path =
      resolved ?? router.buildPath(routeName, routeParams, routeSearch);

    // Symmetric to the buildUrl guard above (#S1 audit, Invariant 12).
    // `router.buildPath` is typed `string`, but defends against:
    //   - `""` (empty string) — would render `<a href="">`, which resolves
    //     to the current page URL → silent self-navigation on click.
    //   - non-string type-contract violations from custom path-matchers.
    // Both yield `undefined` (renderer drops the attribute) with a warning.
    if (typeof path !== "string" || path.length === 0) {
      console.error(
        `[real-router] Route "${routeName}" yielded an empty path. The element will render without an href attribute.`,
      );

      return undefined;
    }

    const href = HOST_PREFIX.test(path) ? `/.${path}` : path;

    return normHash ? `${href}#${encodeFragmentInline(normHash)}` : href;
  } catch {
    console.error(
      `[real-router] Route "${routeName}" is not defined. The element will render without an href attribute.`,
    );

    return undefined;
  }
}

/**
 * Does `(routeName, routeParams, routeSearch)` print `path` through the
 * resolving door `buildHref` renders (#2250)? `forwardState` resolves the
 * chain — `forwardTo` and the interceptors plugins register on it — and
 * `buildPathResolved` prints the target: for a link `navigate` accepts, the
 * path core compares with the committed one.
 *
 * ⚠ No literal fallback: `router.buildPath` does not follow `forwardTo`, so it
 * is not the path `navigate` builds.
 *
 * A router `getPluginApi` refuses — a test double, a `Proxy` wrapper — answers
 * "no", as does a print that throws; the caller then navigates as the link
 * wrote it.
 */
function printsPath(
  router: Router,
  routeName: string,
  routeParams: Params,
  routeSearch: SearchParams | undefined,
  path: string,
): boolean {
  try {
    const api = getPluginApi(router);
    const forwarded = api.forwardState(routeName, routeParams, routeSearch);

    return (
      api.buildPathResolved(
        forwarded.name,
        forwarded.params,
        forwarded.search,
      ) === path
    );
  } catch {
    return false;
  }
}

/**
 * Local extended-options type. Adapters that depend only on `@real-router/core`
 * (without a URL plugin) do not see the `NavigationOptions` augmentation that
 * declares `hash` / `hashChange`. Casting to this widened type inside the
 * helper keeps shared/dom-utils self-contained — adapters do not need to
 * augment NavigationOptions themselves to consume `<Link hash>`.
 */
type HashAwareNavigationOptions = NavigationOptions & {
  hash?: string;
  hashChange?: boolean;
};

/**
 * The bypass both arms of `navigateWithHash` add. `putField`, as for the
 * fragment slot there (#2141): the spread `opts` has no own key for either flag
 * unless the caller's extra options carried one, so a plain assignment would
 * reach an ambient accessor on `Object.prototype`.
 */
function addBypass(opts: HashAwareNavigationOptions): void {
  const slots = opts as unknown as Record<string, unknown>;

  putField(slots, "force", true);
  putField(slots, "hashChange", true);
}

/**
 * Whether the caller's own options already take the navigation past
 * `SAME_STATES`: core reads `reload` and `force` as own keys of its copy of
 * the options, by truth (`isSameNavigation`). The spread `opts` holds the
 * caller's own enumerable keys as data, so reading it runs no caller code.
 */
function callerBypasses(opts: HashAwareNavigationOptions): boolean {
  return (
    (hasOwn(opts, "reload") && Boolean(opts.reload)) ||
    (hasOwn(opts, "force") && Boolean(opts.force))
  );
}

/**
 * `<Link>` click-handler navigation helper (#532).
 *
 * Wraps `router.navigate(name, params, search, opts)` — the query channel took
 * slot 3 in RFC-4 M2 (#1548) — with same-page different-hash detection. A
 * hash-bearing Link that asks for a different fragment gets `force: true` and
 * `hashChange: true` in two cases: its values match the page, or core would
 * refuse it as `SAME_STATES` because it builds the committed path with other
 * values — then the page itself is re-committed. `printsPath` and the path arm
 * name the exceptions to the second case. Subscribers can then disambiguate
 * via `state.context.url.hashChanged`.
 *
 * For pure programmatic same-route hash-only navigation, callers are
 * documented to pass `{ force: true }` themselves; the auto-bypass here is
 * a UX convenience for `<Link hash>` that all 6 framework adapters share.
 */
export function navigateWithHash(
  router: Router,
  routeName: string,
  routeParams: Params,
  routeSearch: SearchParams | undefined,
  hash: string | undefined,
  extraOptions?: NavigationOptions,
): Promise<State> {
  const opts: HashAwareNavigationOptions = { ...extraOptions };

  if (hash !== undefined) {
    // ⚑ `putField`, not `opts.hash = …` (#2141 / #1852). The spread above produces
    // no own key for this slot unless the caller's extra options carried one, so
    // a plain assignment walks the prototype: an ambient accessor an application
    // or a polyfill put on `Object.prototype` takes the value and the navigation
    // runs without the fragment it was asked for, or — getter-only — throws.
    //
    // ⚠ This dir is shared, so one unguarded write here multiplies by its whole
    // consumer set — `packages/react` is the coverage and authority owner
    // (#1838) and owns that count. Its scan classifies COMPUTED-key writes only,
    // which is why a literal slot like this one sat outside it.
    putField(opts as unknown as Record<string, unknown>, "hash", hash);
  }

  const current = router.getState();

  // What the navigation gets — the caller's `routeSearch` unless the bypass
  // below substitutes it (#1925).
  let navigatedSearch = routeSearch;

  if (current !== undefined) {
    // ONE expression, asked ONCE and navigated with under the bypass (#1925).
    // The predicate's answer is only as good as the value it answered ABOUT, so
    // the two must be the same value — a second copy of this expression would
    // let them drift apart with nothing to catch it. The name is what keeps
    // them in agreement structurally rather than by convention.
    const sameLocationSearch = routeSearch ?? current.search;

    // "Does this link point at where we already are?" is a question the router
    // owns, and asking it here by hand got two things wrong at once (#1555).
    //
    // The hand-rolled version compared with `Object.is` per key, so a link
    // writing `routeSearch={{ page: "2" }}` never matched a state parsed from
    // `?page=2`, where the value is the NUMBER 2 — the bypass silently did not
    // fire, core rejected the navigation as SAME_STATES, and `<Link hash>`
    // looked dead. The predicate carries the provenance-tolerant comparison
    // (#1554) that makes the two forms equal because they print the same URL.
    //
    // It also compared the caller's whole `routeParams` bag against
    // `state.params`, which stopped meaning anything once the channels split
    // (#1548) — the predicate applies the channel rule instead of re-deriving
    // it.
    //
    // `strictEquality: true` — the hierarchical arm would match a parent route
    // on a child page at another URL, and the bypass would announce that move
    // as a fragment change. `ignoreQueryParams: false` — the query is part of
    // the location here; ignoring it would fire the bypass across a real query
    // change and let `force: true` smuggle it through as a hash change.
    const sameValues = router.isActiveRoute(
      routeName,
      routeParams,
      sameLocationSearch,
      true,
      false,
    );
    const currentHash =
      (current.context as { url?: { hash?: string } } | undefined)?.url?.hash ??
      "";
    const newHash = hash ?? currentHash;

    if (currentHash !== newHash) {
      if (sameValues) {
        addBypass(opts);

        // Reaching here means the predicate answered "this is where we already
        // are, only the fragment differs", and `force` + `hashChange` announce
        // exactly that. The bare `routeSearch` would say "no query" rather than
        // "unchanged" — on `/docs?tab=api` a fragment link would land on
        // `/docs`, moving the location it just announced as unmoved. Same slot,
        // same conclusion as `scroll-spy.ts`, which re-navigates with both
        // channels of the CURRENT state.
        //
        // ⚠ Only under the bypass. Without it the helper claims no sameness, so
        // `<Link routeName="docs">` means `/docs` — substituting there would
        // turn a real navigation into a no-op. An explicit `routeSearch={{}}`
        // still clears the query, because `{}` is not nullish. Both pinned by
        // the #1925 suite.
        navigatedSearch = sameLocationSearch;
      } else if (
        !callerBypasses(opts) &&
        current.name !== UNKNOWN_ROUTE &&
        printsPath(router, routeName, routeParams, routeSearch, current.path)
      ) {
        // `sameValues` misses part of what core refuses: core refuses a
        // navigation with neither `reload` nor `force` truthy in its options
        // that builds the path the router shows (`isSameNavigation`), and a
        // link can build that path with other values — for example one that
        // prints no key (`[]`, `null` under `nullFormat: "hidden"`), a key an
        // interceptor adds, the parent of an index route at the same URL
        // (#3040). Such a link points at this page, so the page is
        // re-committed with the new fragment: the route, params and query the
        // router shows. The link's own values could commit a state the URL
        // does not show — `{ tags: [] }` behind `/products` — and run guards
        // on a fragment click: an empty value re-enters the route, the parent
        // of an index route leaves its child.
        //
        // ⚠ A 404 page is not re-committed: `navigate` cannot target
        // `UNKNOWN_ROUTE`, so a link that prints its URL stays refused as
        // `SAME_STATES`.
        addBypass(opts);

        return router.navigate(
          current.name,
          current.params,
          current.search,
          opts,
        );
      }
    }
  }

  // Query channel at position 3 (RFC-4 M2 / #1548); opts at position 4.
  return router.navigate(routeName, routeParams, navigatedSearch, opts);
}

// Match-any-whitespace regex shared across calls. RegExp literals at
// call-site recompile in some engines; lifting it avoids that microcost
// for the slow-path branch.
const WHITESPACE_PROBE = /\s/;
const WHITESPACE_SPLIT = /\S+/g;

// `value` is always a truthy class string: both call sites narrow it first
// (`if (isActive && activeClassName)` / `if (!baseClassName) return …`), so an
// `if (!value) return []` guard here would be unreachable (#809).
function parseTokens(value: string): string[] {
  // Hot-path fast-path (audit-2026-05-17 §8b #1): >99% of active-class
  // inputs at `<Link>` emit are single-token strings like `"active"` or
  // `"is-current"` — no whitespace, no leading/trailing pad. Skip the
  // regex match and Array result allocation: a literal `[value]` works
  // because the slow-path `match(/\S+/g)` would return exactly `[value]`
  // for the same input. PBT lock: linkUtils.properties.ts Invariant 13.
  if (!WHITESPACE_PROBE.test(value)) {
    return [value];
  }

  return value.match(WHITESPACE_SPLIT) ?? [];
}

export function buildActiveClassName(
  isActive: boolean,
  activeClassName: string | undefined,
  baseClassName: string | undefined,
): string | undefined {
  if (isActive && activeClassName) {
    const activeTokens = parseTokens(activeClassName);

    if (activeTokens.length === 0) {
      return baseClassName ?? undefined;
    }
    if (!baseClassName) {
      return activeTokens.join(" ");
    }

    const baseTokens = parseTokens(baseClassName);
    const seen = new Set(baseTokens);

    for (const token of activeTokens) {
      if (seen.has(token)) {
        continue;
      }

      seen.add(token);
      baseTokens.push(token);
    }

    return baseTokens.join(" ");
  }

  return baseClassName ?? undefined;
}

/**
 * One-level structural equality using `Object.is` per key.
 *
 * **String-keyed properties only (Mini-sprint E.3 — audit-5 §4.2 #3).**
 * Implementation walks `Object.keys()` which by spec returns only
 * enumerable own STRING keys. Symbol-keyed properties — created via
 * `obj[Symbol("brand")] = value` or `{ [Symbol(...)]: value }` — are
 * NOT compared. Two records that differ only in a Symbol-keyed value
 * will compare as equal.
 *
 * This is intentional: route params and Link options are documented as
 * string-keyed primitives (string | number | boolean) — Symbol-keyed
 * metadata (e.g. brand markers, private state) doesn't belong in a
 * cache-key comparison. Switching to `Reflect.ownKeys()` would extend
 * the contract to symbols at the cost of one extra allocation per call
 * (Reflect.ownKeys composes string-keys + symbol-keys arrays). If a
 * consumer relies on symbol-keyed metadata for navigation
 * disambiguation, they should encode it into a string key instead.
 *
 * Mirrors React's `shallowEqual` (packages/shared/shallowEqual.js) in
 * both the string-keys-only semantics and the check that a key is
 * present, which is asked of the key list here.
 */
export function shallowEqual(
  prev: object | undefined,
  next: object | undefined,
): boolean {
  if (Object.is(prev, next)) {
    return true;
  }
  if (!prev || !next) {
    return false;
  }

  const prevKeys = objectKeys(prev);
  const nextKeys = objectKeys(next);

  if (prevKeys.length !== nextKeys.length) {
    return false;
  }

  const prevRecord = prev as Record<string, unknown>;
  const nextRecord = next as Record<string, unknown>;

  for (const key of prevKeys) {
    // ⚑ Membership is decided from the LIST the count produced, never from a
    // second question put to the record (#2064; #1815 settled the same question
    // for `recordsShallowEqual` in core). `Object.keys` is own AND enumerable
    // while `hasOwnProperty` is own only — and on a Proxy it is whatever the
    // `getOwnPropertyDescriptor` trap answers.
    //
    // ⚠ `key in next`, `Object.hasOwn` and `propertyIsEnumerable` are the same
    // family, and none of them is the fix. `lint:membership` is the ratchet
    // over the class; react's `tests/functional/dom-utils/link.test.tsx`
    // holds the membership itself.
    //
    // The second array is free: the count already built it and threw it away.
    if (
      !nextKeys.includes(key) ||
      !Object.is(prevRecord[key], nextRecord[key])
    ) {
      return false;
    }
  }

  return true;
}

/**
 * The props that hold an object a parent often writes inline, a new one on
 * every render. For a new `dangerouslySetInnerHTML` React 19.2 builds the
 * content of the `<a>` again, with the same html too.
 *
 * ⚠ A handler has no place here. `shallowEqual` compares keys, and a function
 * has none of its own, so a new handler can pass for the old one (#3249).
 */
const COMPARED_BY_CONTENT: ReadonlySet<string> = new Set([
  "routeParams",
  "routeSearch",
  "to",
  "routeOptions",
  "dangerouslySetInnerHTML",
]);

/**
 * The comparator of the `memo()` around a link: on `true` the link skips the
 * render.
 *
 * It takes the props from the two objects, not from a list. A link hands the
 * props it does not know to its `<a>`, and one that is not compared stays there
 * as it was: the attribute with its old value, the handler with its old closure
 * (#3249). A new object under any other name costs a render.
 */
export function areLinkPropsEqual(prev: object, next: object): boolean {
  const prevKeys = objectKeys(prev);
  const nextKeys = objectKeys(next);

  if (prevKeys.length !== nextKeys.length) {
    return false;
  }

  const prevProps = prev as Record<string, object | undefined>;
  const nextProps = next as Record<string, object | undefined>;

  for (const key of prevKeys) {
    // Membership is decided from the key list, as in `shallowEqual`.
    if (!nextKeys.includes(key)) {
      return false;
    }

    const before = prevProps[key];
    const after = nextProps[key];

    if (
      !Object.is(before, after) &&
      !(COMPARED_BY_CONTENT.has(key) && shallowEqual(before, after))
    ) {
      return false;
    }
  }

  return true;
}

export function applyLinkA11y(element: HTMLElement): void {
  // Cross-realm safety (audit-2026-05-17 §5 HIGH #4):
  // `instanceof HTMLAnchorElement` compares against the constructor from
  // the CURRENT realm. An element created in a different window (iframe
  // contentDocument, micro-frontend, embedded widget) fails the check
  // even when it IS a real anchor — the helper would then inject
  // role="link" + tabindex="0" on top of native anchor semantics,
  // breaking screen reader output ("link link") and focus order.
  //
  // tagName is realm-agnostic and is uppercase for HTML-namespaced
  // elements in any document. SVG `<a>` has lowercase tagName plus a
  // different prototype (SVGAElement) — skipping it here is wrong by
  // accident: SVG anchors don't have keyboard activation semantics the
  // helper would add. But they also don't reach this helper in
  // practice (router Link components emit HTML anchors). Lock the
  // uppercase compare to keep the contract narrow.
  const tag = element.tagName;

  if (tag === "A" || tag === "BUTTON") {
    return;
  }
  if (!element.hasAttribute("role")) {
    element.setAttribute("role", "link");
  }
  if (!element.hasAttribute("tabindex")) {
    element.setAttribute("tabindex", "0");
  }
}
