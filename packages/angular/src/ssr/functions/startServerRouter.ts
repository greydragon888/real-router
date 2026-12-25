import {
  REQUEST,
  TransferState,
  inject,
  provideEnvironmentInitializer,
} from "@angular/core";
import { RouterError, errorCodes } from "@real-router/core";
import { cloneRouter, getPluginApi } from "@real-router/core/api";
import { reportUnawaited } from "@real-router/core/utils";
import { serializeRouterState } from "@real-router/ssr-utils";

import { provideRealRouter } from "@real-router/angular";

import { ROUTER_STATE_KEY, SERVER_ROUTER } from "../internal/handoff";

import type {
  ApplicationConfig,
  EnvironmentProviders,
  PlatformRef,
  Provider,
} from "@angular/core";
import type {
  DefaultDependencies,
  PluginFactory,
  Router,
  State,
} from "@real-router/core";

const LOGGER_CONTEXT = "angular";

/**
 * The render `startServerRouter` starts a router for. Angular's
 * `BootstrapContext`, the argument of the bootstrap function `main.server.ts`
 * exports, is one.
 */
export interface ServerRenderContext {
  readonly platformRef: PlatformRef;
}

export interface ServerRouterSetup<
  TDeps extends DefaultDependencies = DefaultDependencies,
> {
  /** The router each render clones; it is not started. */
  readonly baseRouter: Router<TDeps>;

  /** The plugins of each render's router. */
  readonly plugins?: readonly PluginFactory<TDeps>[];

  /**
   * The render's dependencies, from its `Request`, or from `null` in a render
   * without one: the build's route extraction, its app shell and each
   * `RenderMode.Prerender` page. With a request, the request's `signal`
   * replaces an `abortSignal` it returns, so it need not return one.
   */
  readonly deps?: (request: Request | null) => TDeps | undefined;
}

/**
 * Starts the router of one server render before Angular creates the
 * application, and hands back the configuration that provides it: merge it
 * into the server's configuration.
 *
 * The router is a clone of `baseRouter`, disposed when Angular destroys the
 * render's platform. A render that serves a request starts it at the
 * request's path and query, with the request's `signal` as its `abortSignal`
 * dependency, and writes the state it reached to `TransferState`, where
 * `provideClientRouter` hydrates from it. A render without a request starts it
 * at `"/"`, so a `RenderMode.Prerender` page renders the page of `"/"`.
 *
 * When the start rejects — a guard refuses, a loader fails, the client goes
 * away — the promise rejects with that same value before Angular creates the
 * application, so no `ErrorHandler` of Angular's sees it. A request that
 * closed before the call rejects with `CANCELLED`, and no router is built for
 * it. A request that closes while the router starts stops the router, which
 * rejects the start with `CANCELLED`; once the start resolves, the router
 * keeps its state until the platform is destroyed.
 *
 * A guard that redirects with `router.navigate()` refuses nothing: the render
 * shows the page the redirect opened, at the address the request asked for. To
 * answer with an HTTP redirect, let the guard refuse, and redirect where the
 * rejection is handled.
 *
 * A caller that does not await the promise leaves its rejection to the base
 * router's logger: one line for a rejection core does not expect, none for
 * one it does.
 *
 * @example
 * ```ts
 * // main.server.ts
 * const bootstrap = async (context: BootstrapContext) =>
 *   bootstrapApplication(
 *     App,
 *     mergeApplicationConfig(
 *       serverConfig,
 *       await startServerRouter(context, {
 *         baseRouter,
 *         plugins: [ssrDataPluginFactory(loaders)],
 *       }),
 *     ),
 *     context,
 *   );
 *
 * export default bootstrap;
 * ```
 */
export function startServerRouter<
  TDeps extends DefaultDependencies = DefaultDependencies,
>(
  context: ServerRenderContext,
  setup: ServerRouterSetup<TDeps>,
): Promise<ApplicationConfig> {
  // Before the body: a `baseRouter` that is no router of this core is refused
  // here, synchronously, and leaves no promise behind.
  const api = getPluginApi(setup.baseRouter);

  return reportUnawaited(
    serverRouterConfig(context, setup),
    api.logger,
    LOGGER_CONTEXT,
    "Unexpected startServerRouter error",
  );
}

/** {@link startServerRouter}'s body, under its net. */
async function serverRouterConfig<TDeps extends DefaultDependencies>(
  { platformRef }: ServerRenderContext,
  setup: ServerRouterSetup<TDeps>,
): Promise<ApplicationConfig> {
  const request = platformRef.injector.get(REQUEST, null);

  // ⚠ Before `cloneRouter`: Angular can destroy the platform of a closed
  // request before a bootstrap function that waited calls this, and a
  // listener `onDestroy` adds to a destroyed platform never runs.
  if (request?.signal.aborted) {
    throw new RouterError(errorCodes.TRANSITION_CANCELLED, {
      message:
        "startServerRouter: the request closed before the router started",
    });
  }

  // The bag `deps` returns reaches the router's door as it is — a spread
  // before it would turn a `Map` or a class instance into a plain object —
  // and the request's signal goes in beside it, before the base's plugin and
  // guard factories run again.
  const router = cloneRouter(
    setup.baseRouter,
    setup.deps?.(request),
    request === null
      ? undefined
      : {
          dependencyOverrides: {
            abortSignal: request.signal,
          } as unknown as Partial<TDeps>,
        },
  );

  // Before the plugins and the start, so a failure of either leaves the clone
  // to the platform's destruction.
  platformRef.onDestroy(() => {
    router.dispose();
  });

  if (setup.plugins !== undefined && setup.plugins.length > 0) {
    router.usePlugin(...setup.plugins);
  }

  const providers: (Provider | EnvironmentProviders)[] = [
    provideRealRouter(router as unknown as Router),
    { provide: SERVER_ROUTER, useValue: true },
  ];

  if (request === null) {
    await router.start("/");

    return { providers };
  }

  const json = serializeRouterState(await startAtRequest(router, request));

  providers.push(
    provideEnvironmentInitializer(() => {
      inject(TransferState).set(ROUTER_STATE_KEY, json);
    }),
  );

  return { providers };
}

/**
 * `router.start()` at the request's path and query. While it runs, the
 * request closing stops the router, which rejects the start with `CANCELLED`.
 */
async function startAtRequest<TDeps extends DefaultDependencies>(
  router: Router<TDeps>,
  request: Request,
): Promise<State> {
  const { pathname, search } = new URL(request.url);
  const stop = (): void => {
    router.stop();
  };

  request.signal.addEventListener("abort", stop, { once: true });

  try {
    return await router.start(pathname + search);
  } finally {
    request.signal.removeEventListener("abort", stop);
  }
}
