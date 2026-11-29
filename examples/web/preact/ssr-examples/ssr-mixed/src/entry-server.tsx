import { UNKNOWN_ROUTE } from "@real-router/core";
import { RouterProvider } from "@real-router/preact";
import {
  getSsrDataMode,
  ssrDataPluginFactory,
} from "@real-router/ssr-data-plugin";
import {
  createRequestScope,
  serializeRouterState,
  type RequestLike,
} from "@real-router/ssr-utils";
import { renderToStringAsync } from "preact-render-to-string";

import { App } from "./App";
import { createAppRouter } from "./router/createAppRouter";
import { loaders } from "./router/loaders";

const baseRouter = createAppRouter();

export interface RenderContext {
  req: RequestLike;
}

export interface RenderResult {
  html: string;
  serializedData: string;
  statusCode: number;
}

function wrapInScript(json: string): string {
  return `<script>window.__SSR_STATE__=${json}</script>`;
}

/**
 * Render the app for the given URL, branching on per-route SSR mode.
 *
 * - `"full"` — `renderToStringAsync(<App/>)`, ship HTML + JSON.
 * - `"data-only"` — ship a minimal shell + JSON. Application reads
 *   `state.context.data` post-hydration to render the real UI.
 * - `"client-only"` — ship a minimal shell + JSON without `data`.
 *   Application detects mode and runs its own client-side fetch.
 */
export async function render(
  url: string,
  context: RenderContext,
): Promise<RenderResult | undefined> {
  const scope = createRequestScope(context.req, baseRouter);

  scope.router.usePlugin(ssrDataPluginFactory(loaders));

  try {
    const state = await scope.router.start(url);

    if (state.name === UNKNOWN_ROUTE) {
      return {
        html: '<div data-testid="not-found-shell">404</div>',
        serializedData: wrapInScript(serializeRouterState(state)),
        statusCode: 404,
      };
    }

    const mode = getSsrDataMode(state);
    const html =
      mode === "full"
        ? await renderToStringAsync(
            <RouterProvider router={scope.router}>
              <App />
            </RouterProvider>,
          )
        : `<div data-ssr-shell data-ssr-mode="${mode}">SSR mode: ${mode}</div>`;

    return {
      html,
      serializedData: wrapInScript(serializeRouterState(state)),
      statusCode: 200,
    };
  } catch (error) {
    // The client went away: a closed request gets neither a page nor an
    // error. The sign is the request's aborted `signal`, not the code of
    // what `start()` or the render rejected with.
    if (context.req.signal.aborted) {
      return undefined;
    }

    throw error;
  } finally {
    await scope.dispose();
  }
}
