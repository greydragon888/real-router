import { browserPluginFactory } from "@real-router/browser-plugin";
import { RouterProvider } from "@real-router/react";
import { hydrateRouter } from "@real-router/ssr-utils";
import { useEffect } from "react";
import { hydrateRoot } from "react-dom/client";

import { createStore } from "../../../../../shared/store";
import { App } from "./App";
import { clientApi } from "./client-api";
import { createAppRouter } from "./router/createAppRouter";
import { StoreProvider } from "./StoreProvider";

import type { SerializedRouterState } from "@real-router/ssr-utils";

declare global {
  var __SSR_STATE__: SerializedRouterState | undefined;

  var __STORE_STATE__: Record<string, unknown> | undefined;
}

/**
 * Marks `<html data-hydrated>` once React has hydrated the page, so the e2e
 * tests know the handlers are attached. It renders nothing, so the server's
 * markup and the client's still match.
 */
function HydrationMarker(): null {
  useEffect(() => {
    document.documentElement.dataset.hydrated = "true";
  }, []);

  return null;
}

// The snapshot goes into the store before the router starts: the hooks that
// run on hydration find the server's data there and load only what the
// server did not send.
const serverSnapshot = globalThis.__STORE_STATE__ ?? {};
const store = createStore(serverSnapshot);
const router = createAppRouter({ api: clientApi, store });

router.usePlugin(browserPluginFactory());

const ssrState = globalThis.__SSR_STATE__;

await (ssrState ? hydrateRouter(router, ssrState) : router.start());

const rootElement = document.querySelector("#root");

if (rootElement) {
  hydrateRoot(
    rootElement,
    <StoreProvider store={store} serverSnapshot={serverSnapshot}>
      <RouterProvider router={router}>
        <App />
        <HydrationMarker />
      </RouterProvider>
    </StoreProvider>,
  );
}
