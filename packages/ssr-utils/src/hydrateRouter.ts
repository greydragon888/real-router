import { getPluginApi } from "@real-router/core/api";
import { adoptThenable, reportUnawaited } from "@real-router/core/utils";

import { depositHydrationState } from "./hydrationScratchpad";

import type {
  Router,
  SerializedRouterState,
  State,
} from "@real-router/core/types";

const LOGGER_CONTEXT = "ssr-utils";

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
 * The promise it returns keeps `start()`'s policy for a call nobody awaits
 * (#3198): `reportUnawaited` holds it, and logs under `ssr-utils`. A throw of
 * its own or of `start()` — the deserializer's, a disposed router's — leaves
 * as a rejection under that policy. Only a value that is not a router of this
 * core is thrown synchronously, before the deserializer runs.
 * `hydrate-router-unawaited-3198.test.ts` holds the tables.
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
export function hydrateRouter(
  router: Router,
  source: string | { path: string },
  options?: HydrateRouterOptions,
): Promise<State> {
  // ⚑ Refuses a non-router, a Proxy over one and a router built by another
  // copy of core with core's own message (#2294), synchronously: the net below
  // reports to this router's logger (#3198). The scratchpad is keyed by
  // identity and a plugin reads it with the router it was installed on, so
  // without this a wrapper would hydrate a key nothing reads.
  const api = getPluginApi(router);

  // The `await` on `router.start()` in `hydrate` subscribes to its promise, so
  // `start()`'s own net leaves the report to this one — except where
  // `IntrinsicPromise` refuses to be subclassed, and there both report (#3106).
  return reportUnawaited(
    hydrate(router, source, options),
    api.logger,
    LOGGER_CONTEXT,
    "Unexpected hydrateRouter error",
  );
}

/** {@link hydrateRouter}'s body, under its net. */
async function hydrate(
  router: Router,
  source: string | { path: string },
  options: HydrateRouterOptions | undefined,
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

  const restore = depositHydrationState(router, parsed);

  try {
    return await router.start(parsed.path);
  } finally {
    restore();
  }
}
