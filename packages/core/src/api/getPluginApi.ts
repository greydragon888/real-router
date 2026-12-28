import { assertShippedChannelCorrect } from "../channels";
import { errorCodes, UNKNOWN_ROUTE } from "../constants";
import {
  assertCheckPosition,
  assertExtensionsShape,
  assertInterceptableSeam,
} from "../guards";
import { adoptChannel } from "../helpers";
import {
  getInternals,
  POSITION,
  runChecks,
  throwIfDisposed,
  throwOnMisChanneledKey,
} from "../internals";
import { asFailure } from "../namespaces/NavigationNamespace/transition/errorHandling";
import { urlParamsOf } from "../namespaces/RoutesNamespace/helpers";
import {
  readAddress,
  refusalOf,
  unresolvedAddress,
} from "../namespaces/RoutesNamespace/readAddress";
import { validateSetRootPath } from "../namespaces/RoutesNamespace/routeGuards";
import { perBuild } from "../perBuild";
import { buildURL, canonicalize, materialize } from "../pipeline";
import { raiser } from "../RouterError";
import { copyFields, emptyRecord, putField } from "../utils/ingest";
import { throwIfReentrantTreeMutation } from "./helpers";

import type { RouterInternals } from "../internals";
import type {
  ContextNamespaceClaim,
  DefaultDependencies,
  Params,
  PathReading,
  Router,
  RouterLogger,
  SearchParams,
  State,
} from "../types";
import type { PluginApi } from "./types";

/** One binding per door this module refuses behind (#2487). */
const atClaimContextNamespace = raiser("router", "claimContextNamespace");

const atExtendRouter = raiser("router", "extendRouter");

/** Captured like the deciding seven, but this one BUILDS the guarantee (#2073). */
const freeze = Object.freeze;

/**
 * Intrinsics captured at module load (#1971).
 *
 * ⚑ These DECIDE — each answers "what is on this object" for a value this module
 * did not build, so read off the live global they are the weakest point of every
 * check built on them. `guards.ts` states the doctrine and its measurement: one
 * naive `Object.hasOwn` polyfill walked straight through five sibling readers
 * while the single captured guard held.
 *
 * ⚠ Capture narrows the window from "any time after boot" to "before this module
 * loads". It does not close it — a shim evaluated ahead of core still wins
 * (#1798), which is the doctrine's own caveat and travels with it.
 */
const objectKeys = Object.keys;

// Cache the assembled PluginApi per router — mirrors getNavigator() (#525):
// avoids re-allocating the closure-bag on each call (plugins call this once
// at init, but tests + nested plugins poll it).
//
// ⚠ A stub belongs one layer DOWN, on `getInternals(router)` (#1805): a spy
// there intercepts a call made through this surface — measured — while a spy
// HERE would land on the object nineteen packages share.
//
// ⚠ Members fall into THREE classes, and the advice differs per class: one
// CALLS `ctx.<name>()` and is intercepted whenever the spy stands, one ALIASES
// `ctx.<name>` and captures it when this cached surface is BUILT — so a spy
// installed afterwards is missed — and one composes its answer locally and has
// no seam at all. Which member is which is derived, not listed here:
// `tests/functional/plugin-api-stub-seam-authority-1805.test.ts` owns the sets
// and measures the order-dependence, because naming them in prose has been
// wrong twice.
const cache = perBuild("pluginApis", new WeakMap<object, PluginApi>());

export function getPluginApi<
  Dependencies extends DefaultDependencies = DefaultDependencies,
>(router: Router<Dependencies>): PluginApi {
  const cached = cache.get(router);

  if (cached) {
    return cached;
  }

  const ctx = getInternals(router);
  const api: PluginApi = {
    makeState: (name, params, search, path) => {
      // ⚠ **No guards here — the adapter runs them** (#2259). A copy on this
      // door would adopt the caller's bag and validate it, then hand the COPY to
      // an adapter that does both again: two copies of one rule and two
      // allocations per call, on a door plugins use.
      //
      // Public PluginApi.makeState carries the query channel (RFC-4 M2 / #1548)
      // so plugins (e.g. browser-plugin popstate restore) can reconstruct a
      // split state from a serialized history entry. It takes no per-segment
      // param-source map: ownership is read from the live matcher by
      // `state.name`, so nothing a caller could supply there would be consulted.
      return ctx.makeState(name, params, search, path);
    },
    forwardState: <
      P extends Params = Params,
      S extends SearchParams = SearchParams,
    >(
      routeName: string,
      routeParams: P,
      routeSearch?: S,
    ) => {
      // ⚠ NO copy here, and the difference from the two doors around it is
      // measured rather than stylistic (#2134). Those PRINT a URL out of the
      // bag, so a read the validator did not see reaches the user; this one
      // hands the container back — by IDENTITY on a clean bag, which
      // `handed-out-containers-1957` pins. Measured on a non-forwarding route,
      // core reads the bag ZERO times through this door: there is no shipped
      // read for a judged one to disagree with, and a copy would buy nothing at
      // the price of that identity.
      // ⚠ **These stay on the facade, and that is the one exception #2259's
      // decision makes.** Core reaches this seam itself — `matchPath` resolves a
      // forward through it — so moving them down fires
      // `validateStateBuilderArgs` on an internal intermediate, which
      // `matchPath.test.ts` pins as deliberately NOT validated ("the internal-
      // intermediate check the pipeline migration was right to drop"). The
      // bag's own `forwardState` stays unguarded, and nothing outside core
      // reaches the bag (#2386).
      runChecks(
        ctx.checks,
        POSITION["forwardState:entry"],
        routeName,
        routeParams,
        routeSearch,
      );

      return ctx.forwardState<P, S>(routeName, routeParams, routeSearch);
    },
    matchPath: (path) => {
      return ctx.matchPath(path, ctx.getOptions());
    },
    readPath: (path) => readPath(ctx, path),
    navigateToState: (state, options) => {
      return ctx.navigateToState(state, options);
    },
    setRootPath: (rootPath) => {
      throwIfDisposed(ctx.isDisposed);
      // The sixth tree mutator (#1751).
      // `applyRootPath` rebuilds tree AND matcher, so a call from inside a
      // `subscribeChanges` handler swaps what the router resolves against while
      // the listeners still queued in that dispatch reason about the payload's
      // tree. Ordered AFTER `throwIfDisposed` deliberately: `dispose()` sends
      // DISPOSE before `clearAll()`, and `clearAll()` leaves `#dispatching`
      // standing (#1164), so both predicates are true during a teardown reached
      // from a handler — `ROUTER_DISPOSED` has to keep winning there.
      // ⚠ The revalidation window bans this door too, and it is named in
      // `commitRevalidated`'s own list of what invalidates a committed state:
      // every route name survives a `setRootPath` and every PATH moves, so the
      // committed `state.path` stops belonging to `state.name` (#1758).
      throwIfReentrantTreeMutation(
        ctx.routeGetStore().treeChanged.isEmitting,
        () => ctx.routeGetStore().revalidating,
      );

      // ⚑ Returns whether it APPLIED, and that is the one place this door
      // departs from its route-CRUD siblings (all `void` + log). It has to: the
      // siblings are application-facing, where a human reads the console, while
      // this one is plugin-facing, and the caller that most needs the answer is
      // a `teardown()`. The refusal's whole justification — "a condition that
      // clears by itself gets a log" — is FALSE for a teardown: the plugin will
      // never call again, so a refused restore is permanent and, returning
      // `void`, undetectable. Measured: a plugin holding a path prefix, torn
      // down mid-navigation, leaked that prefix forever.
      //
      // ⚑ The sixth member of the in-flight family rule (#1755).
      //
      // ⚠ The argument check runs BELOW this gate, at `setRootPath:entry` in
      // the `RouterInternals` adapter (#2259): during a navigation a non-string
      // `rootPath` meets the gate first, and the check does not name it.
      if (
        !validateSetRootPath(
          ctx.getRootPath(),
          rootPath,
          ctx.isTransitioning(),
          ctx.logger,
        )
      ) {
        return false;
      }

      const previous = ctx.getRootPath();

      ctx.setRootPath(rootPath);

      // ⚑ Announced on the tree-change channel (#1752). The rebuild moves every
      // path in the tree, so a consumer holding anything keyed by URL is holding
      // entries that now resolve to nothing — measured on `preload-plugin`'s
      // href-keyed `#stateCache`, whose `default` branch drops snapshots on "any
      // structural mutation" and never saw the one that restales all of them.
      //
      // ⚠ AFTER the write, like every sibling: the channel is a post-commit
      // signal, and a listener that reads `getRootPath()` must see the new one.
      //
      // ⚠ Only on an actual MOVE. Re-declaring the same root rebuilds nothing a
      // consumer can observe, and a channel that fires on non-events teaches
      // consumers to ignore it. The refusal above returns before this line, so a
      // gated change announces nothing either.
      if (previous !== rootPath) {
        ctx
          .routeGetStore()
          .treeChanged.emit({ op: "rootPath", previous, next: rootPath });
      }

      return true;
    },
    getRootPath: ctx.getRootPath,
    addEventListener: (eventName, cb) => {
      // Guards live on the adapter now (#2259), so both doors run them.
      return ctx.addEventListener(eventName, cb);
    },
    buildNavigationState: (name, params = {}, search = {}) => {
      throwOnMisChanneledKey(ctx, "buildNavigationState", name, params);

      const ownParams = adoptChannel(params);

      runChecks(
        ctx.checks,
        POSITION["buildNavigationState:state"],
        name,
        ownParams,
        search,
      );

      // Stages ① + ③ + the mode gate, one pass through the pipeline
      // (nav-pipeline Phase 2, step 2-4). `search` flows THROUGH the forwardState
      // seam, not past it (#1571) — `port.resolveForward` IS `ctx.forwardState`,
      // so a `search-schema` interceptor sees the query channel. A declared
      // query key in `params` is refused above (`throwOnMisChanneledKey`), so no
      // twin reaches the seam to compete with it.
      const canonical = canonicalize(ctx.port(), name, ownParams, search, {
        diagnoseUndeclared: true,
      });

      // Existence is checked BEFORE the URL is built, and the order is
      // load-bearing: `buildURL` prints through the matcher, which throws on an
      // unknown route, whereas this entry point answers `undefined` for one —
      // including when a `forwardTo` chain resolves to a target that does not
      // exist. (`canonicalize` itself is total here: a missing route simply has
      // no defaults and no declared query names.)
      if (!ctx.buildStateResolved(canonical.name, canonical.path)) {
        return;
      }

      // ⑤a then ⑤b from ONE canonical intent, so `state.search` and `state.path`
      // cannot derive from differently-merged bags.
      assertShippedChannelCorrect(
        "buildNavigationState",
        canonical.name,
        canonical.path,
        ctx.port().queryNames(canonical.name),
      );

      const state = materialize(canonical, buildURL(canonical, ctx.port()));

      // The second committing producer: the state it returns is judged as
      // `navigate`'s is (#2905).
      ctx.port().reportCodecRoundTrip?.(state);

      return state;
    },
    // ⚠ **Delegating, not composed here, and the difference is load-bearing.**
    // The two members above it spell `canonicalize` + `buildURL` in this file,
    // so doing the same would look consistent — but their forms are their own
    // (`diagnoseUndeclared`, then `materialize`), while this one's form already
    // has a terminal: `RoutesNamespace.buildPathFromIntent`, which the facade's
    // printer reaches. A copy of it here would be a second canonicalisation of
    // ONE rule, and `src/channels/CLAUDE.md` names that class with its incident
    // (#1584) — a sweep of `canonicalize`'s PORT consumers cannot see a method
    // that reads its own dependency bag, so the copy is invisible to exactly
    // the audits that maintain the original.
    buildPathResolved: (name, params, search) =>
      ctx.buildPathResolved(name, params, search),
    getAdoptedOrigins: ctx.getAdoptedOrigins,
    // ⚠ A frozen three-method VIEW, never the instance. `RouterLogger` the
    // INTERFACE declares three methods; `RouterLogger` the CLASS carries five,
    // and `configure` reconfigures this router's logging for every consumer at
    // once. Handing the instance out also hands out the #1805 hazard the frozen
    // surface exists to close — measured, `api.logger.warn = …` on the instance
    // lands and every consumer sees it.
    //
    // ⚑ It DELEGATES rather than copies, so a spy installed on the internals
    // logger afterwards is still seen. The "the view DELEGATES" cell of
    // `getPluginApi.test.ts` is the check.
    logger: freeze<RouterLogger>({
      log: (context, message, ...args) => {
        ctx.logger.log(context, message, ...args);
      },
      warn: (context, message, ...args) => {
        ctx.logger.warn(context, message, ...args);
      },
      error: (context, message, ...args) => {
        ctx.logger.error(context, message, ...args);
      },
    }),
    getDeclaredQueryNames: (name) => ctx.getDeclaredQueryNames(name),
    // ⚑ Read through the store rather than a new `RouterInternals` member
    // (#2382): the internals bag is what #2387 dissolves, and a member that
    // lives on both surfaces becomes a parity pair the ledger has to vector.
    getUrlParams: (name) => urlParamsOf(ctx.routeGetStore(), name),
    getForwardMap: () => {
      // The route names are keys core did not choose here, so the copy goes
      // through `copyFields` into a null-prototype record rather than a spread.
      const copy = emptyRecord<string>();

      copyFields(copy, ctx.routeGetStore().config.forwardMap);

      return freeze(copy);
    },
    getResolvedLimits: () => ctx.dependenciesGetStore().limits,
    getDependencyKeys: () =>
      freeze(objectKeys(ctx.dependenciesGetStore().dependencies)),
    getExternalGuardNames: () => {
      const [deactivate, activate] =
        // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- wired at construction
        ctx.routeGetStore().lifecycleNamespace!.getFactoriesByOrigin().external;

      return freeze([
        ...new Set([...objectKeys(deactivate), ...objectKeys(activate)]),
      ]);
    },
    getOptions: ctx.getOptions,
    getTree: ctx.getTree,
    addInterceptor: (method, fn) => {
      throwIfDisposed(ctx.isDisposed);
      assertInterceptableSeam(method, fn);

      let list = ctx.interceptors.get(method);

      if (!list) {
        list = [];
        ctx.interceptors.set(method, list);
      }

      list.push(fn);

      // Idempotency flag (#1198). Without it, a double call would `indexOf(fn)`
      // again and splice a DUPLICATE registration of the same fn — silently
      // deactivating another plugin's interceptor whose own unsubscribe was never
      // called. The `Unsubscribe` contract is documented idempotent. The flag
      // guarantees exactly one splice of a still-present `fn`, so no `index !== -1`
      // guard is needed (it would be dead — the second call returns above).
      let removed = false;

      return () => {
        if (removed) {
          return;
        }

        removed = true;
        list.splice(list.indexOf(fn), 1);
      };
    },
    // An alias of the internals member; `plugin-api-stub-seam-authority-1805`
    // holds the set of them.
    subscribeDiagnostic: ctx.subscribeDiagnostic,

    addCheck: (position, check) => {
      throwIfDisposed(ctx.isDisposed);
      assertCheckPosition(position, check);

      let list = ctx.checks.get(position);

      if (!list) {
        list = [];
        ctx.checks.set(position, list);
      }

      list.push(check);

      // Idempotent, for the reason the interceptor door above states: a second
      // call would `indexOf` again and splice a DUPLICATE registration of the
      // same function, silently removing someone else's check.
      let removed = false;

      return () => {
        if (removed) {
          return;
        }

        removed = true;
        list.splice(list.indexOf(check), 1);
      };
    },
    getRouteConfig: (name) => {
      const store = ctx.routeGetStore();

      // Stryker disable next-line ConditionalExpression,BlockStatement: equivalent — a missing route yields routeCustomFields[name] === undefined, identical to this early return
      if (!store.matcher.hasRoute(name)) {
        return;
      }

      return store.routeCustomFields[name];
    },
    extendRouter: (extensions: Record<string, unknown>) => {
      throwIfDisposed(ctx.isDisposed);
      assertExtensionsShape(extensions);

      const keys = objectKeys(extensions);

      for (const key of keys) {
        if (key in router) {
          throw atExtendRouter.code(
            errorCodes.PLUGIN_CONFLICT,
          )`Cannot extend router: property "${key}" already exists`;
        }
      }

      // ⚑ Every value is read BEFORE any is written (#1933). `extensions` is
      // the caller's object, so each read is a call into application code, and a
      // loop that reads and writes together installs keys it can then abandon
      // mid-way: nothing tracks them, so no unsubscribe carries them, the
      // `dispose()` safety net walks a record that was never pushed, and every
      // later plugin claiming one of those names is refused for the life of the
      // router. Prepare-then-commit, the same shape route CRUD uses.
      //
      // ⚠ One read per key either way — the reads MOVE, they do not multiply.
      const values = keys.map((key) => extensions[key]);

      const extensionRecord = { keys };

      for (const [index, key] of keys.entries()) {
        (router as Record<string, unknown>)[key] = values[index];
      }

      ctx.routerExtensions.push(extensionRecord);

      let removed = false;

      return () => {
        if (removed) {
          return;
        }

        removed = true;

        for (const key of extensionRecord.keys) {
          delete (router as Record<string, unknown>)[key];
        }

        const idx = ctx.routerExtensions.indexOf(extensionRecord);

        // Stryker disable next-line ConditionalExpression,EqualityOperator,UnaryOperator,BlockStatement: equivalent — this splice only tidies the `routerExtensions` TRACKING array; the router INSTANCE is cleaned by the `delete router[key]` loop above, and dispose()'s safety-net re-deletes any leaked key harmlessly. So no mutation of this guard/splice is behaviourally observable (full suite green with `===`, `+1`, and an empty body). Contrast the addInterceptor splice, which IS observable through buildPath and is killed behaviourally by invariantGuardMutants.test.ts.
        if (idx !== -1) {
          ctx.routerExtensions.splice(idx, 1);
        }
      };
    },
    claimContextNamespace: (namespace: string) => {
      throwIfDisposed(ctx.isDisposed);

      // Input-shape guard, symmetric with the other always-on invariant guards
      // (subscribe / start / navigateToNotFound each typeof-check their input).
      // A non-string namespace coerces to an inconsistent key ("42"); an empty
      // string is a meaningless namespace (#1191 N4).
      if (typeof namespace !== "string" || namespace === "") {
        throw atClaimContextNamespace.type`namespace must be a non-empty string, got ${
          typeof namespace === "string" ? "an empty string" : typeof namespace
        }`;
      }

      if (ctx.contextClaimRecords.has(namespace)) {
        throw atClaimContextNamespace.code(
          errorCodes.CONTEXT_NAMESPACE_ALREADY_CLAIMED,
        )`Cannot claim context namespace: "${namespace}" is already claimed by another plugin`;
      }

      // ⚑ The record stores the CLAIM, not just its name, so both methods below
      // can ask whether they are still the holder (#2059 / #1929). Without that
      // identity a released claim is indistinguishable from the live one, and
      // the "two plugins clobber each other" corruption this mechanism exists to
      // prevent is reachable with the records perfectly consistent.
      const claim: ContextNamespaceClaim = {
        write(state: State, value: unknown) {
          if (ctx.contextClaimRecords.get(namespace) !== claim) {
            return;
          }

          // ⚑ `putField`, not the `namespace === "__proto__"` special case this
          // replaces (#1191 N3 → #1852). That form closed exactly one LITERAL,
          // and the key here is a plugin's namespace: the names that hurt are
          // the ordinary ones the shipped plugins already use. Measured on a
          // real navigation with an ambient `data` / `rsc` accessor, the outcome
          // was not even an error the caller could see — `claim.write` runs from
          // an `onTransitionSuccess` hook, so the emitter's throw isolation ate
          // it, `start()` resolved, and `getState().context` was `{}`.
          putField(state.context, namespace, value);
        },
        release() {
          if (ctx.contextClaimRecords.get(namespace) !== claim) {
            return;
          }

          ctx.contextClaimRecords.delete(namespace);
        },
      };

      ctx.contextClaimRecords.set(namespace, claim);

      return claim;
    },
  };

  // ⚑ FROZEN, and the cache above is what makes it necessary (#1805). One object
  // per router is handed to EVERY consumer, so a single
  // `api.addInterceptor = …` — the shape an "instrument everything" line takes —
  // rewires the surface for all of them silently. The consumer count is
  // deliberately not restated, for the reason its twin at `getRoutesApi` gives:
  // it grows with the tier while the hazard is the sharing, which one consumer
  // is enough to have. `getRoutesApi` and
  // `getNavigator` next door are frozen for the same reason; the two UNCACHED
  // factories (`getLifecycleApi`, `getDependenciesApi`) need nothing, because a
  // write to a per-call object cannot reach a second consumer.
  const frozen = freeze(api);

  cache.set(router, frozen);

  return frozen;
}

/**
 * `PluginApi.readPath`: the address is read and decided as `start()` reads and
 * decides its own.
 *
 * ⚑ The throw goes through `asFailure` here, once, so `refused`, the rejection
 * and what the observers get are one object: the exit hands an `Error` on as it
 * is, and would wrap any other value a second time.
 */
function readPath<Dependencies extends DefaultDependencies>(
  ctx: RouterInternals<Dependencies>,
  path: string,
): PathReading {
  const options = ctx.getOptions();
  const { state: matched, thrown } = readAddress(
    (address) => ctx.matchPath(address, options),
    path,
  );

  if (matched !== undefined) {
    return freeze<PathReading>({
      state: matched,
      refused: undefined,
      navigate: (navOptions) => ctx.navigateToState(matched, navOptions),
    });
  }

  const refused = thrown && asFailure(thrown.error);
  const refusal = refusalOf(
    { state: matched, thrown: refused && { error: refused } },
    options.allowNotFound,
    path,
  );
  const address = unresolvedAddress(path, refusal);
  const notFound =
    refusal === undefined
      ? ctx.makeState(UNKNOWN_ROUTE, {}, {}, path)
      : undefined;

  return freeze<PathReading>({
    state: notFound,
    refused,
    navigate: (navOptions) =>
      ctx.navigateToState(
        navOptions === undefined ? address : (notFound ?? address),
        navOptions,
      ),
  });
}
