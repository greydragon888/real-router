import {
  DestroyRef,
  REQUEST,
  TransferState,
  inject,
  makeEnvironmentProviders,
  provideAppInitializer,
  provideEnvironmentInitializer,
} from "@angular/core";
import { events } from "@real-router/core";
import { cloneRouter, getPluginApi } from "@real-router/core/api";
import { isExpectedRejection } from "@real-router/core/utils";
import { hydrateRouter } from "@real-router/ssr-utils";

import { provideRealRouter } from "@real-router/angular";

import { ROUTER_STATE_KEY, SERVER_ROUTER } from "../internal/handoff";

import type { EnvironmentProviders } from "@angular/core";
import type { RealRouterOptions } from "@real-router/angular";
import type {
  DefaultDependencies,
  PluginFactory,
  Router,
  State,
} from "@real-router/core";

const LOGGER_CONTEXT = "angular";

const SERVER_RENDER =
  "provideClientRouter() runs in the browser only, and this is a server " +
  "render: provide it in main.ts, not in the configuration main.ts and " +
  "main.server.ts share. The server's router comes from startServerRouter() " +
  "in main.server.ts.";

export interface ClientRouterSetup<
  TDeps extends DefaultDependencies = DefaultDependencies,
> extends RealRouterOptions {
  /** The router the browser's router is cloned from; it is not started. */
  readonly baseRouter: Router<TDeps>;

  /** The plugins of the browser's router. */
  readonly plugins?: readonly PluginFactory<TDeps>[];

  /** The dependencies of the browser's router. */
  readonly deps?: TDeps;
}

/**
 * The browser's router of an application a server renders with
 * `startServerRouter`: provide it in `main.ts`.
 *
 * The router is a clone of `baseRouter`, built with `deps` and `plugins` when
 * this is called and disposed with the application, and handed to
 * `provideRealRouter` with the rest of `setup` as its options. Before the
 * first render it hydrates from the state the server wrote to `TransferState`
 * and removes that state; with none, it starts at the browser's address. The
 * application boots over a router that runs, whether or not its first page
 * opened: where a guard refused it, or no route matched, the router shows no
 * page until the next navigation. State that does not parse, and a start that
 * fails once its page has opened, reject the bootstrap.
 *
 * In a server render — one `startServerRouter` serves, or one with a
 * `REQUEST` — it throws when Angular creates the application.
 *
 * @example
 * ```ts
 * // main.ts — `appConfig` holds `provideClientHydration()`, which the
 * // server's configuration needs too: it merges `appConfig` as well.
 * bootstrapApplication(
 *   App,
 *   mergeApplicationConfig(appConfig, {
 *     providers: [
 *       provideClientRouter({
 *         baseRouter,
 *         plugins: [browserPluginFactory(), ssrDataPluginFactory(loaders)],
 *       }),
 *     ],
 *   }),
 * );
 * ```
 */
export function provideClientRouter<
  TDeps extends DefaultDependencies = DefaultDependencies,
>(setup: ClientRouterSetup<TDeps>): EnvironmentProviders {
  const { baseRouter, plugins, deps, ...options } = setup;
  const router = cloneRouter(baseRouter, deps);

  if (plugins !== undefined && plugins.length > 0) {
    router.usePlugin(...plugins);
  }

  return makeEnvironmentProviders([
    provideEnvironmentInitializer(() => {
      if (
        inject(SERVER_ROUTER, { optional: true }) !== null ||
        inject(REQUEST, { optional: true }) !== null
      ) {
        throw new Error(SERVER_RENDER);
      }

      inject(DestroyRef).onDestroy(() => {
        router.dispose();
      });
    }),
    provideRealRouter(router as unknown as Router, options),
    provideAppInitializer(async () => {
      const transferState = inject(TransferState);
      const json = transferState.get(ROUTER_STATE_KEY, null);
      const api = getPluginApi(router);
      const reported = new Set<unknown>();
      const stopListening = api.addEventListener(
        events.TRANSITION_ERROR,
        (_toState, _fromState, error) => {
          reported.add(error);
        },
      );

      try {
        await (json === null
          ? startAtAddress(router)
          : hydrateRouter(router, json));
      } catch (error: unknown) {
        acceptRefusal(router, error, reported);
      } finally {
        stopListening();
      }

      // One-shot, as `delete window.__SSR_STATE__` is in the other adapters.
      transferState.remove(ROUTER_STATE_KEY);
    }),
  ]);
}

/**
 * A start whose first page did not open leaves a router that runs, and the
 * application renders over it. The initializer holds the rejection, so core's
 * net says nothing: a failure that is no refusal of the router — what a guard or
 * a codec threw — is logged here.
 *
 * The router may show a page all the same: a listener that heard the refusal
 * opened another. `reported`, the failures the observers were told of, tells it
 * from the start's own page whose loader failed, a failure they do not hear.
 *
 * @throws `error`, when the router does not run or the page did open.
 */
function acceptRefusal<TDeps extends DefaultDependencies>(
  router: Router<TDeps>,
  error: unknown,
  reported: ReadonlySet<unknown>,
): void {
  if (
    !router.isActive() ||
    (router.getState() !== undefined && !reported.has(error))
  ) {
    throw error;
  }

  if (!isExpectedRejection(error)) {
    getPluginApi(router).logger.error(
      LOGGER_CONTEXT,
      "the first page did not open",
      error,
    );
  }
}

/** `start` as a URL plugin types it: called without a path, the plugin reads one. */
interface PathlessStart {
  start: (path?: string) => Promise<State>;
}

/**
 * Starts `router` at the browser's address. Under a URL plugin — one that adds
 * `buildUrl` — a `start()` without a path lets the plugin read the address,
 * its `base` included; without one, the start takes the browser's path and
 * query.
 */
function startAtAddress<TDeps extends DefaultDependencies>(
  router: Router<TDeps>,
): Promise<State> {
  return typeof router.buildUrl === "function"
    ? (router as unknown as PathlessStart).start()
    : router.start(addressPath());
}

/** The browser's path and query, or `"/"` where there is no `window`. */
function addressPath(): string {
  if (typeof globalThis.window === "undefined") {
    return "/";
  }

  return globalThis.location.pathname + globalThis.location.search;
}
