// packages/persistent-params-plugin/src/plugin.ts

import { UNKNOWN_ROUTE } from "@real-router/core";
import { putField } from "@real-router/core/utils";

import { ERROR_PREFIX } from "./constants";
import { extractOwnParams, mergeParams } from "./param-utils";
import { validateParamValue } from "./validation";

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
  readonly #paramNamesSet: Set<string>;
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
    paramNamesSet: Set<string>,
    originalRootPath: string,
  ) {
    this.#api = api;
    this.#persistentParams = persistentParams;
    this.#paramNamesSet = paramNamesSet;
    this.#originalRootPath = originalRootPath;
    this.#claim = api.claimContextNamespace("persistentParams");

    let removeForwardState: (() => void) | undefined;

    try {
      api.setRootPath(`${originalRootPath}?${[...paramNamesSet].join("&")}`);

      removeForwardState = api.addInterceptor(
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
    } /* v8 ignore start -- @preserve: rollback on partial initialization failure */ catch (error) {
      removeForwardState?.();
      api.setRootPath(originalRootPath);

      throw new Error(
        `${ERROR_PREFIX} Failed to initialize: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    } /* v8 ignore stop */

    this.#removeForwardStateInterceptor = removeForwardState;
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
  // which treats `undefined` as a delete. It is NOT applied to the tracked
  // set/snapshot here: this runs before the deactivation/activation guards, so a
  // rejected or cancelled transition must leave the param intact (#803). The
  // permanent removal is committed in #onTransitionSuccess against the state that
  // actually committed.
  #forwardStateSearch(
    routeName: string,
    search: SearchParams,
    params: Params,
  ): SearchParams {
    const safeSearch = extractOwnParams(search);
    const safeParams = extractOwnParams(params);
    const merged = mergeParams(this.#persistentParams, safeSearch);

    // Only the plugin's OWN keys are policed, and only in the query bag, the
    // channel it stores them in. The query bag is core's channel and
    // legitimately carries values this plugin does not accept for its keys
    // (`?a=1&a=2` parses to an array). The path bag is the route's: a path slot
    // a codec decodes into a `Date` or an object, or app-level data under a key
    // the route declares nowhere — values bare core carries and this plugin
    // never stores (#2939). Nothing in it is checked; it is consulted only for
    // a removal marker, under a name the route holds no path slot for.
    //
    // ⚑ `hasOwn` is load-bearing, not a fast path: `safeSearch[key]` on an
    // ABSENT key reads through to `Object.prototype`, whose every member but
    // the refused `__proto__` is a function under a trackable name
    // (`proto-name-refused-1810.test.ts` derives the list). Without the gate,
    // tracking one of them would refuse every navigation that does not carry
    // it.
    for (const key of this.#paramNamesSet) {
      if (hasOwn(safeSearch, key)) {
        validateParamValue(key, safeSearch[key]);
      } else if (
        hasOwn(safeParams, key) &&
        safeParams[key] === undefined &&
        !this.#api.getUrlParams(routeName).includes(key)
      ) {
        // A removal spelled in the PATH bag. Core does not read an
        // undefined-valued key as a channel error — it refuses a declared query
        // name there only when it carries a VALUE — so the request is honoured
        // as the request it is, and the injected twin stands down for this
        // transition. `mergeParams` has already applied the same marker when it
        // arrives in the query bag. On a route with a path slot under the name,
        // the `undefined` is the caller's word about that slot (#2939).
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
    // Reading it as a removal retired the key for the router's remaining life on
    // every channel that commits a 404: `start()` on an unmatched path, a
    // popstate onto a dead link, and `replace()` dropping the active route — the
    // last of which broke the persistent-params e2e of all six combined examples
    // (#1674). The snapshot is still published, so a 404 page reads the same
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
      // (#2939). The `hasOwn` gate is load-bearing for the reason given in
      // `#forwardStateSearch`.
      const value = hasOwn(toState.search, key)
        ? toState.search[key]
        : undefined;

      if (value === undefined) {
        // A tracked param is absent from the committed state — either an explicit
        // removal (`navigate({ key: undefined })`, applied as a delete by
        // mergeParams for this transition) or a state committed via navigateToState
        // (which bypasses the forwardState injection). The permanent removal is
        // committed HERE, against the state that actually committed, so a
        // rejected/cancelled transition never drops the param (#803). Only a param
        // that was really persisted (present with a defined value) is removed;
        // a still-empty tracked key stays tracked so it can persist later.
        if (
          hasOwn(this.#persistentParams, key) &&
          this.#persistentParams[key] !== undefined
        ) {
          this.#paramNamesSet.delete(key);
          newParams ??= { ...this.#persistentParams };
          delete newParams[key];
        }

        continue;
      }

      validateParamValue(key, value);

      if (this.#persistentParams[key] !== value) {
        newParams ??= { ...this.#persistentParams };
        // ⚠ `putField` here is INERT today, measured rather than assumed, and it
        // stays for consistency with the plugin's three other sites rather than
        // because it currently buys anything. `newParams` is `{ ...snapshot }`,
        // so it already OWNS every tracked key — `[[Set]]` stops at the own
        // property and never reaches the chain, which is exactly the branch
        // `putField` takes for an own key. Instrumented: the line is reached
        // twice across a two-navigation run and the outcome is byte-identical
        // with a plain store, under all three hazard shapes.
        //
        // It becomes live only if a tracked key can be absent from the snapshot
        // while present in `#paramNamesSet`. Do not delete it on the strength of
        // "the snapshot always has it" — that is the assumption, not the
        // guarantee.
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
    }
    /* v8 ignore stop */
  }
}
