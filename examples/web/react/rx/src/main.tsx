import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter } from "@real-router/core";
import { RouterProvider } from "@real-router/react";
import { createRoot } from "react-dom/client";

import { App } from "./App";
import { connectData } from "./data";
import { routerOptions, routes } from "./routes";
import { connectStreams } from "./streams";

import "../../../../shared/styles.css";

const router = createRouter(routes, routerOptions);

router.usePlugin(browserPluginFactory());

// Before start(), so the streams see it.
connectStreams(router, document);
connectData(router);

await router.start();

const rootElement = document.querySelector("#root");

if (rootElement) {
  createRoot(rootElement).render(
    <RouterProvider router={router}>
      <App />
    </RouterProvider>,
  );
}
