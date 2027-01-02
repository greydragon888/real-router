import { raiser } from "../../RouterError";
import { copyFields, putField } from "../../utils/ingest";
import { DECODING_METHODS, ENCODING_METHODS } from "./encoding";
import { createSegmentNode, normalizeTrailingSlash } from "./pathUtils";
import { validatePercentEncoding } from "./percentEncoding";
import { registerNode, throwDuplicateRoutePath } from "./registration";
import { EMPTY_STRING_SET } from "./registration/context";

import type {
  BuildPathOptions,
  CompiledRoute,
  MatcherInputNode,
  MatchResult,
  ResolvedMatcherOptions,
  SegmentMatcherOptions,
  SegmentNode,
  URLParamsEncodingType,
} from "./types";

/** One binding per door this module refuses behind (#2487). */
const atBuildPath = raiser("router", "buildPath");

/**
 * The marker `search-params`' `requireStrategy` puts on the ONE error the parse
 * catch below must let through — see the note beside its declaration in
 * `engine/search-params/strategies/index.ts`.
 *
 * ⚑ Declared here rather than imported: this layer is a self-contained leaf and
 * the boundary rule in `eslint.config.mjs` refuses the import. `Symbol.for` is
 * what lets the two agree without coupling, so the STRING is the contract —
 * change it in one place and the config fault silently starts being swallowed,
 * which is why `query-strategy-formats-1796.test.ts` pins the rethrow with a
 * CONTROL that fails on exactly that.
 */
const CONFIG_FAULT = Symbol.for("real-router.searchParams.configFault");

/**
 * Intrinsics captured at module load: `hasOwn`, `objectKeys`,
 * `getOwnPropertyDescriptor` — the three declared below, and the list is the
 * whole of them.
 *
 * ⚑ A guard is only as strong as the intrinsic it reads WHEN IT RUNS, and an
 * application can re-point any of these AFTER boot — which is what this closes.
 * Measured on the uncaptured form: one naive `Object.hasOwn` polyfill walked
 * straight through five sibling readers while the single captured guard held.
 *
 * ⚠ The limit of what capture buys — and the shim order that defeats it — is
 * stated once, in `guards.ts`. Not restated here (#2091).
 */
const hasOwn = Object.hasOwn;
const objectKeys = Object.keys;
const getOwnPropertyDescriptor = Object.getOwnPropertyDescriptor;

/**
 * Is this the config fault the parse catch below is allowed to rethrow?
 *
 * ⚑ The ask is itself wrapped, and that is not belt-and-braces. The value came
 * out of a `throw` inside caller-reachable code, so it can be anything — and
 * `SYMBOL in value` runs the `has` trap of a Proxy. Measured: an application
 * throwing `new Proxy(err, { has() { throw … } })` from an `Object.prototype`
 * setter made THIS CHECK throw, out of `matchPath`, which is the exact contract
 * the check exists to protect. A predicate that can throw is a fail-open default
 * wearing a different hat, which is why the ask is wrapped rather than narrowed:
 * narrowing what the predicate accepts leaves the throw where it is.
 *
 * If asking whether the error is ours throws, it is not ours.
 *
 * ⚠ The marker is a LABEL, not a capability. `Symbol.for` is a global registry,
 * so an application can obtain the same symbol and attach it to an error of its
 * own, which would then be rethrown (measured). That is accepted: forging it
 * takes a deliberate `Symbol.for` with this exact string, at which point the
 * application is asking to be rethrown. A private `Symbol()` would close it and
 * cannot cross the layer boundary, which is why the registry is used at all.
 */
function isConfigFault(error: unknown): boolean {
  // ⚑ OWN, not inherited — `requireStrategy` attaches the marker with
  // `Object.defineProperty`, so a genuine fault always carries it as an own
  // property, while `SYMBOL in error` walks the prototype chain and consults a
  // Proxy `has` trap, i.e. says yes to two things the raiser cannot produce.
  //
  // ⚠ The escalation is what made that a defect and not a curiosity: ONE write
  // of this symbol to `Object.prototype` flips the whole catch fail-open, and
  // `match()` throws on plain user INPUT: a malformed `%`-sequence, the class
  // #737 exists to swallow, refuses the navigation instead of matching no route.
  // The loop closes on itself: a polluted `Object.prototype` is the very thing
  // the catch above is here for.
  //
  // ⚑ CAPTURED at module load, and that is the second half of the same lesson.
  // `in` is an OPERATOR — no application can re-point it. Every intrinsic this
  // predicate reaches is a mutable global, so reading one at call time trades a
  // hole that needs the attacker to know this file's exact `Symbol.for` string
  // for one that needs no knowledge of real-router at all. Measured on the
  // uncaptured forms: re-pointing the READER made `match()` rethrow a `URIError`
  // on ordinary input, and re-pointing the WRITER (`Object.defineProperty` at the
  // tag site) made a GENUINE fault look foreign and be swallowed — #1318's
  // symptom. Both are captured; the writer's capture lives beside the tag.
  //
  // ⚠ The intrinsic in question is `getOwnPropertyDescriptor`, not
  // `Object.hasOwn`: the predicate tests the DESCRIPTOR. A cell that tampers
  // `hasOwn` to attack this asserts untampered behaviour under a title naming
  // the capture. Name the intrinsic you actually read.
  //
  // ⚠ The `try` has THREE subjects, not one: `getOwnPropertyDescriptor(null, …)`
  // and `(undefined, …)` throw `TypeError`, and `throw null` is far commoner than
  // the revoked Proxy whose trap throws. Other primitives answer `undefined`
  // without throwing.
  //
  try {
    // ⚑ The DESCRIPTOR, not just presence. A genuine fault is tagged with
    // `Object.defineProperty(error, CONFIG_FAULT, { value: true })`, so its
    // descriptor is `configurable: false` — and a Proxy CANNOT report that for a
    // key its target does not own: the invariant check throws first (measured).
    // A lying `getOwnPropertyDescriptor` trap can forge `hasOwn` — it can say
    // `configurable: true` all day for a key the target does not own, and the
    // invariant permits it while the target is extensible — so presence alone
    // is forgeable.
    //
    // ⚠ This narrows the forgery surface; it does NOT close it. What the
    // descriptor rules out is a Proxy LYING about a key its target does not own
    // — the invariant check stops it from claiming non-configurability. What it
    // does not rule out is the obvious one:
    // `Object.defineProperty(err, Symbol.for(<this string>), { value: true })`,
    // which is the exact call core itself makes, against a symbol anyone can
    // pull out of the global registry.
    //
    // ⚑ That is ACCEPTED, deliberately, and pinned as accepted one file over —
    // `query-strategy-formats-1796.test.ts`: "the marker is a LABEL, not a
    // capability". Identity (a `WeakSet`) is what would close it, and the
    // eslint layer boundary between `path-matcher` and `search-params` is why
    // the registry is used instead. Saying "closed" here while the sibling test
    // pins "forgeable" is worse than either answer alone: it sends the next
    // reader looking in the wrong place.
    return (
      getOwnPropertyDescriptor(error, CONFIG_FAULT)?.configurable === false
    );
  } catch {
    return false;
  }
}

// =============================================================================
// Helpers
// =============================================================================

/** Coerces a route param value (typed `unknown`, contractually primitive) to
 *  the string the encoder receives. Objects are JSON-stringified. */
function stringifyParamValue(value: unknown): string {
  // Stryker disable next-line BlockStatement: equivalent — String(value) === value for a string, so removing the early return is identical
  if (typeof value === "string") {
    return value;
  }

  if (typeof value === "object") {
    return JSON.stringify(value);
  }

  // eslint-disable-next-line @typescript-eslint/no-base-to-string -- route params are typed `unknown` but contractually primitive
  return String(value);
}

/** Shared frozen empty query object reused for every query-less match. */
const EMPTY_SEARCH: Readonly<Record<string, unknown>> = Object.freeze({});

// =============================================================================
// SegmentMatcher Class
// =============================================================================

/**
 * `strict` has no build form of its own — it means "print exactly what the
 * compiled route declares", which is the `always` / `never` that route implies
 * (#2017).
 *
 * ⚠ Keyed on the COMPILED `hasTrailingSlash`, never on the declared string:
 * that flag carries the `length > 1` term, so the root `/` resolves to `never`
 * and is then left alone by the `path !== "/"` guard in `#applyTrailingSlash`.
 */
function resolveBuildTrailingSlash(
  mode: BuildPathOptions["trailingSlash"],
  hasTrailingSlash: boolean,
): Exclude<BuildPathOptions["trailingSlash"], "strict"> {
  if (mode !== "strict") {
    return mode;
  }

  return hasTrailingSlash ? "always" : "never";
}

/**
 * Whether `route` has the form of the path asked for: with a trailing slash
 * (`slash`) or without one. `undefined` where the two forms are one URL.
 */
function isOfForm(route: CompiledRoute, slash: boolean | undefined): boolean {
  return slash === undefined || route.hasTrailingSlash === slash;
}

/**
 * The route of a path that ends on `node`: its index child before its own, each
 * if it has the form of the path. Once a codec declined the path, neither — see
 * {@link SegmentMatcher.match}.
 *
 * The climb stays on the node, whose index children are one under another
 * (`assertFree`). The parent of one declared with `~` is on another node, but that
 * one stands at `/`, which has one form.
 */
function endpointOf(
  node: SegmentNode,
  declined: ReadonlySet<string> | undefined,
  slash: boolean | undefined,
): CompiledRoute | undefined {
  if (declined !== undefined) {
    return undefined;
  }

  const own = node.route;
  let index: CompiledRoute | null | undefined = node.slashChildRoute;

  while (index && index !== own) {
    if (isOfForm(index, slash)) {
      return index;
    }

    index = index.parent;
  }

  return own && isOfForm(own, slash) ? own : undefined;
}

/** A param value no static segment spells: registration refuses a non-ASCII one. */
const ANY_VALUE = "\uFFFF";

export class SegmentMatcher {
  get options(): ResolvedMatcherOptions {
    return this.#options;
  }

  readonly #options: ResolvedMatcherOptions;

  readonly #root: SegmentNode = createSegmentNode();
  readonly #routesByName = new Map<string, CompiledRoute>();
  readonly #staticCache = new Map<string, CompiledRoute>();

  // H1: Reusable object eliminates tuple allocation per match() call
  readonly #prepared = {
    // Stryker disable next-line StringLiteral: equivalent — #prepared.cleanPath is overwritten by #preparePath before any read (dead initializer)
    cleanPath: "",
    // Stryker disable next-line StringLiteral: equivalent — #prepared.normalized is overwritten by #preparePath before any read (dead initializer)
    normalized: "",
    queryString: undefined as string | undefined,
  };

  // Stryker disable next-line ArrayDeclaration: equivalent — #rootQueryParams is overwritten by registerTree before any read (dead initializer)
  #rootQueryParams: readonly string[] = [];
  // Stryker disable next-line StringLiteral: equivalent — #scanTruncated is set by #scanPath before it is read (dead initializer)
  #scanTruncated = "";

  readonly #caseSensitive: boolean;
  readonly #decode: ((param: string) => string) | null;

  constructor(options: SegmentMatcherOptions) {
    // ⚠ `unknown`, not the declared union. A TS consumer cannot reach this
    // fallback at all — the union already forbids the typo — so every value that
    // does reach it came from a JS consumer or a runtime-assembled config, which
    // is exactly what #1811 is about. Typing it by the declaration made the
    // coercion below read as a no-op.
    const requestedEncoding: unknown = options.urlParamsEncoding ?? "default";

    // `Object.hasOwn` on the table, and a FALLBACK rather than a throw (#1811).
    //
    // Both encoder maps are plain object literals indexed by a string the
    // consumer supplies, so without the check an unrecognised value is
    // installed verbatim as the live encoder: an `Object.prototype` member makes
    // one — `"toString"` builds `/x/[object Object]` in both directions and
    // `"constructor"` passes the value through, printing a raw space — while an
    // ordinary typo yields `undefined` and defers a
    // `TypeError: slot.encoder is not a function` from inside `buildPath`,
    // naming nothing.
    //
    // ⚑ Bare core DEGRADES, it does not throw, because that is what its two
    // sibling enums already do: an unrecognised `trailingSlash` or
    // `queryParamsMode` keeps the router working instead of crashing. This
    // option was the odd one out — its `does NOT throw` test passed only
    // because the crash arrived later, from a different call.
    //
    // ⚠ "Degrades" is the shared property; "falls back to the DEFAULT" is not.
    // Measured, neither sibling lands on its own default:
    //
    //   trailingSlash   default "preserve" → matchPath("/a/") keeps "/a/"
    //                   unrecognised       → "/a", i.e. it behaves like "never"
    //   queryParamsMode default "loose"    → prints an undeclared query key
    //                   unrecognised       → drops it, i.e. like "default"
    //
    // So the precedent this option follows is "do not crash", not "land on the
    // default" — which matters if anyone ever tries to normalise the three into
    // one rule.
    // Rejecting an invalid enum by name is `@real-router/validation-plugin`'s
    // job, and it already owns this exact list; throwing here would shadow its
    // better-worded message.
    //
    // ⚑ ONE check covers all three index sites: the decoder below, `encodeParam`
    // and `makeBuildParamSlot` all read `#options.urlParamsEncoding`, which this
    // line fixes once and `registerTree` hands down to registration.
    //
    // ⚑ And the check STORES THE KEY IT TESTED, not the caller's value. Both
    // `Object.hasOwn` and every one of those three index sites run
    // `ToPropertyKey` on what they are given, so admitting the value re-reads a
    // caller-owned object once per site: a `{ toString }` answering "uri" to the
    // guard and "bogusTypo" to the encoder was validated as one encoding and
    // used as another — reproducing verbatim the two failures this fallback
    // exists to remove (`slot.encoder is not a function`, and
    // `"toString"` printing `/x/[object Object]`). One coercion, here, is what
    // makes verdict and use inseparable. Symbols keep their behaviour:
    // `String(symbol)` is legal and yields a name no table owns, so they fall
    // back exactly as `Object.hasOwn` made them fall back before.
    // The declared union is precisely what cannot be trusted here — see the note
    // on the declaration above.
    const encodingKey =
      typeof requestedEncoding === "string"
        ? requestedEncoding
        : // This branch is reached only when the value is NOT a string; the
          // rule reads the declared union, which is what this guard distrusts.
          // eslint-disable-next-line unicorn/no-useless-coercion -- see above
          String(requestedEncoding);
    const urlParamsEncoding = hasOwn(ENCODING_METHODS, encodingKey)
      ? (encodingKey as URLParamsEncodingType)
      : "default";

    this.#options = {
      caseSensitive: options.caseSensitive ?? true,
      strictTrailingSlash: options.strictTrailingSlash ?? false,
      strictQueryParams: options.strictQueryParams ?? false,
      urlParamsEncoding,
      parseQueryString: options.parseQueryString,
      buildQueryString: options.buildQueryString,
    };

    this.#caseSensitive = this.#options.caseSensitive;
    this.#decode =
      this.#options.urlParamsEncoding === "none"
        ? null
        : DECODING_METHODS[this.#options.urlParamsEncoding];
  }

  registerTree(node: MatcherInputNode): void {
    const belowSplat = new Map<SegmentNode, boolean>();

    this.#rootQueryParams = node.paramMeta.queryParams;
    registerNode(
      {
        root: this.#root,
        options: this.#options,
        routesByName: this.#routesByName,
        staticCache: this.#staticCache,
        rootQueryParams: this.#rootQueryParams,
        rootUrlParams: node.paramMeta.urlParams,
        belowSplat,
      },
      node,
      "",
      [],
      null,
      [],
    );

    for (const [end, isCatchAll] of belowSplat) {
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- every walk ends in a write to its node
      this.#assertOpens(endpointOf(end, undefined, undefined)!, isCatchAll);
    }
  }

  /**
   * `declined` names the routes whose codec answered that `path` is not
   * theirs. Only a catch-all the walk falls back to takes such a path: no other
   * route does, the parent of an index child that declined it included.
   */
  match(path: string, declined?: ReadonlySet<string>): MatchResult | undefined {
    if (!this.#preparePath(path)) {
      return undefined;
    }

    const { cleanPath, normalized, queryString } = this.#prepared;
    // Under `strict` the form is a part of the URL, and the walk asks for it.
    const slash = this.#options.strictTrailingSlash
      ? cleanPath !== normalized
      : undefined;

    const cacheKey = this.#caseSensitive
      ? normalized
      : // Stryker disable next-line MethodExpression: equivalent — the case-insensitive cache key only governs a hit; a miss falls through to #traverse (also case-insensitive), same result (proven by injection)
        normalized.toLowerCase();
    // The cache holds no catch-all, so a declined path has nothing to read there.
    const cached =
      declined === undefined ? this.#staticCache.get(cacheKey) : undefined;

    // The cache has one route per path: the walk looks for one of the other form.
    if (cached && isOfForm(cached, slash)) {
      // Stryker disable next-line BlockStatement: equivalent — #buildResult recomputes cached.cachedResult identically (cache short-circuit)
      if (queryString === undefined && cached.cachedResult) {
        return cached.cachedResult;
      }

      return this.#buildResult(cached, {}, queryString);
    }

    const params: Record<string, string> = {};
    const route = this.#traverse(normalized, params, declined, slash);

    if (!route) {
      return undefined;
    }

    // Decode the captured params. `match()` must never throw on INPUT: a malformed
    // percent sequence (#737) makes this return false → the URL is unmatched.
    if (!this.#decodeParams(params)) {
      return undefined;
    }

    return this.#buildResult(route, params, queryString);
  }

  buildPath(
    name: string,
    params?: Record<string, unknown>,
    search?: Record<string, unknown>,
    options?: BuildPathOptions,
  ): string {
    const route = this.#routesByName.get(name);

    if (!route) {
      throw atBuildPath.plain`'${name}' is not defined`;
    }

    const path = this.#buildUrlPath(route, params);
    const finalPath = this.#applyTrailingSlash(
      path,
      resolveBuildTrailingSlash(options?.trailingSlash, route.hasTrailingSlash),
    );
    // Search-aware (RFC-4 M2 / #1548): when an explicit `search` bag is passed,
    // the query string is built from it; the path comes from `params`. So a
    // colliding name (`/items/:id?id` with `buildPath("items", {id:5}, {id:7})`)
    // emits `/items/5?id=7` — path wins its slot, query wins its own. With no
    // `search`, `search ?? params` takes the query half from `params`. No core
    // caller reaches that arm — `RoutesNamespace` prints through one method,
    // which requires `search` — so it serves only a caller of the matcher
    // itself, such as the engine's tests.
    const queryBag = search ?? params;
    const queryString = this.#buildQueryStringForBuild(
      route,
      queryBag,
      options?.queryParamsMode,
      // The names this bag already gave the path: its path slots when the bag
      // IS `params`, none when it is a `search` of its own (#2892).
      queryBag === params ? route.buildParamNamesSet : EMPTY_STRING_SET,
    );

    return finalPath + (queryString ? `?${queryString}` : "");
  }

  getSegmentsByName(name: string): readonly MatcherInputNode[] | undefined {
    // Derived from #routesByName — `compiled.matchSegments` is the same frozen
    // array a dedicated #segmentsByName index would store, so the index was
    // pure duplication (#1010).
    return this.#routesByName.get(name)?.matchSegments;
  }

  getMetaByName(
    name: string,
  ): Readonly<Record<string, Record<string, "url" | "query">>> | undefined {
    return this.#routesByName.get(name)?.meta;
  }

  /**
   * The route's declared query-param names — the SAME registry the query-string
   * build reads (`#buildQueryStringForBuild`), so a consumer classifying keys
   * into channels cannot drift from what this matcher actually prints (#1556).
   *
   * Unlike a walk over {@link getSegmentsByName}, this includes the ROOT node's
   * `?`-declarations (`setRootPath("?a&b")` — how persistent-params declares its
   * keys): the root is captured in `#rootQueryParams` at `registerTree` and is
   * deliberately NOT part of `matchSegments`, so a segment walk silently misses
   * it. Path-slot collisions (`/items/:id?id`) are NOT filtered here — the
   * caller owns that policy (core subtracts its `urlParams`, #843 / #1549).
   */
  getDeclaredQueryParams(name: string): readonly string[] | undefined {
    return this.#routesByName.get(name)?.declaredQueryParams;
  }

  /**
   * The params the route's URL is built of: the slots {@link buildPath} asks the
   * bag to fill, in the order it prints them. The root path's are among them
   * unless a `~` path starts the URL over, and a splat is only as the last
   * segment (#1568).
   */
  getBuildParams(name: string): ReadonlySet<string> | undefined {
    return this.#routesByName.get(name)?.buildParamNamesSet;
  }

  hasRoute(name: string): boolean {
    return this.#routesByName.has(name);
  }

  /**
   * Refuses a route below a splat whose URL opens another one (#3381): the URL
   * lacks the splat's text, and the routes beside the splat come first on it.
   *
   * ⚠ A catch-all is asked with the pages left out, as once a codec throws
   * `noMatch()`: a page takes URLs of one length alone, and its codec can leave
   * them to the catch-all. Another catch-all right under it stays in: the two
   * are refused, though a codec could leave it URLs as well.
   */
  #assertOpens(route: CompiledRoute, isCatchAll: boolean): void {
    const opened = this.#traverse(
      route.buildStaticParts.join(ANY_VALUE),
      {},
      isCatchAll ? EMPTY_STRING_SET : undefined,
      undefined,
    );

    if (opened !== route) {
      const [first, second] = [...this.#routesByName.values()].filter(
        (one) => one === route || one === opened,
      );

      throwDuplicateRoutePath(first.name, second.name);
    }
  }

  #buildUrlPath(
    route: CompiledRoute,
    params: Record<string, unknown> | undefined,
  ): string {
    const parts = route.buildStaticParts;
    const slots = route.buildParamSlots;

    // Stryker disable next-line BlockStatement: equivalent — the general loop returns parts[0] when slots is empty, identical to this fast path
    if (slots.length === 0) {
      return parts[0];
    }

    let result = parts[0];

    for (const [i, slot] of slots.entries()) {
      // `Object.hasOwn` before the read, not a bare `params[name]`: the slot name
      // comes from the ROUTE, so a route declaring `/:toString` (or any other
      // `Object.prototype` member) reads the inherited METHOD off an EMPTY bag,
      // the `undefined`/`null` test below never fires, and the required-param
      // guard is bypassed while the serialized function is printed into the path
      // (#1798). Same spelling as the `loose` arm in
      // `#buildQueryStringForBuild` and as `channels/`.
      //
      // ⚠ The nullish test covers `null` as well as `undefined`, and that is not
      // decoration: the alternative that looks equivalent is
      // `params?.[slot.paramName]`, and optional chaining is nullish-safe while
      // `Object.hasOwn` does
      // `ToObject` first and THROWS on `null`. Dropping `null` here turned a
      // named `Missing required param` into a bare
      // `TypeError: Cannot convert undefined or null to object`. No caller in
      // core hands this method a nullish bag — `RoutesNamespace` substitutes
      // the input for a codec channel that is one, and the facade's
      // `normalizeChannel` never yields `null` — so `null` arrives from a
      // direct caller of the matcher, which this layer does not own. The
      // sibling read in `#buildQueryStringForBuild` guards the same way
      // (`if (!params)`).
      const value =
        params !== undefined &&
        // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- the STATIC type is narrower than the runtime: a direct caller of the matcher can hand it `null`. Same shape as `Router.ts`'s runtime guard for `navigate(null)`.
        params !== null &&
        hasOwn(params, slot.paramName)
          ? params[slot.paramName]
          : undefined;

      // 3-token grammar (M1): every param slot is required — no optional-omit
      // branch. A missing param is an error.
      if (value === undefined || value === null) {
        throw atBuildPath.plain`Missing required param '${slot.paramName}'`;
      }

      // #740 item 3: an empty value collapses the segment, silently producing a
      // path that matches the parent route (`buildPath("u.p", {id:""})` →
      // `/users/` → matches `u`). Reject it like a missing param.
      if (value === "") {
        throw atBuildPath.plain`Missing required param '${slot.paramName}' (empty string)`;
      }

      const encoded = slot.encoder(stringifyParamValue(value));

      result += encoded + parts[i + 1];
    }

    return result;
  }

  #applyTrailingSlash(
    path: string,
    mode: BuildPathOptions["trailingSlash"],
  ): string {
    if (mode === "always" && !path.endsWith("/")) {
      return `${path}/`;
    }

    /* v8 ignore next 3 -- @preserve: trailing slash may not appear in buildStaticParts; integration-tested via core */
    if (mode === "never" && path !== "/" && path.endsWith("/")) {
      return path.slice(0, -1);
    }

    return path;
  }

  #buildQueryStringForBuild(
    route: CompiledRoute,
    params: Record<string, unknown> | undefined,
    queryParamsMode: BuildPathOptions["queryParamsMode"],
    printedInPath: ReadonlySet<string>,
  ): string {
    if (!params) {
      return "";
    }

    // Stryker disable next-line BlockStatement: equivalent — the downstream !hasKeys guard also returns '' for a route with no declared query params
    if (route.declaredQueryParams.length === 0 && queryParamsMode !== "loose") {
      return "";
    }

    const queryObj: Record<string, unknown> = {};
    // Stryker disable next-line BooleanLiteral: equivalent — buildQueryString({}) === '' so the hasKeys initial value is unobservable when no keys are added
    let hasKeys = false;

    for (const name of route.declaredQueryParams) {
      // `Object.hasOwn`, not `name in params`: the name comes from the ROUTE, so
      // `in` walks the PROTOTYPE and a route declaring `?toString` reads as "the
      // caller already filled this slot" on an EMPTY bag — printing the
      // serialized native method into the href while the committed `state.search`
      // stays empty, a state contradicting its own path (#1798). The `loose` arm
      // below already asks the identical question this way.
      // Stryker disable next-line BlockStatement: equivalent — buildQueryString strips undefined, so adding absent declared keys instead of continue changes nothing
      if (!hasOwn(params, name)) {
        continue;
      }

      // ⚑ The name is one the ROUTE declares, so an application that put an
      // accessor there hijacks the write (#1852). Measured: `buildPath` threw
      // `TypeError: Cannot set property tab …`, and the getter+setter shape
      // printed `/q` — the requested key silently gone from the URL.
      putField(queryObj, name, params[name]);
      hasKeys = true;
    }

    if (queryParamsMode === "loose") {
      // ⚑ `objectKeys`, one spelling across the engine (#1840). All three walks
      // here read it; none reads `for…in` + `Object.hasOwn`.
      //
      // ⚠ No behaviour rides on that HERE, and the honest version of this note
      // says so: every bag these three walks see is core-built or rebuilt by the
      // channel layer upstream, so a caller's Proxy never reaches them —
      // measured, a bag whose `getOwnPropertyDescriptor` trap reads through the
      // prototype chain while `ownKeys` does not produces the identical URL
      // under both spellings. The point is that the two forms ARE
      // distinguishable in general (#1854 measures where), so an engine that
      // carries both invites the next reader to assume the one in front of them
      // is safe because its neighbour is.
      //
      // A name the path already printed from this same bag is skipped, so the
      // single-bag form never echoes a path param. A key named like a path slot
      // in a `search` of its own is a query key, and `loose` prints it (#2892).
      for (const paramKey of objectKeys(params)) {
        if (
          route.declaredQueryParamsSet.has(paramKey) ||
          printedInPath.has(paramKey)
        ) {
          continue;
        }

        // Same rule, and here the key is the CALLER's (#1852).
        putField(queryObj, paramKey, params[paramKey]);
        hasKeys = true;
      }
    }

    // Stryker disable next-line BlockStatement: equivalent — buildQueryString({}) === '' so removing the !hasKeys early return yields the same ''
    if (!hasKeys) {
      return "";
    }

    return this.#options.buildQueryString(queryObj);
  }

  // H2: Single-pass scanner — replaces 4 separate scans (indexOf("#"), regex unicode, indexOf("?"), includes("//"))
  #preparePath(path: string): boolean {
    if (path === "") {
      path = "/";
    }

    if (path.codePointAt(0) !== 0x2f /* / */) {
      return false;
    }

    const qIdx = this.#scanPath(path);

    if (qIdx === -2) {
      return false;
    }

    if (qIdx === -3) {
      path = this.#scanTruncated;
    }

    const pathPart = qIdx >= 0 ? path.slice(0, qIdx) : path;
    let queryString = qIdx >= 0 ? path.slice(qIdx + 1) : undefined;

    // #842: a fragment (`#…`) AFTER the query separator is not seen by
    // #scanPath (it returns at the first `?`), so it would otherwise be folded
    // into the query string and parsed into a param value (e.g. `?a=1#frag` →
    // `a="1#frag"`). A fragment is everything after the first `#` in the whole
    // URL and must be stripped before query parsing — a native indexOf on the
    // (short) query substring, only when a query exists, is ~free (a `#` BEFORE
    // the `?` is already handled by #scanPath via the -3 truncation branch).
    if (queryString !== undefined) {
      const hashIdx = queryString.indexOf("#");

      if (hashIdx !== -1) {
        queryString = queryString.slice(0, hashIdx);
      }
    }

    const normalized = normalizeTrailingSlash(pathPart);

    this.#prepared.cleanPath = pathPart;
    this.#prepared.normalized = normalized;
    this.#prepared.queryString = queryString;

    return true;
  }

  // Returns: qIdx >= 0 (found ?), -1 (no ? or #), -2 (invalid), -3 (truncated at #, result in #scanTruncated)
  #scanPath(path: string): number {
    let prevSlash = false;

    for (let i = 0; i < path.length; i++) {
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- bounds-checked by loop condition
      const ch = path.codePointAt(i)!;

      if (ch === 0x23 /* # */) {
        this.#scanTruncated = path.slice(0, i);

        return -3;
      }

      if (ch === 0x3f /* ? */) {
        return i;
      }

      if (ch >= 0x80) {
        return -2;
      }

      if (ch === 0x2f /* / */) {
        if (prevSlash) {
          return -2;
        }

        prevSlash = true;
      } else {
        prevSlash = false;
      }
    }

    return -1;
  }

  #buildResult(
    route: CompiledRoute,
    params: Record<string, unknown>,
    queryString: string | undefined,
  ): MatchResult | undefined {
    let search: Readonly<Record<string, unknown>> = EMPTY_SEARCH;

    if (queryString !== undefined) {
      const parsed = this.#parseSearch(route, queryString);

      if (parsed === undefined) {
        return undefined;
      }

      // The query goes ONLY into its own channel (RFC-4 M2 / #1548): `params`
      // holds the path params alone, so a same-named query key never overwrites
      // a captured path value (engine INVARIANTS Matching #25).
      search = parsed;
    }

    return {
      segments: route.matchSegments,
      params,
      search,
      meta: route.meta,
    };
  }

  // Parses the query string into its OWN object — the query channel (RFC-4 M2 /
  // #1548). Returns undefined (→ match yields undefined) when the URL is
  // unmatchable: the injected parser threw, or strict mode saw an undeclared
  // key. The injected parser (searchParams.ts) already hardens `__proto__` as an
  // own key (#855/#1293), so the parsed object is returned directly — no per-key
  // re-hardening.
  #parseSearch(
    route: CompiledRoute,
    queryString: string,
  ): Record<string, unknown> | undefined {
    let search: Record<string, unknown>;

    try {
      search = this.#options.parseQueryString(queryString);
    } catch (error) {
      // The injected query parser decodes percent-encoding too, so the same
      // valid-hex/invalid-UTF-8 sequence that breaks path params (e.g.
      // `?x=%E0%41`) makes it throw a URIError. `match()` must never throw on
      // INPUT — treat the whole URL as unmatched (#737).
      // ⚑ Rethrow by ORIGIN, swallow everything else. The inverse — "rethrow
      // anything that is not a `URIError`" — reads as equivalent and is not: it
      // makes the default FAIL-OPEN, so the contract now depends on an
      // enumeration of every thrower reachable from here being complete. It
      // cannot be: the set is not fixed by this file, it depends on what every
      // callee does with a key taken from the URL, and closing one path does not
      // make the enumeration complete or keep it so.
      //
      // `match()` must never throw on INPUT: a malformed link can come from
      // anywhere, and it matches no route. A throw would refuse the navigation of
      // a door that reads the address (`start()`, `PluginApi.readPath`), under
      // `allowNotFound` too, and would reach the caller of `PluginApi.matchPath`.
      // The one thing that MUST escape is the config fault (#1796): swallowing
      // it is what turned "your `queryParams` format is invalid" into "every URL
      // with a query resolves to UNKNOWN_ROUTE". It carries a marker for exactly
      // this, so the two questions stay separate — what went wrong, and whose
      // fault it is.
      if (isConfigFault(error)) {
        throw error;
      }

      return undefined;

      // A CONFIG error is not that class, and swallowing it is what let #1318's
      // own reported symptom survive its fix: `requireStrategy` throws a
      // TypeError naming the offending `queryParams` field, and this catch turned
      // it into "every URL with a query resolves to UNKNOWN_ROUTE" — a routing
      // symptom pointing away from the config that caused it (#1796).
      //
      // The parser is core's own — `createMatcher` supplies `parseQuery`, and
      // `CreateMatcherOptions` exposes formats, not a custom parser — so no
      // consumer can inject a thrower here.
      //
      // ⚠ The narrow thrower set holds BY CONSTRUCTION, not by luck:
      // `assignParam` writes through `putField`, which DEFINES the key rather
      // than assigning it, so an inherited setter on a polluted
      // `Object.prototype` is never invoked and cannot throw inside this try
      // (#1852). Pinned by "an inherited SETTER is never invoked, so it cannot
      // escape" in `match-never-throws-on-input-1840.test.ts`. Rethrow-by-origin
      // does not depend on that continuing to hold.
      //
      // ⚠ Rethrowing an application fault, so it is not reported as "no such
      // route", is the WRONG trade here: the rethrow is selected by INPUT, so
      // what a URL carries would decide whether a door refuses it or answers as
      // for any URL no route matches. "Never throw on input" outranks "attribute
      // the fault".
      //
      // What is NOT swallowed is the config fault, and that is the whole point
      // of tagging it: #1796's complaint — an invalid `queryParams` format
      // reported as "every URL with a query resolves to UNKNOWN_ROUTE" — is
      // fixed by the marker above, not by the fail-open default.
      //
      // Pinned by the third-class cell in `query-strategy-formats-1796.test.ts`,
      // without which any predicate separating URIError from TypeError passes —
      // including this one's complement.
      // ⚠ The sibling `search-params/utils.ts` does NOT narrow on this
      // predicate — `safeEncode` asks `if (!(error instanceof URIError)) throw`,
      // which is the fail-OPEN shape argued against three lines above. Harmless
      // there (every value it catches is engine-produced), but do not read that
      // shape as this file's doctrine.
    }

    if (this.#options.strictQueryParams) {
      const declared = route.declaredQueryParamsSet;

      for (const key of objectKeys(search)) {
        // Same walk, same reason (#1840): `search` is a plain `{}` from
        // `parseQueryWith`, so an inherited enumerable is tested against
        // `declaredQueryParamsSet`, is of course not in it, and unmatches the
        // route. One ambient `Object.prototype.foo = 1` therefore made EVERY
        // query-bearing URL resolve to `UNKNOWN_ROUTE` under this mode.
        if (!declared.has(key)) {
          return undefined;
        }
      }
    }

    return search;
  }

  #traverse(
    path: string,
    params: Record<string, string>,
    declined: ReadonlySet<string> | undefined,
    slash: boolean | undefined,
  ): CompiledRoute | undefined {
    if (path.length === 1) {
      /*
       * Ordinary traffic, not a corner: `"/"` is in #staticCache only when some
       * route NORMALISES to it, so every table without one arrives here
       * (#2206, `root-slash-traverse-2206.test.ts`).
       */
      return endpointOf(this.#root, declined, slash);
    }

    return this.#traverseFrom(this.#root, path, 1, params, declined, slash);
  }

  // The core match hot loop. The #1288 param+splat junction is inlined here
  // rather than extracted into a helper, because a per-param helper call
  // regresses the common single-param path ~5% (spike-measured).
  // eslint-disable-next-line sonarjs/cognitive-complexity -- inlined #1288 junction (see above): the static/param/splat dispatch is deliberately one function for the hot path
  #traverseFrom(
    startNode: SegmentNode,
    path: string,
    start: number,
    params: Record<string, string>,
    declined: ReadonlySet<string> | undefined,
    slash: boolean | undefined,
  ): CompiledRoute | undefined {
    let node = startNode;
    const length = path.length;
    const caseSensitive = this.#caseSensitive;

    while (start <= length) {
      const end = path.indexOf("/", start);
      const segmentEnd = end === -1 ? length : end;
      const segment = path.slice(start, segmentEnd);

      const lookupKey = caseSensitive ? segment : segment.toLowerCase();
      let next: SegmentNode;

      if (lookupKey in node.staticChildren) {
        const staticChild = node.staticChildren[lookupKey];

        // #2006: the STATIC half of the #1288 junction below. Taking a static
        // child was unconditional and had no way back, so a walk that ran out of
        // path on a node carrying no route failed even though a splat sibling at
        // THIS node would have captured the whole remainder — `/app/x` beside
        // `/*rest` answered `undefined` for `/app`. Same shape as the param arm:
        // try the branch on a scratch object, commit only if it structurally
        // completes, otherwise let the splat capture.
        //
        // ⚑ Gated on the splat sibling EXISTING, so a static hop in a tree with
        // no splat at that node — the common case, and the hot path — pays one
        // `undefined` check and nothing else. The recursion is entered only where
        // the junction is real.
        if (node.splatChild !== undefined) {
          const childParams: Record<string, string> = {};

          const taken = this.#traverseFrom(
            staticChild,
            path,
            segmentEnd + 1,
            childParams,
            declined,
            slash,
          );

          if (taken !== undefined) {
            // ⚑ NOT `Object.assign` (#1852) — see the param arm below.
            copyFields(params, childParams);

            return taken;
          }

          return this.#matchSplat(
            node.splatChild,
            path,
            start,
            params,
            declined,
            slash,
          );
        }

        next = staticChild;
      } else if (node.paramChild) {
        const pc = node.paramChild;

        // #1288: validated sub-traverse on a param+splat junction. The param
        // branch is tried on a scratch object and commits ONLY if it structurally
        // completes ("param wins if its branch can complete", INVARIANTS Matching #8);
        // otherwise the splat sibling captures. Junction-free param hops (no splat
        // sibling) never enter this block — the common single-param path below is
        // untouched.
        if (node.splatChild !== undefined) {
          const childParams: Record<string, string> = { [pc.name]: segment };

          const taken = this.#traverseFrom(
            pc.node,
            path,
            segmentEnd + 1,
            childParams,
            declined,
            slash,
          );

          if (taken !== undefined) {
            // ⚑ NOT `Object.assign` (#1852): it copies with `[[Set]]`, one key
            // at a time, so it carries the identical hazard in a form no
            // `dst[key] = …` census can see. The literal above is safe —
            // `{ [k]: v }` DEFINES — and this commit of it was not.
            copyFields(params, childParams);

            return taken;
          }

          return this.#matchSplat(
            node.splatChild,
            path,
            start,
            params,
            declined,
            slash,
          );
        }

        next = pc.node;
        // ⚑ The param name comes from the ROUTE TABLE, and this throw escapes
        // `matchPath` with no catch above it (#1852). The getter+setter shape
        // was worse: the route still MATCHED and committed empty `params`
        // beside a non-empty `path`.
        putField(params, pc.name, segment);
      } else if (node.splatChild) {
        return this.#matchSplat(
          node.splatChild,
          path,
          start,
          params,
          declined,
          slash,
        );
      } else {
        return undefined;
      }

      node = next;
      start = segmentEnd + 1;
    }

    return endpointOf(node, declined, slash);
  }

  #matchSplat(
    splatChild: { node: SegmentNode; name: string },
    path: string,
    start: number,
    params: Record<string, string>,
    declined: ReadonlySet<string> | undefined,
    slash: boolean | undefined,
  ): CompiledRoute | undefined {
    const sn = splatChild.node;
    const catchAll =
      sn.route && !declined?.has(sn.route.name) && isOfForm(sn.route, slash)
        ? sn.route
        : undefined;

    // Stryker disable next-line BlockStatement: equivalent — leaf-splat fast path; the #traverseFrom fallback returns the same route+params (proven via hasChildren injection)
    if (!sn.hasChildren) {
      putField(params, splatChild.name, path.slice(start));

      return catchAll;
    }

    const childParams: Record<string, string> = {};
    const specific = this.#traverseFrom(
      sn,
      path,
      start,
      childParams,
      declined,
      slash,
    );

    // #1288: a structurally-complete specific child wins over the wildcard
    // capture; otherwise the splat captures the rest of the path.
    if (specific) {
      // `[[Set]]` per key, same as the junction commit above (#1852).
      copyFields(params, childParams);

      return specific;
    }

    putField(params, splatChild.name, path.slice(start));

    return catchAll;
  }

  #decodeParams(params: Record<string, string>): boolean {
    const decode = this.#decode;

    if (!decode) {
      return true;
    }

    for (const key of objectKeys(params)) {
      // ⚑ `params` is a plain `{}` minted by `match()`, so this walk sees every
      // ENUMERABLE
      // member of `Object.prototype` — which an ordinary library extension
      // (`Object.prototype.foo = 1`) puts there, no attacker required. Without
      // this gate the inherited value reaches `value.includes("%")` two lines
      // down: a non-string throws `TypeError` straight out of `match()`, which
      // this file's own contract says must never throw on INPUT, and a string
      // that is a bad percent sequence makes `decode` fail so EVERY dynamic URL
      // silently stops matching (#1840).
      //
      // ⚑ The gate closes the ENUMERATION axis; the WRITE axis is closed too
      // now, by `putField` at the sibling `#traverseFrom` write and at every
      // other site of the class (#1852). Both halves rest on measurement: a
      // prototype-less `params` is the EXPENSIVE horn, not the cheap one,
      // because V8 pays dictionary mode on every later READ (figures in
      // `putField`'s docblock). ⚠ The writes are NOT individually redundant —
      // neutralising the sibling `#traverseFrom` write alone re-opens the
      // inherited setter, red in `match-never-throws-on-input-1840.test.ts`.
      const value = params[key];

      // Stryker disable next-line StringLiteral,BlockStatement: equivalent — includes('%') is a skip-optimization; decoding a %-free value is a no-op, so always-proceeding is identical
      if (!value.includes("%")) {
        continue;
      }

      // Stryker disable next-line BlockStatement: equivalent — redundant with the try/catch below — decodeURIComponent throws on the same invalid-% input (proven by injection)
      if (!validatePercentEncoding(value)) {
        return false;
      }

      try {
        params[key] = decode(value);
      } catch {
        // `validatePercentEncoding` only checks `%XX` *syntax*. A sequence that
        // is syntactically valid but semantically invalid UTF-8 (e.g. `%E0%41`,
        // `%C0%80`, `%FF`) still makes `decodeURIComponent`/`decodeURI` throw a
        // URIError. `match()` must never throw on INPUT — the path matches no
        // route (#737).
        return false;
      }
    }

    return true;
  }
}

export { createSegmentNode } from "./pathUtils";
