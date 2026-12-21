import { browserPluginFactory } from "@real-router/browser-plugin";
import { RouterProvider } from "@real-router/react";
import { createRoot } from "react-dom/client";

import { App } from "./App";
import { createAppRouter, startApp } from "./router";
import { titlePluginFactory } from "./title";

import "../../../../shared/styles.css";

const router = createAppRouter();

router.usePlugin(browserPluginFactory(), titlePluginFactory(document));

const startNotice = await startApp(router);

const rootElement = document.querySelector("#root");

if (rootElement) {
  createRoot(rootElement).render(
    <RouterProvider router={router}>
      <App startNotice={startNotice} />
    </RouterProvider>,
  );
}
