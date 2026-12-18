import { getPluginApi } from "@real-router/core/api";
import { adoptThenable } from "@real-router/core/utils";
import { areParamValuesEqual } from "@real-router/core/validation";
import { getHydrationState } from "@real-router/ssr-utils";

import { isDeferred } from "./defer.js";
import { ensureRegistryPromise } from "./deferRegistryClient.js";
import { clearStaleMark, staleMark } from "./staleRegistry.js";
import { ALL_SSR_MODES } from "./types.js";

import type {
  SsrLoaderFactoryMap,
  SsrLoaderFn,
  SsrLoaderPluginConfig,
  SsrMode,
  SsrModeConfig,
} from "./types.js";
import type {
  ContextNamespaceClaim,
  DefaultDependencies,
  Plugin,
  PluginFactory,
  State,
} from "@real-router/core";
import type { PluginApi } from "@real-router/core/api";
import type { Router } from "@real-router/core/types";

/** Captured like the deciding seven, but this one BUILDS the guarantee (#2072). */
const objectCreate = Object.create;

/** The reaction to a rejection the refusal has already reported. */
const ignoreRejection = (): undefined => undefined;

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

/** Every key of a channel decides. */
const everyKey = (): boolean => true;
const objectEntries = Object.entries;
const hasOwn = Object.hasOwn;

interface CompiledEntry<T> {
  /**
   * Pre-resolved mode for static `ssr` configs (undefined / boolean /
   * string). `null` marker means "function-form resolver — must call
   * `resolveMode(modeFn, state, …)` at navigation time". Pre-computing
   * skips the `resolveMode` walk on every `start()` + every stale-flag
   * leave handler invocation for the common static-config case.
   */
  staticMode: SsrMode | null;
  /**
   * Function-form mode resolver. Defined ONLY when `obj.ssr` is a
   * function; `undefined` for static forms (where `staticMode` is
   * authoritative). Kept as a typed field rather than reusing the
   * raw `obj.ssr` so the prepareEntry call site avoids a `typeof`
   * branch per navigation.
   */
  modeFn: ((state: State) => SsrMode) | undefined;
  loader: SsrLoaderFn<T> | undefined;
}

/**
 * Refuses what a route's loader factory answered unless it is a function, as
 * core's `compileGuardFactory` refuses a guard factory's answer: a function is
 * the loader and is not read, and an async function written in place of the
 * factory answers a thenable, adopted by core's rule and consumed — the
 * refusal reports it (#3113).
 */
function assertLoaderAnswer(
  answer: unknown,
  name: string,
  errorPrefix: string,
): void {
  if (typeof answer === "function") {
    return;
  }

  const pending = adoptThenable(answer);

  if (pending !== undefined) {
    pending.catch(ignoreRejection);

    throw new TypeError(
      `${errorPrefix} Async loader factories are not supported: the factory for route "${name}" returned a thenable. A loader factory returns its loader synchronously; an async loader is the function it returns.`,
    );
  }

  throw new TypeError(
    `${errorPrefix} factory for route "${name}" must return a function`,
  );
}

/**
 * Compile a `SsrLoaderFactoryMap` into a `Map<name, CompiledEntry>`.
 *
 * Kept out of `createSsrLoaderPlugin` so the main function reads top-down:
 * claims are acquired, compilation runs against this helper, and any throw
 * bubbles to the shared `rollback()` path.
 *
 * The compile step is pure — it touches no router state other than via the
 * caller-provided `router` + `getDependency` arguments.
 *
 * ⚑ Own keys on BOTH axes (#1835). `Object.entries` walks the route map, and
 * `hasOwn` gates each entry's `loader` / `ssr`. Both halves are load-bearing:
 * enumerating the map by own key says nothing about how a field is read off an
 * entry, and a member read dispatches into the chain.
 *
 * Mode pre-resolution: static `ssr` forms (`undefined` / boolean / string)
 * are resolved here at compile time and cached as `staticMode`. The
 * runtime path in `prepareEntry` then reuses the cached value on every
 * `start()` and leave-handler invocation, skipping the
 * `resolveMode` if/else chain. Function-form `ssr` keeps a typed
 * `modeFn` for per-navigation evaluation.
 */
function compile<
  T,
  Dependencies extends DefaultDependencies = DefaultDependencies,
>(
  loaders: SsrLoaderFactoryMap<T, SsrMode, Dependencies>,
  router: Router<Dependencies>,
  getDependency: <K extends keyof Dependencies>(key: K) => Dependencies[K],
  errorPrefix: string,
  allowed: readonly SsrMode[],
): Map<string, CompiledEntry<T>> {
  const compiled = new Map<string, CompiledEntry<T>>();

  for (const [name, raw] of objectEntries(loaders)) {
    const obj = typeof raw === "function" ? { loader: raw } : raw;

    let loader: SsrLoaderFn<T> | undefined;

    // ⚑ Own key, not a member read (#1835). `obj` is either the caller's own
    // config object or — for the short form — a fresh literal whose prototype
    // is `Object.prototype`; both dispatch `obj.loader` into the chain, and the
    // validator's unexpected-key loop enumerates OWN keys, so an inherited
    // `loader` passes the check and then supplies the route's loader.
    if (hasOwn(obj, "loader") && obj.loader !== undefined) {
      const fn = obj.loader(router, getDependency);

      assertLoaderAnswer(fn, name, errorPrefix);
      loader = fn;
    }

    // Pre-resolve static modes; defer function-form to navigation-time.
    // The `resolveMode` runtime helper still validates function-form
    // returns AND any forms that the validator passed but createSsrLoaderPlugin's
    // narrower `allowedModes` rejects (consumer-specific allow-list).
    let staticMode: SsrMode | null = null;
    let modeFn: ((state: State) => SsrMode) | undefined;

    // Own key for the same reason as `loader` above (#1835). The short form is
    // the sharper half: its `obj` is a literal this function just built, so an
    // inherited `ssr` is read off an object the caller never supplied.
    const ssr = hasOwn(obj, "ssr") ? obj.ssr : undefined;

    if (typeof ssr === "function") {
      modeFn = ssr;
    } else {
      // Static — undefined/true/false/string. Pass a synthetic state;
      // resolveMode ignores `state` for non-function forms.
      staticMode = resolveMode(
        ssr,
        SYNTHETIC_STATE,
        allowed,
        errorPrefix,
        name,
      );
    }

    compiled.set(name, { staticMode, modeFn, loader });
  }

  return compiled;
}

// Placeholder state for compile-time static-mode resolution. The
// resolveMode function reads `state` only for the function-form branch,
// so any non-null reference works for the static branches. Kept module-
// level so all compile() calls share one allocation.
const SYNTHETIC_STATE = {
  name: "",
  params: {},
  path: "",
  transition: {
    phase: "activating",
    reason: "success",
    segments: { deactivated: [], activated: [], intersection: "" },
  },
  context: {},
} as unknown as State;

/**
 * Does one channel of the hydration payload describe the same channel of the
 * state being committed?
 *
 * ⚑ Each value compares by core's `areParamValuesEqual`, the rule
 * `areStatesEqual` uses, so this check and core agree on what one state is
 * (#2918): `9` agrees with `"9"`, and an object value compares by its key.
 *
 * ⚠ An object core has no key for, a `Set` among them, compares by identity,
 * so it never agrees: the client decodes its own.
 *
 * ⚠ A value whose type the serializer changes agrees only under a serializer
 * pair that revives it. JSON gives a `Date` back as its ISO string, and an
 * object never equals a scalar; devalue's pair, `serialize` on
 * `serializeRouterState` with `deserialize` on `hydrateRouter`, gives it back
 * as a `Date`.
 *
 * ⚠ An ABSENT channel is "no keys", not a mismatch. `hydrateRouter`'s object
 * source is declared `{ path: string }` and widened by a cast, so a hand-built
 * payload for a route with no params legitimately carries neither bag. A
 * channel that is PRESENT and not a plain object describes nothing and does
 * not agree.
 *
 * `counts` picks the keys that decide; every key does by default.
 */
function channelAgrees(
  payloadChannel: unknown,
  committed: Record<string, unknown>,
  counts: (key: string) => boolean = everyKey,
): boolean {
  const keys = objectKeys(committed).filter((key) => counts(key));

  // An ABSENT channel carries no keys, so it describes a state that has none.
  if (payloadChannel === undefined || payloadChannel === null) {
    return keys.length === 0;
  }

  // Present and not a plain object — an array or a primitive describes no
  // channel at all. Worth its own term: `Object.keys([])` is empty, so a bare
  // `[]` would otherwise agree with a route that declares nothing.
  if (typeof payloadChannel !== "object" || Array.isArray(payloadChannel)) {
    return false;
  }

  const bag = payloadChannel as Record<string, unknown>;
  const bagKeys = objectKeys(bag).filter((key) => counts(key));

  if (keys.length !== bagKeys.length) {
    return false;
  }

  // ⚑ Membership in the LIST the count produced, not a second question about
  // the bag (#2064). `objectKeys` is own AND enumerable while `hasOwn` is own
  // ONLY, so the two disagree on exactly the keys the count refuses to see.
  //
  // ⚠ The #1835 own-key rule is not traded away for it: `Object.keys` excludes
  // an inherited key too. `hydration-identity-2060` owns both claims — a row
  // per shape.
  return keys.every(
    (key) =>
      bagKeys.includes(key) && areParamValuesEqual(bag[key], committed[key]),
  );
}

/**
 * The four fields of a hydration payload the plugin reads, each read once, so
 * that the value deciding reuse is the one written and the one reported.
 *
 * ⚠ Typed `unknown`, and the widening is load-bearing. The scratchpad's
 * declared type is a CAST — `hydrateRouter` widens a `{ path: string }`
 * object-source into `SerializedRouterState` (#762) — so what arrives is
 * whatever the payload carried.
 */
interface HydrationPayload {
  readonly name: unknown;
  readonly params: unknown;
  readonly search: unknown;
  readonly context: unknown;
}

/** The four fields the plugin decides on, each read once (#2911). */
function payloadOf(hydration: HydrationPayload): HydrationPayload {
  return {
    name: hydration.name,
    params: hydration.params,
    search: hydration.search,
    context: hydration.context,
  };
}

/**
 * Whether the payload answers for the state `completeHydration()` moves the
 * router to (#3234): the same route, the same params, the same value for each
 * query key the route declares and each key named like one of its path slots,
 * and an answer for `namespace`. Any other query key decides nothing.
 */
function answersCompletion(
  api: PluginApi,
  payload: HydrationPayload,
  state: State,
  namespace: string,
): boolean {
  const { name } = state;

  if (payload.name !== name || !channelAgrees(payload.params, state.params)) {
    return false;
  }

  const counted = new Set([
    ...api.getDeclaredQueryNames(name),
    ...api.getUrlParams(name),
  ]);
  const { context } = payload;

  return (
    channelAgrees(payload.search, state.search, (key) => counted.has(key)) &&
    typeof context === "object" &&
    context !== null &&
    hasOwn(context, namespace)
  );
}

/**
 * Why the hydration payload does not answer for the state being committed —
 * empty when it does, and only then is it used. Each entry is one reason, in
 * the words the warning prints (#2911).
 *
 * ⚑ The payload must describe the state being COMMITTED, not merely name its
 * route (#2060). `hydrateRouter` starts the router at the payload's `path`, so
 * a payload whose own `params` / `search` disagree with the result of matching
 * that path describes a different state and is not this route's answer.
 *
 * ⚠ This closes the half a payload gives away, and only that half. A payload
 * whose envelope is self-consistent while its `context` was built for another
 * state — a server caching payloads by route name — is structurally
 * indistinguishable here: the disagreement lives entirely in opaque data. That
 * residual is a CONTRACT, stated in each plugin's CLAUDE.md: build the payload
 * for the state you hydrate.
 *
 * ⚠ The contract holds a condition for an object value, which `channelAgrees`
 * states: a value whose type the serializer changes, a `Date` under JSON,
 * agrees only under a pair that revives it.
 */
function hydrationMisses(
  payload: HydrationPayload,
  state: State,
  namespace: string,
): string[] {
  const { name, context } = payload;

  // A payload built for another route answers for nothing on this one, so the
  // rest of it is not asked about.
  if (name !== state.name) {
    return [
      typeof name === "string"
        ? `it names route "${name}"`
        : "it names no route",
    ];
  }

  const misses: string[] = [];

  if (!channelAgrees(payload.params, state.params)) {
    misses.push("its params differ from the ones its path commits");
  }

  if (!channelAgrees(payload.search, state.search)) {
    misses.push("its search differs from the one its path commits");
  }

  // ⚑ A non-null OBJECT — the whole class, not `undefined` alone (#762,
  // #1835). `null` is what a server emits for "no context", and `Object.hasOwn`
  // throws on it, in an interceptor that runs POST-COMMIT: a throw there leaves
  // the router active over a half-populated context while `hydrateRouter`
  // rejects.
  if (typeof context !== "object" || context === null) {
    misses.push("it carries no context");
  } else if (!hasOwn(context, namespace)) {
    // ⚑ `Object.hasOwn`, not `in` (#1838). The context arrives from
    // `JSON.parse`, so its prototype is `Object.prototype`, and the namespace
    // is a developer-chosen string: `"toString" in context` is true, and its
    // value is a FUNCTION a plugin with that namespace would read as the
    // server's answer.
    //
    // "Scratchpad presence wins": an own `undefined` still counts as the
    // server's answer. `hasOwn` keeps it exactly; `!== undefined` would not.
    misses.push(`its context carries no "${namespace}"`);
  }

  return misses;
}

function rejectMode(
  value: unknown,
  allowed: readonly SsrMode[],
  prefix: string,
  route: string,
): never {
  throw new TypeError(
    `${prefix} mode "${String(value)}" is not allowed for route "${route}". Allowed: ${allowed.join(", ")}`,
  );
}

function resolveMode(
  ssr: SsrModeConfig | undefined,
  state: State,
  allowed: readonly SsrMode[],
  prefix: string,
  route: string,
): SsrMode {
  if (ssr === undefined || ssr === true) {
    return "full";
  }

  // `ssr: false` always means client-only. Both consumers of this factory
  // (ssr-data-plugin: all modes; rsc-server-plugin: ["full", "client-only"])
  // permit client-only, so no reachable config rejects it here and a defensive
  // `if (!allowed.includes("client-only")) reject` would be unreachable — union
  // coverage across both plugins (#809).
  if (ssr === false) {
    return "client-only";
  }

  // ⚠ Read through an `unknown` view: `SsrModeResolver<M> = (state) => M` says a
  // resolver returns a string, and that type binds TypeScript callers and nobody
  // else. Typed as declared, both checks below read as impossible — which is
  // precisely the type this distrusts.
  const value: unknown = typeof ssr === "function" ? ssr(state) : ssr;

  // ⚑ Reachable only from a resolver (#1918): the static booleans return two
  // branches up, so a boolean here came out of a call. The refusal is what the
  // type contracts; the message is what makes the rule legible — `ssr: false`
  // works and `ssr: () => false` does not, and a list of allowed strings alone
  // never mentions the static slot.
  if (typeof value === "boolean") {
    throw new TypeError(
      `${prefix} the \`ssr\` resolver for route "${route}" returned ${value}. A resolver must return an SsrMode string (${allowed.join(", ")}); booleans are a shorthand for the static slot — write \`ssr: ${value}\` instead.`,
    );
  }

  if (
    typeof value !== "string" ||
    !(allowed as readonly string[]).includes(value)
  ) {
    rejectMode(value, allowed, prefix, route);
  }

  return value as SsrMode;
}

export function createSsrLoaderPlugin<
  T,
  Dependencies extends DefaultDependencies = DefaultDependencies,
>(
  loaders: SsrLoaderFactoryMap<T, SsrMode, Dependencies>,
  config: SsrLoaderPluginConfig,
): PluginFactory<Dependencies> {
  if (
    (config.deferredNamespace !== undefined) !==
    (config.deferredKeysNamespace !== undefined)
  ) {
    throw new TypeError(
      `${config.errorPrefix} \`deferredNamespace\` and \`deferredKeysNamespace\` must be set together`,
    );
  }

  // Bundle the two namespace strings into a single nullable object so
  // downstream code narrows via `if (deferredConfig !== null)` instead
  // of the `config.deferredNamespace!` non-null assertion that TS can't
  // derive from the XOR check above.
  const deferredConfig =
    config.deferredNamespace === undefined ||
    config.deferredKeysNamespace === undefined
      ? null
      : {
          valueNamespace: config.deferredNamespace,
          keysNamespace: config.deferredKeysNamespace,
        };

  return (router, getDependency): Plugin => {
    if (config.registered.has(router)) {
      throw new Error(
        `${config.errorPrefix} is already registered on this router — a clone already carries the plugins of its base router`,
      );
    }

    const api = getPluginApi(router);
    const allowed = config.allowedModes ?? ALL_SSR_MODES;

    // Sequential claim acquisition with all-or-nothing rollback: a claim
    // collision, or a loader factory that throws or returns a non-function,
    // releases every claim acquired so far and rethrows.
    const acquired: ContextNamespaceClaim[] = [];
    const claim = (namespace: string): ContextNamespaceClaim => {
      const handle = api.claimContextNamespace(namespace);

      acquired.push(handle);

      return handle;
    };
    const rollback = (): void => {
      for (const held of acquired) {
        held.release();
      }
    };

    let dataClaim: ContextNamespaceClaim;
    let modeClaim: ContextNamespaceClaim;
    let deferredClaims: {
      value: ContextNamespaceClaim;
      keys: ContextNamespaceClaim;
    } | null = null;
    let compiled: Map<string, CompiledEntry<T>>;
    // One object per plugin instance, i.e. per router. Identity is all it is
    // for — the deferred registry compares it and never reads it (#2061).
    const registryClaimant: object = {};

    try {
      dataClaim = claim(config.namespace);
      modeClaim = claim(config.modeNamespace);

      if (deferredConfig !== null) {
        deferredClaims = {
          value: claim(deferredConfig.valueNamespace),
          keys: claim(deferredConfig.keysNamespace),
        };
      }

      compiled = compile(
        loaders,
        router,
        getDependency,
        config.errorPrefix,
        allowed,
      );
    } catch (error) {
      rollback();

      throw error;
    }

    // Hot path on every successful start() / subscribeLeave refresh. A plain
    // value goes straight to `dataClaim.write` with no wrapper object; a
    // defer payload adds one `objectKeys(...)` array per call.
    const writeLoaderResult = (state: State, value: T): void => {
      if (isDeferred(value) && deferredClaims === null) {
        throw new TypeError(
          `${config.errorPrefix} the loader for route "${state.name}" returned a defer() payload, but this plugin has no deferred channel`,
        );
      }

      if (deferredClaims !== null && isDeferred(value)) {
        // ⚑ The shape is checked before the first write, so a rejection here
        // leaves no partial write behind (#1835). `isDeferred` answers on the
        // brand alone, and this branch commits to three claims — ordering the
        // check ahead of them is what makes the three atomic.
        // ⚠ Same widening as the hydration branch: `isDeferred` answers on the
        // BRAND, so the declared `deferred` object is a promise the type makes
        // and the value need not keep.
        const deferred: unknown = value.deferred;

        if (typeof deferred !== "object" || deferred === null) {
          throw new TypeError(
            `${config.errorPrefix} deferred payload for route "${state.name}" must carry a \`deferred\` object`,
          );
        }

        const keys = objectKeys(deferred);

        dataClaim.write(state, value.critical);
        deferredClaims.value.write(state, value.deferred);
        deferredClaims.keys.write(state, keys);

        return;
      }

      dataClaim.write(state, value);
    };

    const reconstructDeferredFromHydration = (
      state: State,
      hydrated: Record<string, unknown>,
    ): void => {
      if (deferredConfig === null || deferredClaims === null) {
        return;
      }

      // ⚑ Own key (#1835). The scratchpad comes from `JSON.parse`, so its
      // prototype is `Object.prototype`, and the keys namespace is a
      // developer-chosen string — an inherited array passes `Array.isArray`
      // and reconstructs promises the server never sent.
      if (!hasOwn(hydrated, deferredConfig.keysNamespace)) {
        return;
      }

      const keysRaw = hydrated[deferredConfig.keysNamespace];

      if (!Array.isArray(keysRaw)) {
        return;
      }

      const keys = keysRaw.filter(
        (key): key is string =>
          typeof key === "string" &&
          // Defensive: drop reserved keys that would corrupt the prototype
          // chain when assigned via `[key] = …`. `{ __proto__: x }` literal
          // does the same thing and would trigger the setter on the fresh
          // object below — turning useDeferred("then") into a function ref
          // pulled from Promise.prototype. With a null-prototype object
          // (below) `__proto__` is just a property, but skipping these
          // keys outright keeps the surface predictable.
          key !== "__proto__" &&
          key !== "constructor" &&
          key !== "prototype",
      );

      if (keys.length === 0) {
        return;
      }

      // Null-prototype object so `[key] = …` cannot trigger the
      // `Object.prototype.__proto__` setter, even if the filter above is
      // bypassed by future refactors.
      const promises = objectCreate(null) as Record<string, Promise<unknown>>;

      for (const key of keys) {
        // `registryClaimant` is this plugin instance's identity (#2061). The
        // registry is page-global and keyed by the bare name, so passing it is
        // what lets a second router on the same page be told apart from this
        // one asking again.
        promises[key] = ensureRegistryPromise(key, registryClaimant);
      }

      deferredClaims.value.write(state, promises);
      deferredClaims.keys.write(state, keys);
    };

    // The payload's answer becomes the state's: the namespace value, and the
    // deferred channel rebuilt from the keys it carries.
    const writePayloadAnswer = (
      state: State,
      payload: HydrationPayload,
    ): void => {
      const context = payload.context as Record<string, unknown>;

      dataClaim.write(state, context[config.namespace]);
      reconstructDeferredFromHydration(state, context);
    };

    // Shared between start interceptor (SSR boot path) and subscribeLeave
    // handler (CSR revalidation path). Returns the compiled entry only
    // when:
    //   1. the route is registered in this plugin's loaders map, AND
    //   2. the resolved mode is NOT "client-only".
    // In both successful cases the mode marker is published to
    // `state.context[modeNamespace]` BEFORE returning. Callers then own
    // the loader-invocation strategy (start path also checks the hydration
    // scratchpad; leave path gates on `entry.loader !== undefined`).
    const prepareEntry = (state: State): CompiledEntry<T> | null => {
      const entry = compiled.get(state.name);

      if (!entry) {
        return null;
      }

      // Static forms (the common case) — staticMode was pre-resolved at
      // compile time, skip the resolveMode if/else walk per navigation.
      // Function-form path: invoke modeFn with the resolved state and
      // re-validate via resolveMode (catches a resolver returning a
      // foreign string at runtime).
      const mode =
        entry.staticMode ??
        resolveMode(
          entry.modeFn,
          state,
          allowed,
          config.errorPrefix,
          state.name,
        );

      modeClaim.write(state, mode);

      if (mode === "client-only") {
        return null;
      }

      return entry;
    };

    const removeStartInterceptor = api.addInterceptor(
      "start",
      async (next, path) => {
        const state = await next(path);
        const entry = prepareEntry(state);

        if (entry === null) {
          return state;
        }

        const { loader } = entry;
        const hydrationState = getHydrationState(router);

        if (hydrationState !== null) {
          const payload = payloadOf(hydrationState);
          const misses = hydrationMisses(payload, state, config.namespace);

          if (misses.length === 0) {
            writePayloadAnswer(state, payload);

            return state;
          }

          // A payload the plugin does not use falls through to the loader
          // rather than throwing: a throw would land POST-COMMIT, the shape
          // #1835 removed one branch over. An entry without a loader replaces
          // nothing, so it has nothing to report.
          //
          // ⚑ The warning comes BEFORE the loader runs, so a loader that never
          // settles is explained (#2911).
          if (loader !== undefined) {
            api.logger.warn(
              config.loggerContext,
              `hydrateRouter: the payload is not used for route "${state.name}" — ${misses.join("; ")}. The loader runs, and start() waits for it.`,
              {
                payload: {
                  name: payload.name,
                  params: payload.params,
                  search: payload.search,
                },
                committed: {
                  name: state.name,
                  params: state.params,
                  search: state.search,
                },
              },
            );
          }
        }

        if (loader !== undefined) {
          // Two-channel loader target (RFC-4 M2 / #1548): path in `params`,
          // query in `search`.
          writeLoaderResult(
            state,
            await loader({ params: state.params, search: state.search }),
          );
        }

        return state;
      },
    );

    // The navigations carrying a refresh, each with the stale mark its loader
    // answered — keyed by the `context` of the navigation it was written to.
    const refreshes = new WeakMap<object, number>();

    // CSR revalidation channel for `invalidate(router, namespace)`.
    // Runs in the awaited LEAVE_APPROVE phase so fresh data lands on
    // `nextRoute.context` before `TRANSITION_SUCCESS` fires.
    // The flag is cleared when a navigation carrying a refresh commits — a
    // navigation refused or cancelled after its leave never shows the data,
    // and it preserves the flag for retry, as no-entry / client-only ones do.
    const removeLeaveListener = router.subscribeLeave(
      async ({ nextRoute, signal }) => {
        // ⚑ The mode marker is published on EVERY navigation to a route with
        // an entry, ahead of the staleness gate (#1915). `getSsrDataMode`'s
        // `?? "full"` fallback means "this route has no plugin entry"; without
        // a write here it speaks for routes that HAVE one too, so a route
        // declared `ssr: false` answers `"full"` after any client navigation
        // and the documented `mode === "client-only"` branch never fires.
        //
        // This listener runs on every navigation regardless — it returns early
        // one line down — so the cost is a `Map.get`, a `claim.write`, and,
        // for the function form only, the resolver call the docs already
        // describe as per-navigation.
        const entry = prepareEntry(nextRoute);
        const hydrationState = getHydrationState(router);

        // `completeHydration()` moves the router to the address with the
        // payload deposited, and marks its commit (#3234). The state it moves
        // to takes the payload's answer when the payload answers for it, and
        // the loader's otherwise, as a start at the address would. Another
        // navigation the deposit outlives — one made while the start runs, or
        // one that supersedes the step — is an ordinary one.
        if (
          hydrationState !== null &&
          nextRoute.context.hydration?.completes === true
        ) {
          if (entry === null) {
            return;
          }

          const payload = payloadOf(hydrationState);

          if (answersCompletion(api, payload, nextRoute, config.namespace)) {
            writePayloadAnswer(nextRoute, payload);

            return;
          }

          if (entry.loader === undefined) {
            return;
          }

          // A navigation that supersedes this one discards `nextRoute`, so a
          // write after the abort reaches nothing.
          const data = await entry.loader(
            { params: nextRoute.params, search: nextRoute.search },
            { signal },
          );

          writeLoaderResult(nextRoute, data);

          return;
        }

        const mark = staleMark(router, config.namespace);

        if (mark === undefined) {
          return;
        }

        if (entry?.loader === undefined) {
          return;
        }

        // Pass the navigation's signal so cancellation-aware loaders can
        // abort their in-flight work (fetch, DB query, etc.) when a newer
        // navigation supersedes this one. The post-await `signal.aborted`
        // check below remains as the final gate — loaders that ignore the
        // signal still benefit from the cancel-safety contract (#605).
        const data = await entry.loader(
          { params: nextRoute.params, search: nextRoute.search },
          { signal },
        );

        if (signal.aborted) {
          return;
        }

        // ⚑ `writeLoaderResult` can throw — a branded payload with no
        // `deferred` bag, or one handed to a plugin with no deferred channel —
        // and the throw rejects this navigation, which then never commits: the
        // flag stays for the next attempt (#1916).
        writeLoaderResult(nextRoute, data);
        refreshes.set(nextRoute.context, mark);
      },
    );

    config.registered.add(router);

    return {
      onTransitionSuccess(toState) {
        const mark = refreshes.get(toState.context);

        if (mark !== undefined) {
          clearStaleMark(router, config.namespace, mark);
        }
      },

      teardown() {
        config.registered.delete(router);
        removeStartInterceptor();
        removeLeaveListener();
        dataClaim.release();
        modeClaim.release();
        deferredClaims?.value.release();
        deferredClaims?.keys.release();
      },
    };
  };
}
