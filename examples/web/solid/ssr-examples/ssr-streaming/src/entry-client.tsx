import { RouterProvider } from "@real-router/solid";
import {
  createHttpStatusSink,
  HttpStatusProvider,
} from "@real-router/solid/ssr";
import { ssrDataPluginFactory } from "@real-router/ssr-data-plugin";
import { hydrateRouter } from "@real-router/ssr-utils";
import { hydrate } from "@solidjs/web";

import { App } from "./App";
import { createAppRouter } from "./router/createAppRouter";
import { loaders } from "./router/loaders";

import type {
  DataLoaderFactoryMap,
  DataLoaderFnFactory,
} from "@real-router/ssr-data-plugin";

declare global {
  var __SSR_STATE__: { path: string } | undefined;

  var __LOADER_CALLS__: Record<string, number> | undefined;
}

/**
 * The e2e counter lives on the global object; assigning through a typed
 * reference satisfies `unicorn/no-global-object-property-assignment` without
 * changing what the page exposes.
 */
const instrumentationHost = globalThis;

const router = createAppRouter();

const loaderCalls: Record<string, number> = {};

instrumentationHost.__LOADER_CALLS__ = loaderCalls;

const instrumentedLoaders: DataLoaderFactoryMap = Object.fromEntries(
  Object.entries(loaders).map(([name, raw]) => {
    // Per-route SSR mode (#597): non-function entries (`{ ssr: false }`)
    // pass through as-is. Only the function form needs the loader-call
    // counter wrap.
    if (typeof raw !== "function") {
      return [name, raw];
    }

    const factory = raw as DataLoaderFnFactory;

    return [
      name,
      (r, getDep) => {
        const loader = factory(r, getDep);

        return (params) => {
          loaderCalls[name] = (loaderCalls[name] ?? 0) + 1;

          return loader(params);
        };
      },
    ];
  }),
) as DataLoaderFactoryMap;

router.usePlugin(ssrDataPluginFactory(instrumentedLoaders));

const ssrState = globalThis.__SSR_STATE__;

if (!ssrState) {
  throw new Error("Missing __SSR_STATE__ — server did not render this page");
}

await hydrateRouter(router, ssrState);

const rootElement = document.querySelector("#root");

// The provider is here because the server has one: hydration needs the same
// tree on both sides. Nobody reads this sink.
const httpStatusSink = createHttpStatusSink();

if (rootElement) {
  hydrate(
    () => (
      <HttpStatusProvider sink={httpStatusSink}>
        <RouterProvider router={router}>
          <App />
        </RouterProvider>
      </HttpStatusProvider>
    ),
    rootElement,
  );
}
