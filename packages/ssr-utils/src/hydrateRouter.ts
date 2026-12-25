import { getPluginApi } from "@real-router/core/api";
import { adoptThenable, reportUnawaited } from "@real-router/core/utils";

import { adoptPayloadState } from "./adoption";
import {
  installCompletion,
  isSameState,
  urlRouterOf,
} from "./completeHydration";
import { depositHydrationState } from "./hydrationScratchpad";

import type { Completion } from "./completeHydration";
import type { PluginApi } from "@real-router/core/api";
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
 * `options.deserialize` when provided) or a State-shaped object.
 *
 * The router starts at the payload's `path` and commits the server's state
 * (#3234): the state that path matches, completed from the payload, so a key a
 * route's `encodeParams` keeps off the URL is hydrated as the server rendered
 * it, and the first render matches the server's HTML. With a URL plugin the
 * address bar stays as the browser opened it, and the router gains
 * `completeHydration()`: the step an adapter takes once, after the UI's first
 * render, to move to the state the address shows. Without a URL plugin there
 * is no address to move to.
 *
 * The parsed state (incl. `state.context.<namespace>` payloads) is
 * deposited into this package's scratchpad before `start()` is
 * invoked and restored in the matching `finally`. SSR loader plugins
 * (`@real-router/ssr-data-plugin`, `@real-router/rsc-server-plugin`) read it
 * through {@link getHydrationState} to skip their loader call when the
 * server-resolved namespace value is already present — avoiding the
 * post-hydration loader re-run on first paint.
 *
 * The scratchpad holds the payload while the `start()` `hydrateRouter`
 * triggers runs, and again while the navigation of `completeHydration()`
 * runs; outside those two windows `getHydrationState` reads `null`.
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
  const resolved = pending === undefined ? answer : await pending;
  // One read of each field (#2911): what decides the adoption, what the
  // loader plugins compare and what they report is one value.
  const parsed = (
    typeof resolved === "object" && resolved !== null
      ? fieldsOf(resolved)
      : resolved
  ) as SerializedRouterState;

  const api = getPluginApi(router);
  const url = urlRouterOf(router);
  const restore = depositHydrationState(router, parsed);
  const removeAdoption = adoptPayloadState(api, parsed);
  let completion: Completion | undefined;

  try {
    let startAt = parsed.path;

    if (url !== undefined) {
      const address = url.getLocation();

      if (showsServerState(api, router, parsed, address)) {
        startAt = address;
      } else {
        // Before the start: the step then sees a navigation a listener of
        // the start's commit begins, and a name the router refuses rejects
        // the call before anything commits.
        completion = installCompletion(url, api, parsed, address);
      }
    }

    const state = await router.start(startAt);

    completion?.started(state);

    return state;
  } catch (error) {
    completion?.abandon(error);

    throw error;
  } finally {
    removeAdoption();
    restore();
  }
}

/** A payload's fields, each read once, an inherited one included. */
function fieldsOf(payload: object): SerializedRouterState {
  const { name, params, search, path, context } =
    payload as SerializedRouterState;

  return { name, params, search, path, context };
}

/**
 * Whether the address shows the server's state: the state it matches is the
 * one the payload's path commits, the same route with the same params and
 * query. A not-found page shows it when the address matches no route either
 * and its path is the payload's. An address or a path that cannot be read
 * shows nothing: the start rejects with what refused the path, and the step,
 * after a start that committed, with what refused the address.
 */
function showsServerState(
  api: PluginApi,
  router: Router,
  payload: SerializedRouterState,
  address: string,
): boolean {
  const shown = api.readPath(address);

  if (shown.refused !== undefined) {
    return false;
  }

  const served = api.readPath(payload.path);

  if (served.refused !== undefined) {
    return false;
  }

  if (shown.state === undefined || served.state === undefined) {
    return shown.state === served.state && address === payload.path;
  }

  return isSameState(router, shown.state, served.state);
}
