import { computed } from "@angular/core";

import { shallowEqual } from "../dom-utils";

import type { Signal } from "@angular/core";
import type { Params } from "@real-router/core";

/**
 * Content-stable `routeParams` signal: re-emits the cached reference while the
 * params stay `shallowEqual` (`Object.is` per key, key-order-insensitive — the
 * contract of the React adapter's Link `memo` comparator and the Vue Link), so
 * `RealLink` / `RealLinkActive`'s source-creation `effect()` and `href`
 * computed re-run only when the param content changes (#988). Which bindings
 * need it and what it leaves to the caller: the #988 paragraph of
 * `packages/angular/CLAUDE.md`, "Directives use constructor + `effect()`".
 *
 * Accepts (and preserves) `undefined`: an omitted `routeParams` input must reach
 * `createActiveSource` as `undefined` — the comment on `RealLink`'s `routeParams`
 * input says why (#776).
 * `undefined` is its own reference-stable value (`Object.is(undefined, undefined)`),
 * so a stable no-params input never re-runs the effect.
 *
 * @param read - reads the raw params (the directive's `routeParams` input).
 * @returns a `Signal<Params | undefined>` that only changes identity on real content change.
 */
export function createStableParams(
  read: () => Params | undefined,
): Signal<Params | undefined> {
  let cached: Params | undefined;

  return computed(() => {
    const next = read();

    if (cached !== undefined && shallowEqual(cached, next)) {
      return cached;
    }

    cached = next;

    return next;
  });
}
