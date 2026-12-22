import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter } from "@real-router/core";
import { lifecyclePluginFactory } from "@real-router/lifecycle-plugin";
import { loggerPluginFactory } from "@real-router/logger-plugin";
import { persistentParamsPluginFactory } from "@real-router/persistent-params-plugin";
import { preloadPluginFactory } from "@real-router/preload-plugin";
import { searchSchemaPlugin } from "@real-router/search-schema-plugin";
import { validationPlugin } from "@real-router/validation-plugin";
import { mount } from "svelte";

import App from "./App.svelte";
import { publicRoutes } from "./routes";

import type { AppDependencies } from "./types";
import "../../../../shared/styles.css";

const router = createRouter<AppDependencies>(publicRoutes, {
  defaultRoute: "home",
  allowNotFound: true,
  queryParams: { numberFormat: "auto" },
});

router.usePlugin(
  // Development only: `vite build` drops the plugin's code.
  import.meta.env.DEV && validationPlugin(),
  browserPluginFactory(),
  persistentParamsPluginFactory({ lang: "en" }),
  searchSchemaPlugin({ mode: "development" }),
  loggerPluginFactory(),
  lifecyclePluginFactory(),
  preloadPluginFactory(),
);

await router.start();

const rootElement = document.querySelector("#root");

if (rootElement) {
  mount(App, { target: rootElement, props: { router } });
}
