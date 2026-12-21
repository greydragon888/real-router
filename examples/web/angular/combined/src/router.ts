import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter } from "@real-router/core";
import { lifecyclePluginFactory } from "@real-router/lifecycle-plugin";
import { loggerPluginFactory } from "@real-router/logger-plugin";
import { persistentParamsPluginFactory } from "@real-router/persistent-params-plugin";
import { preloadPluginFactory } from "@real-router/preload-plugin";
import { searchSchemaPlugin } from "@real-router/search-schema-plugin";
import { validationPlugin } from "@real-router/validation-plugin";

import { publicRoutes } from "./routes";

import type { AppDependencies } from "./types";

export const router = createRouter<AppDependencies>(publicRoutes, {
  defaultRoute: "home",
  allowNotFound: true,
  queryParams: { numberFormat: "auto" },
});

router.usePlugin(
  // Development only: an optimised `ng build` defines `ngDevMode` as false and
  // drops the plugin's code, which `isDevMode()` would leave in the bundle.
  (typeof ngDevMode === "undefined" || ngDevMode) && validationPlugin(),
  browserPluginFactory(),
  persistentParamsPluginFactory({ lang: "en" }),
  searchSchemaPlugin({ mode: "development" }),
  loggerPluginFactory(),
  lifecyclePluginFactory(),
  preloadPluginFactory(),
);
