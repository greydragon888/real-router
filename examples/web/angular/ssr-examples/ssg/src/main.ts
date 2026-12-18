import { mergeApplicationConfig } from "@angular/core";
import {
  bootstrapApplication,
  provideClientHydration,
} from "@angular/platform-browser";
import { provideClientRouter } from "@real-router/angular/ssr";
import { browserPluginFactory } from "@real-router/browser-plugin";
import { ssrDataPluginFactory } from "@real-router/ssr-data-plugin";

import { AppComponent } from "./app.component";
import { appConfig } from "./app.config";
import { createBaseRouter } from "./router/createBaseRouter";
import { loaders } from "./router/loaders";

import type {
  DataLoaderFactoryMap,
  DataLoaderFnFactory,
} from "@real-router/ssr-data-plugin";

/**
 * Wrap each loader factory to count invocations on `window.__LOADER_CALLS__`.
 * Browser-only — verifies the post-hydration loader skip via TransferState
 * bridge (#599) works on SSG-prerendered HTML loaded as static files.
 * Generated HTML carries `<script id="ng-state">` from the SSG server pass;
 * the client bootstrap consumes it through the same bridge that powers
 * runtime SSR.
 */
function withLoaderCounter(map: DataLoaderFactoryMap): DataLoaderFactoryMap {
  const win = globalThis as unknown as {
    __LOADER_CALLS__?: Record<string, number>;
  };

  win.__LOADER_CALLS__ = {};

  const wrapped: Record<string, DataLoaderFactoryMap[string]> = {};

  for (const [routeName, entry] of Object.entries(map)) {
    if (typeof entry !== "function") {
      wrapped[routeName] = entry;
      continue;
    }

    const factory = entry as DataLoaderFnFactory;

    wrapped[routeName] = ((router, getDep) => {
      const inner = factory(router, getDep);

      return (params) => {
        const counters = (win.__LOADER_CALLS__ ??= {});

        counters[routeName] = (counters[routeName] ?? 0) + 1;

        return inner(params);
      };
    }) satisfies DataLoaderFnFactory;
  }

  return wrapped;
}

// The browser's router, with the browser's plugins. Before the first render it
// hydrates from the state the build wrote to TransferState; where there is
// none, it starts at the browser's address.
bootstrapApplication(
  AppComponent,
  mergeApplicationConfig(appConfig, {
    providers: [
      provideClientHydration(),
      provideClientRouter({
        baseRouter: createBaseRouter(),
        plugins: [
          browserPluginFactory(),
          ssrDataPluginFactory(withLoaderCounter(loaders)),
        ],
      }),
    ],
  }),
).catch((error: unknown) => {
  console.error(error);
});
