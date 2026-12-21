import { browserPluginFactory } from "@real-router/browser-plugin";
import { RouterProvider } from "@real-router/react";
import { createRoot } from "react-dom/client";

import { App } from "./App";
import { createAppRouter } from "./router";

import "../../../../shared/styles.css";

const { router, loader } = createAppRouter();

// After the features plugin: the start interceptor registered last runs
// first, so the browser plugin's reads the address and hands it to the
// features plugin's, which loads the feature the address is under.
router.usePlugin(browserPluginFactory());

await router.start();

const rootElement = document.querySelector("#root");

if (rootElement) {
  createRoot(rootElement).render(
    <RouterProvider router={router}>
      <App loader={loader} />
    </RouterProvider>,
  );
}
