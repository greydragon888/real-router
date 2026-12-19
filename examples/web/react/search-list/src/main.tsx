import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter } from "@real-router/core";
import { lifecyclePluginFactory } from "@real-router/lifecycle-plugin";
import { RouterProvider } from "@real-router/react";
import { searchSchemaPlugin } from "@real-router/search-schema-plugin";
import { createRoot } from "react-dom/client";

import { App } from "./App";
import { routerOptions, routes } from "./routes";

import "../../../../shared/styles.css";

const router = createRouter(routes, routerOptions);

router.usePlugin(
  browserPluginFactory(),
  searchSchemaPlugin({ mode: "development" }),
  lifecyclePluginFactory(),
);

await router.start();

const rootElement = document.querySelector("#root");

if (rootElement) {
  createRoot(rootElement).render(
    <RouterProvider router={router}>
      <App />
    </RouterProvider>,
  );
}
