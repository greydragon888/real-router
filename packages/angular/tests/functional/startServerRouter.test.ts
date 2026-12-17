import {
  Component,
  ErrorHandler,
  TransferState,
  makeStateKey,
  mergeApplicationConfig,
} from "@angular/core";
import { bootstrapApplication } from "@angular/platform-browser";
import { RouterError, createRouter, errorCodes } from "@real-router/core";
import {
  getDependenciesApi,
  getLifecycleApi,
  getPluginApi,
} from "@real-router/core/api";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RouterErrorBoundary } from "../../src/components/RouterErrorBoundary";
import { injectRoute } from "../../src/functions/injectRoute";
import { injectRouter } from "../../src/functions/injectRouter";
import { provideClientRouter } from "../../src/ssr/functions/provideClientRouter";
import { startServerRouter } from "../../src/ssr/functions/startServerRouter";
import { destroyServerPlatforms, serverPlatform } from "./helpers";

import type {
  ApplicationConfig,
  ApplicationRef,
  PlatformRef,
} from "@angular/core";
import type { PluginFactory, Router } from "@real-router/core";

const routes = [
  { name: "home", path: "/" },
  { name: "admin", path: "/admin" },
  {
    name: "users",
    path: "/users",
    children: [{ name: "profile", path: "/:id" }],
  },
];

interface AppDeps {
  currentUser?: string | null;
  abortSignal?: AbortSignal;
}

const STATE_KEY = makeStateKey<string>("@real-router/angular:ssrState");

/** What the application of the last render saw. */
const seen: { router?: Router<AppDeps>; route?: string } = {};

@Component({
  selector: "app-root",
  template: `<router-error-boundary
    ><p>{{ route.routeState().route.name }}</p></router-error-boundary
  >`,
  imports: [RouterErrorBoundary],
})
class App {
  readonly route = injectRoute();

  constructor() {
    seen.router = injectRouter();
    seen.route = this.route.routeState().route.name;
  }
}

/** The application of a render, as `main.server.ts` bootstraps it. */
async function render(
  platformRef: PlatformRef,
  config: ApplicationConfig,
): Promise<ApplicationRef> {
  return bootstrapApplication(App, config, { platformRef });
}

/** How `promise` settles within `ms`: its value, its rejection, or `"pending"`. */
async function settledWithin(
  promise: Promise<unknown>,
  ms: number,
): Promise<unknown> {
  return Promise.race([
    promise.then(
      () => "resolved",
      (error: unknown) => error,
    ),
    new Promise((resolve) => setTimeout(resolve, ms, "pending")),
  ]);
}

/** A plugin that holds the start in a guard of `users`, and tells when it got there. */
function holdingStart(): {
  plugin: PluginFactory<AppDeps>;
  reached: Promise<AbortSignal | undefined>;
} {
  let reach!: (signal: AbortSignal | undefined) => void;
  const reached = new Promise<AbortSignal | undefined>((resolve) => {
    reach = resolve;
  });
  const plugin: PluginFactory<AppDeps> = (router) => {
    getLifecycleApi(router).addActivateGuard(
      "users",
      (_router, getDependency) => () => {
        reach(getDependency("abortSignal"));

        return new Promise<boolean>(() => {});
      },
    );

    return {};
  };

  return { plugin, reached };
}

describe("startServerRouter", () => {
  let baseRouter: Router<AppDeps>;

  beforeEach(() => {
    vi.stubGlobal("ngServerMode", true);
    baseRouter = createRouter<AppDeps>(routes);
    delete seen.router;
    delete seen.route;
  });

  afterEach(() => {
    destroyServerPlatforms();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    baseRouter.dispose();
    history.replaceState(null, "", "/");
  });

  it("with a request: the router starts at its path and query, its abortSignal is the request's signal, the merged configuration hands it to the application, and its state goes to TransferState", async () => {
    const request = new Request("http://localhost/users/42?sort=desc", {
      headers: { cookie: "user=alice" },
    });
    const platformRef = serverPlatform(request);
    const serverConfig: ApplicationConfig = { providers: [] };
    const appRef = await render(
      platformRef,
      mergeApplicationConfig(
        serverConfig,
        await startServerRouter(
          { platformRef },
          {
            baseRouter,
            deps: (from) => ({
              currentUser: from?.headers.get("cookie") ?? null,
              // The request's signal replaces this one.
              abortSignal: new AbortController().signal,
            }),
          },
        ),
      ),
    );
    const router = seen.router!;
    const deps = getDependenciesApi(router);
    const stored = appRef.injector.get(TransferState).get(STATE_KEY, null);

    expect({
      base: router === baseRouter,
      path: router.getState()?.path,
      page: seen.route,
      abortSignal: deps.get("abortSignal") === request.signal,
      currentUser: deps.get("currentUser"),
      stored: (JSON.parse(stored ?? "null") as { path?: string } | null)?.path,
    }).toStrictEqual({
      base: false,
      path: "/users/42?sort=desc",
      page: "users.profile",
      abortSignal: true,
      currentUser: "user=alice",
      stored: "/users/42?sort=desc",
    });

    // The application is alive: its consumers of the route are torn down
    // after the router, which the platform's listener disposes first.
    expect(() => {
      platformRef.destroy();
    }).not.toThrow();
    expect(() => router.navigate("home")).toThrow(/disposed/i);
  });

  it("with a request: the base's guard and plugin factories, run again for the render's router, read the request's signal beside what deps returns", async () => {
    const request = new Request("http://localhost/");
    const read: [string, boolean, unknown][] = [];
    const base = createRouter<AppDeps>([
      {
        name: "home",
        path: "/",
        canActivate: (_router, getDependency) => {
          read.push([
            "guard",
            getDependency("abortSignal") === request.signal,
            getDependency("currentUser"),
          ]);

          return () => true;
        },
      },
    ]);

    base.usePlugin((_router, getDependency) => {
      read.push([
        "plugin",
        getDependency("abortSignal") === request.signal,
        getDependency("currentUser"),
      ]);

      return {};
    });
    read.length = 0;

    await startServerRouter(
      { platformRef: serverPlatform(request) },
      { baseRouter: base, deps: () => ({ currentUser: "alice" }) },
    );

    expect(read).toHaveLength(2);
    expect(read).toContainEqual(["guard", true, "alice"]);
    expect(read).toContainEqual(["plugin", true, "alice"]);

    base.dispose();
  });

  it("without a request: the router starts at '/' with deps(null), writes nothing to TransferState, and provideClientRouter beside it throws", async () => {
    // The address a start from the browser's location would take.
    history.replaceState(null, "", "/users/7");

    const deps = vi.fn((): AppDeps => ({ currentUser: null }));
    const platformRef = serverPlatform(null);
    const appRef = await render(
      platformRef,
      await startServerRouter({ platformRef }, { baseRouter, deps }),
    );

    expect({
      path: seen.router?.getState()?.path,
      deps: deps.mock.calls,
      stored: appRef.injector.get(TransferState).get(STATE_KEY, null),
    }).toStrictEqual({ path: "/", deps: [[null]], stored: null });

    const misplaced = serverPlatform(null);

    vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(
      render(
        misplaced,
        mergeApplicationConfig(
          await startServerRouter({ platformRef: misplaced }, { baseRouter }),
          { providers: [provideClientRouter({ baseRouter })] },
        ),
      ),
    ).rejects.toThrow(/provideClientRouter\(\) runs in the browser only/);
  });

  it.each([
    ["with a request", () => new Request("http://localhost/admin")],
    ["without a request", () => null],
  ])(
    "a refused start, %s, rejects with the start's own rejection before Angular creates the application, and the platform's destruction releases the router",
    async (_branch, requestOf) => {
      const failure = new Error("start interceptor failed");
      let teardowns = 0;
      const failing: PluginFactory<AppDeps> = (router) => {
        getPluginApi(router).addInterceptor("start", () => {
          throw failure;
        });

        return {
          teardown: () => {
            teardowns++;
          },
        };
      };
      const handleError = vi.fn();
      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
      const platformRef = serverPlatform(requestOf());
      const bootstrap = async (context: {
        platformRef: PlatformRef;
      }): Promise<ApplicationRef> =>
        bootstrapApplication(
          App,
          mergeApplicationConfig(
            {
              providers: [{ provide: ErrorHandler, useValue: { handleError } }],
            },
            await startServerRouter(context, {
              baseRouter,
              plugins: [failing],
            }),
          ),
          context,
        );

      await expect(bootstrap({ platformRef })).rejects.toBe(failure);
      expect({
        handled: handleError.mock.calls.length,
        printed: consoleError.mock.calls.length,
        teardowns,
      }).toStrictEqual({ handled: 0, printed: 0, teardowns: 0 });

      platformRef.destroy();

      expect(teardowns).toBe(1);
    },
  );

  it("the client goes away while the router starts: the start rejects with CANCELLED, and the loader's signal aborts", async () => {
    const client = new AbortController();
    const platformRef = serverPlatform(
      new Request("http://localhost/users/1", { signal: client.signal }),
    );
    const { plugin, reached } = holdingStart();
    const started = startServerRouter(
      { platformRef },
      { baseRouter, plugins: [plugin] },
    );
    const loaderSignal = await reached;

    client.abort();

    const outcome = await settledWithin(started, 100);

    expect({
      isRouterError: outcome instanceof RouterError,
      code: (outcome as { code?: unknown }).code,
      loaderSignalAborted: loaderSignal?.aborted,
    }).toStrictEqual({
      isRouterError: true,
      code: errorCodes.TRANSITION_CANCELLED,
      loaderSignalAborted: true,
    });
  });

  it("the client goes away after the start: the router keeps its state, a page created after reads its route, and abortSignal aborts", async () => {
    const client = new AbortController();
    const request = new Request("http://localhost/users/3", {
      signal: client.signal,
    });
    const platformRef = serverPlatform(request);
    const config = await startServerRouter({ platformRef }, { baseRouter });

    client.abort();

    const consoleError = vi.spyOn(console, "error");

    await render(platformRef, config);

    expect({
      page: seen.route,
      active: seen.router?.isActive(),
      abortSignal:
        seen.router !== undefined &&
        getDependenciesApi(seen.router).get("abortSignal") === request.signal,
      aborted: request.signal.aborted,
      printed: consoleError.mock.calls,
    }).toStrictEqual({
      page: "users.profile",
      active: true,
      abortSignal: true,
      aborted: true,
      printed: [],
    });
  });

  it.each([
    ["a live platform", (_platformRef: PlatformRef): void => {}],
    [
      "a platform destroyed before the call",
      (platformRef: PlatformRef): void => {
        platformRef.destroy();
      },
    ],
  ])(
    "a request closed before the call, on %s: the promise rejects with CANCELLED before cloneRouter — no deps, no clone, no plugin",
    async (_platform, before) => {
      const client = new AbortController();

      client.abort();

      let factoryCalls = 0;

      baseRouter.usePlugin(() => {
        factoryCalls++;

        return {};
      });

      const installed = factoryCalls;
      const deps = vi.fn((): AppDeps => ({ currentUser: null }));
      const platformRef = serverPlatform(
        new Request("http://localhost/users/3", { signal: client.signal }),
      );

      before(platformRef);

      const outcome = await settledWithin(
        startServerRouter({ platformRef }, { baseRouter, deps }),
        100,
      );

      expect({
        isRouterError: outcome instanceof RouterError,
        code: (outcome as { code?: unknown }).code,
        deps: deps.mock.calls.length,
        clonedPlugins: factoryCalls - installed,
      }).toStrictEqual({
        isRouterError: true,
        code: errorCodes.TRANSITION_CANCELLED,
        deps: 0,
        clonedPlugins: 0,
      });
    },
  );

  it("a factory of setup.plugins throws: the promise rejects with its throw, and the platform's destruction releases the base's plugins", async () => {
    let teardowns = 0;

    baseRouter.usePlugin(() => ({
      teardown: () => {
        teardowns++;
      },
    }));

    const failure = new Error("plugin factory failed");
    const platformRef = serverPlatform(new Request("http://localhost/"));

    await expect(
      startServerRouter(
        { platformRef },
        {
          baseRouter,
          plugins: [
            () => {
              throw failure;
            },
          ],
        },
      ),
    ).rejects.toBe(failure);

    platformRef.destroy();

    expect(teardowns).toBe(1);
  });

  it.each([
    ["with a request", (): Request | null => new Request("http://localhost/")],
    ["without a request", (): Request | null => null],
  ])(
    "%s, a bag deps returns that is no plain object is refused at the router's door",
    async (_, request) => {
      await expect(
        startServerRouter(
          { platformRef: serverPlatform(request()) },
          { baseRouter, deps: () => new Map() as unknown as AppDeps },
        ),
      ).rejects.toThrow(/dependencies must be a plain object/);
    },
  );

  it("a baseRouter that is no router throws at the call, before deps runs", () => {
    const deps = vi.fn(() => ({}));

    expect(() =>
      startServerRouter(
        { platformRef: serverPlatform(new Request("http://localhost/")) },
        { baseRouter: {} as Router, deps },
      ),
    ).toThrow(TypeError);
    expect(deps).not.toHaveBeenCalled();
  });
});
