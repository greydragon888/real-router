import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter } from "@real-router/core";
import { RouterProvider } from "@real-router/react";
import { createRoot } from "react-dom/client";

import { App } from "./App";
import { segmentData, segmentDataPluginFactory } from "./data";
import { routerOptions, routes } from "./routes";

import "../../../../shared/styles.css";

const router = createRouter(routes, routerOptions);

router.usePlugin(browserPluginFactory(), segmentDataPluginFactory(segmentData));

await router.start();

const rootElement = document.querySelector("#root");

if (rootElement) {
  createRoot(rootElement).render(
    <RouterProvider router={router}>
      <App />
    </RouterProvider>,
  );
}
