import { ALLOWED_RSC_MODES, ERROR_PREFIX, LOGGER_CONTEXT } from "./constants";
import { createLoadersValidator, createSsrLoaderPlugin } from "./shared-ssr";

import type { RscLoaderFactoryMap } from "./types";
import type { DefaultDependencies, PluginFactory } from "@real-router/core";
import type { ReactNode } from "react";

// Bound here: this file is the validator's one consumer.
const validateLoaders = createLoadersValidator(ERROR_PREFIX, ALLOWED_RSC_MODES);

/**
 * The routers this plugin is registered on (#2974). `createSsrLoaderPlugin`
 * reads and writes it, and each creator keeps its own: under vitest the two
 * loader plugins share one copy of `shared/ssr`.
 * `tests/functional/reregistration-2974.test.ts` holds the cells.
 */
const REGISTERED = new WeakSet<object>();

/**
 * Plugin factory that loads per-route `ReactNode` (RSC payload) by intercepting
 * `router.start()`. Variant B from the RSC integration RFC: the plugin stores a
 * `ReactNode` on `state.context.rsc` — it does NOT render Flight bytes itself.
 *
 * The caller is responsible for piping the published `ReactNode` through the
 * appropriate bundler-specific renderer (e.g.
 * `@vitejs/plugin-rsc/rsc.renderToReadableStream`,
 * `react-server-dom-webpack/server.edge`, etc.) — keeping this plugin fully
 * bundler-agnostic.
 *
 * Sibling plugin `@real-router/ssr-data-plugin` follows the same factory
 * pattern via `createSsrLoaderPlugin` from `shared/ssr/`.
 *
 * @example
 * ```ts
 * const router = cloneRouter(baseRouter);
 *
 * router.usePlugin(rscServerPluginFactory({
 *   "users.profile": () => async ({ params }) => {
 *     const user = await db.users.findById(params.id);
 *     return <UserProfile user={user} />;
 *   },
 * }));
 *
 * const state = await router.start(req.url);
 * if (state.context.rsc) {
 *   const flight = renderToReadableStream(state.context.rsc);
 *   // pipe flight to HTTP response
 * }
 * ```
 */
export function rscServerPluginFactory<
  Dependencies extends DefaultDependencies = DefaultDependencies,
>(loaders: RscLoaderFactoryMap<Dependencies>): PluginFactory<Dependencies> {
  validateLoaders(loaders);

  return createSsrLoaderPlugin<ReactNode, Dependencies>(loaders, {
    namespace: "rsc",
    modeNamespace: "ssrRscMode",
    errorPrefix: ERROR_PREFIX,
    loggerContext: LOGGER_CONTEXT,
    allowedModes: ALLOWED_RSC_MODES,
    registered: REGISTERED,
  });
}
