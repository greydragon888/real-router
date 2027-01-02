import { errorCodes } from "../constants";
import { routeTreeToDefinitions } from "../engine";
import { ingestDependencies } from "../guards";
import { POSITION, getInternals, runChecks } from "../internals";
import { assignConfigEntries } from "../namespaces/RoutesNamespace/helpers";
import {
  adoptForwardState,
  rebuildTreeInPlace,
} from "../namespaces/RoutesNamespace/routesStore";
import { Router as RouterClass } from "../Router";
import { raiser } from "../RouterError";
import { putField } from "../utils/ingest";
import { getLifecycleApi } from "./getLifecycleApi";

import type { DefaultDependencies, LoggerConfig, Router } from "../types";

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
const objectEntries = Object.entries;
const hasOwn = Object.hasOwn;

const atCloneRouter = raiser("cloneRouter");

/**
 * Per-clone overrides: the logger's configuration, and dependencies over the
 * `dependencies` argument.
 */
export interface CloneOptions<
  Dependencies extends DefaultDependencies = DefaultDependencies,
> {
  /**
   * Per-clone logger config override, merged **over** the base router's resolved
   * logger config. Primary use: per-request `traceId` in SSR — a fresh
   * `callback` closed over the request id, while `level` inherits the base.
   * Omitted keys inherit the base (level / callback / callbackIgnoresLevel).
   *
   * Override is by **config**, not a logger instance: `RouterLogger` is
   * core-internal (only its `{ log, warn, error }` interface is public), so
   * nothing outside core constructs one — configuration is the whole surface.
   */
  logger?: Partial<LoggerConfig>;

  /**
   * Dependencies the clone carries over the `dependencies` argument and the
   * base's, through the same door. Code that forwards an application's bag as
   * `dependencies` and adds keys of its own leaves that bag for the door to
   * judge as the caller passed it, and the plugin and guard factories the
   * clone runs while it is built read both.
   */
  dependencyOverrides?: Partial<Dependencies>;
}

/**
 * Build an independent router instance that shares the route tree, options,
 * lifecycle guards, and plugin factories of `router`. The primary use case
 * is **SSR multi-tenancy** — one base router per process, one clone per
 * request.
 *
 * @param router - Source router (must not be disposed).
 * @param dependencies - Optional per-clone dependencies merged over the base
 *   router's. Always **fresh per call** in the documented SSR pattern: pass
 *   per-request state here, never store it in the base.
 *
 * @remarks
 *
 * **Dependency merge — shallow by design.** `base.dependencies` are copied
 * into the clone, and the `dependencies` argument and then
 * `opts.dependencyOverrides` are merged over them key by key through the
 * dependency door. Top-level keys
 * are new objects, but **values are shared by reference**: a `Map`, `Set`,
 * class instance, function, or nested plain object stored in
 * `base.dependencies` is the **same instance** in every clone. Mutations
 * in one clone are visible in the base and in every sibling clone.
 *
 * This is intentional. `structuredClone` of dep values is **not** applied
 * because it would:
 * - strip class prototypes (`new DbClient()` → plain object, methods lost)
 * - reject functions and symbols (`DataCloneError`)
 * - fragment singleton pools (one connection pool per request — pool
 *   semantics destroyed)
 * - reject circular references
 *
 * **SSR rule of thumb.** Place values in `base.dependencies` according to
 * their lifecycle:
 *
 * - **Singletons / shared services** → `base.dependencies`. Examples: DB
 *   client, connection pool, logger, config, feature-flag client. Process-
 *   wide pooling depends on sharing these by reference.
 * - **Per-request state** → the `dependencies` argument (or
 *   `createRequestScope`'s `deps` argument). Examples: `currentUser`,
 *   `traceId`, `sessionId`, `abortSignal`. The `dependencies` argument is
 *   applied over the base's keys, so it wins over them; pass a fresh object
 *   per call.
 *
 * Cross-request data leaks are **only possible** when per-request mutable
 * state is incorrectly placed in `base.dependencies`. The `dependencies`
 * argument is the safe channel.
 *
 * @example
 * ```typescript
 * // Server boot — singletons only
 * const base = createRouter(routes, options, {
 *   db: new DbClient(dbUrl),
 *   logger,
 * });
 *
 * // Per request — fresh dependencies per call
 * const clone = cloneRouter(base, {
 *   currentUser,
 *   traceId,
 * });
 * // clone.deps.db === base.deps.db  ✓ shared pool (intentional)
 * // clone.deps.currentUser          ✓ unique per request
 * ```
 *
 * @see createRequestScope — `@real-router/ssr-utils` SSR helper that
 *   wraps this function and injects `abortSignal` automatically.
 */
export function cloneRouter<
  Dependencies extends DefaultDependencies = DefaultDependencies,
>(
  router: Router<Dependencies>,
  dependencies?: Dependencies,
  opts?: CloneOptions<Dependencies>,
): RouterClass<Dependencies> {
  const ctx = getInternals(router);
  const refuseDisposed = (): void => {
    if (ctx.isDisposed()) {
      throw atCloneRouter.code(
        errorCodes.ROUTER_DISPOSED,
      )`cannot clone a disposed router — dispose() is terminal`;
    }
  };

  refuseDisposed();

  runChecks(ctx.checks, POSITION["cloneRouter:entry"], dependencies);

  // Get source store directly
  const sourceStore = ctx.routeGetStore();
  const routes = routeTreeToDefinitions(sourceStore.tree);
  const routeConfig = sourceStore.config;
  const resolvedForwardMap = sourceStore.resolvedForwardMap;
  const routeCustomFields = sourceStore.routeCustomFields;

  const {
    options,
    dependencies: sourceDeps,
    pluginFactories,
    loggerConfig,
    limits: sourceLimits,
    limitKeys,
  } = ctx.getCloneState();
  // Origin-aware factory snapshot — definition guards are re-registered with
  // `isFromDefinition=true` on the clone so `replace()` can still strip them
  // via `clearDefinitionGuards()`. External guards take the public lifecycle
  // API path so they survive `replace()` symmetric with the base.
  // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- guaranteed set after wiring
  const sourceLifecycleNamespace = sourceStore.lifecycleNamespace!;
  const { definition: definitionFactories, external: externalFactories } =
    sourceLifecycleNamespace.getFactoriesByOrigin();

  // ⚑ The caller's bag goes through the SAME door the constructor uses (#1860),
  // and the merge IS that door's walk (#1861). A spread FIRST would flatten
  // whatever the caller passed into a fresh literal before
  // `guardDependencyShape` ever saw it — leaving the check structurally vacuous with respect to the
  // argument it is meant to judge, so the door accepts a string, an array, a
  // class instance, a `Map` and an own getter that RUNS.
  // `cloneRouter` is the per-request SSR path (`createRequestScope` of
  // `@real-router/ssr-utils` and `startServerRouter` of
  // `@real-router/angular/ssr` forward an application's bag here unchanged), so
  // a spread first would turn a `Map` into `{}` and drop every dependency
  // without an error.
  const mergedDeps = { ...sourceDeps } as Record<string, unknown>;

  if (dependencies !== undefined) {
    ingestDependencies(dependencies, (key, value) => {
      // ⚠ `putField`, not `mergedDeps[key] = value`. This destination is an
      // ORDINARY literal (`{ ...sourceDeps }`), so it carries `Object.prototype`
      // and a bare `[[Set]]` of `"__proto__"` would dispatch into the inherited
      // setter and swap the prototype instead of storing (#1852). The spread it
      // replaced was immune for free — a spread DEFINES — so writing the loop
      // without this would have been a regression, not a refactor.
      putField(mergedDeps, key, value);
    });
  }

  // One read of the caller's slot, as for `logger` below, and after the
  // caller's bag, so these keys win over it.
  const dependencyOverrides = opts?.dependencyOverrides;

  if (dependencyOverrides !== undefined) {
    ingestDependencies(dependencyOverrides, (key, value) => {
      putField(mergedDeps, key, value);
    });
  }

  // The clone builds its OWN logger (isolation, #724) but INHERITS the base's
  // resolved config — frozen options don't carry `logger`, so without this the
  // clone would fall back to the default logger and lose the base's
  // callback/level. A per-request
  // `opts.logger` override (e.g. a traceId-bound callback) merges on top.
  //
  // ⚑ ONE read of the caller's slot (#1930). `CloneOptions` is unvalidated and
  // application-owned, so every read of it is a call into application code — and
  // a truthiness test plus a spread are two, deciding the branch on one answer
  // and shipping another. The local is what makes the clone keep the
  // per-request callback rather than falling back to the base's process-wide
  // sink, which is the isolation `createRequestScope` exists for.
  const loggerOverride = opts?.logger;
  const clonedLoggerConfig: Partial<LoggerConfig> = loggerOverride
    ? { ...loggerConfig, ...loggerOverride }
    : loggerConfig;

  // ⚑ Again, before the clone is built (#1859). The entry check, the walks of
  // both bags and the reads of `opts` above all run application code, and a
  // teardown in any of them would leave the clone built from the torn-down
  // router.
  refuseDisposed();

  // ⚑ The base's KEY, not its raw option (#1877). `urlParamsEncoding` is
  // supported input — a `toString`-backed value is legal — and building the
  // clone from `options` coerced it a SECOND time, so a drifting value gave the
  // clone a different encoding, and decoder, from its base. `createRequestScope`
  // clones per request, which is exactly where that lands.
  //
  // ⚑ And the base's resolved QUERY STRATEGIES, by the same rule as every other
  // slot in this literal: `urlParamsEncoding` (#1877), `limits` (#1880 / #1961),
  // `logger` (#1930), `queryParams` (#2171). A clone inherits what the base
  // resolved and re-reads nothing the caller still holds.
  //
  // ⚠ Re-validation refuses what is INVALID and cannot notice a value that is
  // merely DIFFERENT (#2032), so inheriting is what keeps a base and its clone
  // on one strategy. What it gives up is the clone re-running a refusal on a bag
  // its base already validated.
  //
  // ⚠ Consequence, the one #1877 names one paragraph up: the clone's
  // `getOptions().queryParams` carries the four declared names, so an unknown
  // key — a mis-spelled `arrayFromat` that `@real-router/validation-plugin`
  // reports on the BASE — is not in the clone's copy to report. Only the clone
  // honours the documented shape.
  //
  // ⚠ The clone's own `getOptions()` therefore reports the coerced key where the
  // base still reports the caller's value. That is a deliberate consequence, not
  // an oversight: only the clone honours the documented four-literal type.
  //
  // ⚑ No table: the constructor would register it under an empty root path, and
  // the one below goes in under the base's.
  //
  // ⚠ `undefined`, not `[]`: beside an empty table the constructor refuses
  // whatever route a string `defaultRoute` names.
  const newRouter = new RouterClass<Dependencies>(
    undefined,
    {
      ...options,
      // Conditional spread for `exactOptionalPropertyTypes`: the slot may be
      // absent, but never present-and-`undefined`.
      ...(sourceStore.matcherOptions?.queryParams !== undefined && {
        queryParams: sourceStore.matcherOptions.queryParams,
      }),
      logger: clonedLoggerConfig,
      // The base's RESOLVED limits, not its raw `options.limits` (#1880).
      // `createLimits`' spread re-invokes an accessor on the caller's bag, so
      // rebuilding from `options` gave a drifting getter a second answer and
      // the clone a different cap. These are already numbers.
      //
      // ⚠ Only the keys the base actually PASSED, resolved — not the whole
      // resolved bag. Substituting wholesale materialises the four unset
      // DEFAULTS into the clone's reported options, and that is not cosmetic:
      // `warnListeners: 1000` beside a SMALL `maxListeners` is a pair
      // `validation-plugin` refuses at install, so `cloneRouter` throws and
      // `createRequestScope` fails on EVERY request. Measured: 1 of 6 partial
      // bags, not all of them — `validators/options.ts` throws only when
      // `warnListeners > maxListeners > 0`, so it needs the base to have passed
      // a `maxListeners` under the 1000 default, and it needs the plugin
      // installed at all.
      //
      // ⚠ `limitKeys` — the base's SNAPSHOT of the names in core's copy of the
      // caller's bag (#1961). It is redundant with that copy, and kept
      // (#3066): `options.limits` is the same frozen copy, so
      // `Object.keys(options.limits)` here returns the same names. The COPY is
      // what keeps a `delete` on the caller's bag out of every later clone, and
      // its spread is what hides a NON-ENUMERABLE own key from the base and the
      // clone alike. Measured: reading `Object.keys(options.limits)` here, or
      // walking `sourceLimits` and filtering by `Object.hasOwn(options.limits,
      // key)`, leaves every functional cell green except the
      // captured-intrinsics authority, which asks for the captured form of the
      // call.
      //
      // The substitution's own two reads, `limitKeys` and `sourceLimits`,
      // invoke no accessor of the caller's bag, so #1880 still holds for the
      // VALUES: they all come from `sourceLimits`, which the base resolved once.
      //
      // ⚠ `Object.hasOwn`, NOT `key in sourceLimits`. `in` walks the prototype
      // chain, so it answers true for `"__proto__"`, `"constructor"`,
      // `"toString"` and every other `Object.prototype` member — a caller bag
      // built by `JSON.parse` can carry those as OWN keys, and they would have
      // been copied into the clone's reported options with an `Object.prototype`
      // MEMBER as the value: `Object.prototype` itself for `"__proto__"`, the
      // `Object` constructor for `"constructor"`, the native method for
      // `"toString"`. Measured: all three pass `in`, none passes `hasOwn`.
      //
      // ⚠ The nullish case is decided at the SNAPSHOT now, not here.
      // `limitKeys` is `undefined` exactly when the caller passed no bag, so
      // this skips the substitution for `undefined` AND for `null` — which is
      // the correct answer for `null` rather than a mere guard: `...options`
      // still carries it, and the clone resolves it to the same defaults the
      // base did. The gate this replaced had to say `!= null` rather than
      // `!== undefined` because `Object.keys(null)` THROWS, and a `!== undefined`
      // form made the clone, and only the clone, die on a config the base had
      // accepted: silent at construction, fatal per request inside
      // `createRequestScope`.
      ...(limitKeys !== undefined && {
        limits: Object.fromEntries(
          limitKeys
            .filter((key) => hasOwn(sourceLimits, key))
            .map((key) => [
              key,
              sourceLimits[key as keyof typeof sourceLimits],
            ]),
        ),
      }),
      // ⚠ The spread form is not stylistic — the three obvious alternatives were
      // each tried and each loses. `matcherOptions` and its `urlParamsEncoding`
      // are `| undefined` in the TYPE only (`createRoutesStore` has one caller,
      // always fed `deriveMatcherOptions(...)`, whose `snapshotEncodingKey`
      // returns a string on every path), so: a plain read fails TS2379 under
      // `exactOptionalPropertyTypes`; `?? "default"` adds an arm no test can
      // reach and drops branch coverage to 99.95%, which the 100% gate refuses;
      // a non-null assertion still yields `| undefined` and fails TS2379 too.
      // The spread's false arm is unreachable but costs no branch — v8 scores
      // `&&` as an operand pair, both hit.
      //
      // ⚠ It reads the field TWICE — guard, then value — which is structurally
      // the TOCTOU shape #1811 is about. It is safe HERE and only here: the
      // source is core-owned frozen plain data in a sealed slot, not a
      // caller-owned bag. Do not copy the pattern to a caller-owned source.
      ...(sourceStore.matcherOptions?.urlParamsEncoding !== undefined && {
        urlParamsEncoding: sourceStore.matcherOptions.urlParamsEncoding,
      }),
    },
    mergedDeps as Dependencies,
  );

  const newCtx = getInternals(newRouter);
  const newStore = newCtx.routeGetStore();
  // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- guaranteed set after wiring
  const newLifecycleNamespace = newStore.lifecycleNamespace!;

  // Copy the source config + store-level maps BEFORE re-registering guards
  // (#1331 review): the definition-guard factories re-executed below must
  // observe the fully-built clone (encoders/decoders/defaultParams/custom
  // fields), mirroring the constructor where flushPendingGuards runs after the
  // store is complete. EVERY RouteConfig sub-map goes through a single
  // enumeration so a newly added config field is carried over automatically
  // (#965) — and deliberately UNCOUNTED here: the enumeration carries a new
  // field on its own, so a number beside it would go stale while the code stayed
  // correct (#1548). resolvedForwardMap and routeCustomFields are store-level
  // (not part of RouteConfig) and stay explicit.
  assignConfigEntries(newStore.config, routeConfig);
  // ⚑ Through `adoptForwardState`, not a bare assign (#1800). The forward state
  // is TWO halves — the map and the derived `hasAnyForward` flag — and writing
  // only the first is not enough. The clone's store starts with no route, and
  // the table below is bare `{name, path, children}` with no `forwardTo`, so the
  // flag is `false`; installing the config behind it leaves `isActiveRoute`
  // answering `false` for every forwarding route on every clone — and
  // `createRequestScope` clones per request, so that is every SSR render.
  //
  // `Object.assign` stays INSIDE the call: it merges into the clone's own map
  // and returns it, so the clone keeps its own object. Passing
  // `resolvedForwardMap` directly would install the SOURCE's map by reference
  // and alias the two stores.
  adoptForwardState(
    newStore,
    Object.assign(newStore.resolvedForwardMap, resolvedForwardMap),
  );
  Object.assign(newStore.routeCustomFields, routeCustomFields);

  // The table goes in under the root path it stands under in the base (#1175).
  // The root path decides which URLs meet: under "" a table with both `~/login`
  // and `/login` is refused, and under "/app" the two are different URLs (#2570).
  // ⚠ Above the guard and plugin factories, which observe the fully-built clone.
  newStore.rootPath = sourceStore.rootPath;
  newStore.requestedRootPath = sourceStore.requestedRootPath;
  rebuildTreeInPlace(newStore, routes);

  const [definitionDeactivate, definitionActivate] = definitionFactories;
  const [externalDeactivate, externalActivate] = externalFactories;

  for (const [name, handler] of objectEntries(definitionDeactivate)) {
    newLifecycleNamespace.addCanDeactivate(name, handler, true);
  }

  for (const [name, handler] of objectEntries(definitionActivate)) {
    newLifecycleNamespace.addCanActivate(name, handler, true);
  }

  const lifecycle = getLifecycleApi(newRouter);

  for (const [name, handler] of objectEntries(externalDeactivate)) {
    lifecycle.addDeactivateGuard(name, handler);
  }

  for (const [name, handler] of objectEntries(externalActivate)) {
    lifecycle.addActivateGuard(name, handler);
  }

  // Plugin replay runs last and skips factories that a (contract-violating)
  // definition-guard factory already registered on the clone during the
  // re-compilation above — without the filter every clone would double-apply
  // such a plugin: once via the factory, once via this replay (#1331 review).
  const alreadyRegistered = new Set(newCtx.getCloneState().pluginFactories);
  const pluginsToReplay = pluginFactories.filter(
    (factory) => !alreadyRegistered.has(factory),
  );

  // Stryker disable next-line EqualityOperator: equivalent — `>= 0` is always true, but `usePlugin(...[])` with an empty spread is a no-op, so entering the block on an empty list behaves identically to skipping it. (ConditionalExpression stays live: `→false` skips a real plugin list and is killable.)
  if (pluginsToReplay.length > 0) {
    newRouter.usePlugin(...pluginsToReplay);
  }

  return newRouter;
}
