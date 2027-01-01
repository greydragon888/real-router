// packages/persistent-params-plugin/src/plugin.ts

import { UNKNOWN_ROUTE } from "@real-router/core";
import { putField } from "@real-router/core/utils";

import { ERROR_PREFIX } from "./constants";
import { extractOwnParams, mergeParams } from "./param-utils";
import { isSameStoredValue, storedValueOf } from "./stored-value";

import type { Params, SearchParams, State, Plugin } from "@real-router/core";
import type { PluginApi } from "@real-router/core/api";

/** Captured like the deciding seven, but this one BUILDS the guarantee (#2073). */
const freeze = Object.freeze;

/**
 * Intrinsic captured at module load (#1971).
 *
 * ⚑ It DECIDES — it answers "what is on this object" for a value this module
 * did not build, so read off the live global it is the weakest point of every
 * check built on it. `guards.ts` states the doctrine and its measurement: one
 * naive `Object.hasOwn` polyfill walked straight through five sibling readers
 * while the single captured guard held.
 *
 * ⚠ Capture narrows the window from "any time after boot" to "before this module
 * loads". It does not close it — a shim evaluated ahead of core still wins
 * (#1798), which is the doctrine's own caveat and travels with it.
 */
const hasOwn = Object.hasOwn;

export class PersistentParamsPlugin {
  readonly #api: PluginApi;
  readonly #paramNamesSet: ReadonlySet<string>;
  readonly #originalRootPath: string;
  readonly #removeForwardStateInterceptor: () => void;
  readonly #claim: {
    write: (state: State, value: Readonly<Params>) => void;
    release: () => void;
  };

  #persistentParams: Readonly<Params>;

  constructor(
    api: PluginApi,
    persistentParams: Readonly<Params>,
    paramNamesSet: ReadonlySet<string>,
    originalRootPath: string,
  ) {
    this.#api = api;
    this.#persistentParams = persistentParams;
    this.#paramNamesSet = paramNamesSet;
    this.#originalRootPath = originalRootPath;
    this.#claim = api.claimContextNamespace("persistentParams");

    try {
      api.setRootPath(`${originalRootPath}?${[...paramNamesSet].join("&")}`);
    } catch (error) {
      // A table that carries a tracked key in its path channel (#2572). Core
      // refuses the root path before it changes it, so there is none to restore.
      throw new Error(
        `${ERROR_PREFIX} Failed to initialize: ${(error as Error).message}`,
        { cause: error },
      );
    }

    this.#removeForwardStateInterceptor = api.addInterceptor(
      "forwardState",
      (next, routeName, routeParams, routeSearch) => {
        // Forward both channels through the chain (RFC-4 M2 / #1548) so a
        // downstream search-schema interceptor still sees the matched query on
        // the URL→State path, then inject the persistent params into the QUERY
        // channel of the result — the channel this plugin itself declared them
        // in (`setRootPath("?a&b")` above), never the path bag (#1563).
        const result = next(routeName, routeParams, routeSearch);

        return {
          ...result,
          search: this.#forwardStateSearch(
            result.name,
            result.search,
            result.params,
          ),
        };
      },
    );
  }

  getPlugin(): Plugin {
    return {
      onTransitionSuccess: (toState) => {
        this.#onTransitionSuccess(toState);
      },
      teardown: () => {
        this.#teardown();
      },
    };
  }

  // forwardState phase (runs first in buildNavigateState). Injects persistent
  // params into the target state's QUERY channel (#1563). A removal request
  // (`{ key: undefined }`) is honoured for THIS transition by `mergeParams`,
  // which treats `undefined` as a delete. It is NOT applied to the snapshot
  // here: this runs before the deactivation/activation guards, so a rejected or
  // cancelled transition must leave the param intact (#803). The stored value is
  // cleared in #onTransitionSuccess, against the state that actually committed.
  #forwardStateSearch(
    routeName: string,
    search: SearchParams,
    params: Params,
  ): SearchParams {
    const safeSearch = extractOwnParams(search);
    const safeParams = extractOwnParams(params);
    const merged = mergeParams(this.#persistentParams, safeSearch);

    // No value is checked here (#3159). The query bag is core's channel, and
    // whatever it carries for a tracked key — `?a` parses to `null`, `?a=1&a=2`
    // to an array, and code may pass a `Date` — commits as it does in bare
    // core; `#onTransitionSuccess` decides what is stored. The path bag is the
    // route's (#2939): it is consulted only for a removal marker, under a name
    // the query bag does not carry and the route gives no default as a path
    // param. A state made of nothing holds those defaults: it is given a path,
    // so no URL is printed and no callback of the route runs. What the root path
    // declares has no say in it (#3165).
    for (const key of this.#paramNamesSet) {
      if (
        !hasOwn(safeSearch, key) &&
        hasOwn(safeParams, key) &&
        safeParams[key] === undefined &&
        !hasOwn(this.#api.makeState(routeName, {}, {}, "/").params, key)
      ) {
        // A removal spelled in the PATH bag. Core does not read an
        // undefined-valued key as a channel error — it refuses a declared query
        // name there only when it carries a VALUE — so the request is honoured
        // as the request it is, and the injected twin stands down for this
        // transition. `mergeParams` has already applied the same marker when it
        // arrives in the query bag. Where the route has a default for the name,
        // the `undefined` asks for that default (#2939); a path slot that has
        // none fails the build of the URL whatever this answers.
        delete merged[key];
      }
    }

    return merged;
  }

  #onTransitionSuccess(toState: State): void {
    // A committed UNKNOWN_ROUTE state is not a navigation intent (#1676). Core
    // hand-builds the 404 with BOTH channels empty — the path matched no route,
    // so there is no route to declare where its keys belong — while keeping the
    // `path` that still carries the query. Absence there says nothing about what
    // the caller wanted, unlike the `navigate(…, { key: undefined })` the removal
    // branch below is written for, so the snapshot passes through untouched.
    //
    // Reading it as a removal would clear the stored values on every channel
    // that commits a 404 — among them `start()` on an unmatched path, a popstate
    // onto a dead link, a direct `router.navigateToNotFound()`, and `replace()`
    // dropping the active route (#1674). The snapshot is
    // still published, so a 404 page reads the same
    // `state.context.persistentParams` as any other route.
    if (toState.name === UNKNOWN_ROUTE) {
      this.#claim.write(toState, this.#persistentParams);

      return;
    }

    let newParams: Params | undefined;

    for (const key of this.#paramNamesSet) {
      // Persistent params are QUERY params (declared on the root path as
      // `?a&b`), so the committed value is read from `toState.search` alone.
      // A tracked name in `toState.params` is never that value: while the root
      // declares the name, core's channel guard admits it there only as a path
      // slot of the route (`/orgs/:org`), and the slot's value is the route's
      // (#2939).
      //
      // ⚑ The `hasOwn` gate is load-bearing: on a key the state does not
      // carry, `toState.search[key]` reads through to `Object.prototype`, and
      // a value an application puts there under a tracked name (#1852) would
      // be stored as a committed one.
      const value = storedValueOf(
        hasOwn(toState.search, key) ? toState.search[key] : undefined,
      );
      // A key the branch below cleared is absent from the snapshot and still
      // tracked, so its read is gated for the same reason.
      const stored = hasOwn(this.#persistentParams, key)
        ? this.#persistentParams[key]
        : undefined;

      if (value === undefined) {
        // A tracked param is absent from the committed state — an explicit
        // removal (`navigate({ key: undefined })`, applied as a delete by
        // mergeParams for this transition), a value an outer `forwardState`
        // interceptor strips (search-schema-plugin), or a state committed past
        // the forwardState seam: a history step under browser-, hash- and
        // memory-plugin restores the entry's recorded state through
        // navigateToState. Or it holds a value no query string carries, from
        // code, a route's codec or a schema that coerces it (#3159). The
        // stored value follows the committed state and is cleared HERE, so a
        // rejected/cancelled transition never drops it (#803). The key stays
        // tracked: a later commit that carries a storable value stores it
        // again (#3158).
        if (stored !== undefined) {
          newParams ??= { ...this.#persistentParams };
          delete newParams[key];
        }

        continue;
      }

      if (!isSameStoredValue(stored, value)) {
        newParams ??= { ...this.#persistentParams };
        // ⚑ `putField` is load-bearing: a cleared key is absent from
        // `{ ...snapshot }`, so a plain `[[Set]]` on it reaches an
        // `Object.prototype` member of the same name (#1852).
        // `computed-key-write-1852.test.ts` holds the set → clear → set cells.
        putField(newParams, key, value);
      }
    }

    if (newParams) {
      this.#persistentParams = freeze(newParams);
    }

    this.#claim.write(toState, this.#persistentParams);
  }

  #teardown(): void {
    this.#removeForwardStateInterceptor();
    this.#claim.release();

    /* v8 ignore start -- @preserve: setRootPath throws RouterError(ROUTER_DISPOSED) during router.dispose() */
    try {
      // ⚠ The return value is IGNORED, and that is a known residual rather than
      // an oversight. Core gives `setRootPath` a `boolean` precisely because a
      // refusal here is a `logger.error` and a `false`, not a throw — so the
      // `catch` below cannot see it, and a `teardown()` cannot wait for the
      // navigation the way the message asks: the plugin will never be called
      // again. It does not bite TODAY because core scopes the refusal to the
      // root's PATH half and these keys are a query-only declaration, so this
      // restore always lands. It would bite a plugin stacked on top of a path
      // prefix, where `originalRootPath` carries one — and acting on the `false`
      // means re-applying on the next settle, i.e. keeping a listener alive past
      // teardown. That is a behaviour decision, not a cleanup (#1755).
      this.#api.setRootPath(this.#originalRootPath);
    } catch {
      // Expected during router.dispose(): FSM enters DISPOSED before plugin teardown,
      // so setRootPath's throwIfDisposed() check throws. Restoring rootPath on a
      // destroyed router is unnecessary — swallow silently.
      //
      // Core also refuses the restore on a running router whose table holds a
      // forward that `start()` has refused (#2572): the keys then stay declared.
    }
    /* v8 ignore stop */
  }
}
