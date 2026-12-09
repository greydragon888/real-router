import { getPluginApi } from "@real-router/core/api";
import { adoptThenable } from "@real-router/core/utils";

import { depositHydrationState } from "./hydrationScratchpad";

import type {
  Router,
  SerializedRouterState,
  State,
} from "@real-router/core/types";

/**
 * Custom deserializer signature for {@link hydrateRouter} (#606). Compatible
 * with `JSON.parse` (default), `devalue.parse`, `superjson.parse`, or any
 * user-supplied function. It may answer a thenable — an async parser, one
 * loaded on demand — and {@link hydrateRouter} awaits it (#3117).
 */
export type Deserialize = (json: string) => unknown;

export interface HydrateRouterOptions {
  /**
   * Custom deserializer (e.g., `devalue.parse` / `superjson.parse`) for
   * matching the `serialize` passed to {@link serializeRouterState}. Defaults
   * to `JSON.parse`. Ignored when `source` is already an object.
   *
   * @default JSON.parse
   *
   * @example
   * ```typescript
   * import * as devalue from "devalue";
   * await hydrateRouter(router, ssrJson, { deserialize: devalue.parse });
   * ```
   */
  deserialize?: Deserialize;
}

/**
 * Hydrate a fresh router from server-serialized State (#563, #596).
 *
 * Accepts either a JSON string (parsed via `JSON.parse` by default, or
 * `options.deserialize` when provided) or a State-shaped object. Extracts
 * `state.path` and delegates to `router.start(state.path)` — the canonical
 * URL is the source of truth for the router on hydration. A `state.search` key
 * the URL does not show — one a route's `encodeParams` leaves out, or a value
 * that prints as no key — is therefore not hydrated: the client takes the
 * route's `defaultSearch` for it, or nothing.
 *
 * The full parsed state (incl. `state.context.<namespace>` payloads) is
 * deposited into this package's one-shot scratchpad before `start()` is
 * invoked and restored in the matching `finally`. SSR loader plugins
 * (`@real-router/ssr-data-plugin`, `@real-router/rsc-server-plugin`) read it
 * through {@link getHydrationState} to skip their loader call when the
 * server-resolved namespace value is already present — avoiding the
 * post-hydration loader re-run on first paint.
 *
 * Single-shot semantics: the scratchpad is consumed during the first `start()`
 * triggered by `hydrateRouter` regardless of route mismatch; subsequent
 * `start()` calls run loaders normally.
 *
 * @example
 * ```typescript
 * // Client
 * const router = createAppRouter();
 * router.usePlugin(browserPluginFactory());
 * await hydrateRouter(router, window.__SSR_STATE__);
 * ```
 *
 * @example
 * ```typescript
 * // With non-JSON types (Date / Map / Set / RegExp / BigInt) via devalue (#606)
 * import * as devalue from "devalue";
 *
 * await hydrateRouter(router, window.__SSR_STATE__, {
 *   deserialize: devalue.parse,
 * });
 * ```
 */
export async function hydrateRouter(
  router: Router,
  source: string | { path: string },
  options?: HydrateRouterOptions,
): Promise<State> {
  const deserialize: Deserialize = options?.deserialize ?? JSON.parse;
  const answer = typeof source === "string" ? deserialize(source) : source;
  const pending = adoptThenable(answer);
  // ⚑ A thenable is awaited, so a deserializer's rejection rejects this call as
  // its throw does (#3117). A synchronous answer is not, and `router.start()`
  // still runs within this call's synchronous part.
  const parsed = (
    pending === undefined ? answer : await pending
  ) as SerializedRouterState;

  // ⚑ Refuses a non-router, a Proxy over one and a router built by another
  // copy of core, with core's own message (#2294). The scratchpad is keyed by
  // identity and a plugin reads it with the router it was installed on, so
  // without this a wrapper would hydrate a key nothing reads.
  getPluginApi(router);

  const restore = depositHydrationState(router, parsed);

  try {
    return await router.start(parsed.path);
  } finally {
    restore();
  }
}
