import { UNKNOWN_ROUTE } from "@real-router/core";
import { RouterProvider } from "@real-router/react";
import {
  LoaderTimeout,
  createRequestScope,
  serializeRouterState,
  serializeState,
  withTimeout,
} from "@real-router/ssr-utils";
import { renderToString } from "react-dom/server";

import { createStore } from "../../../../../shared/store";
import { App } from "./App";
import { catalog } from "./catalog";
import { createAppRouter } from "./router/createAppRouter";
import { StoreProvider } from "./StoreProvider";

import type { Store } from "../../../../../shared/store";
import type { State } from "@real-router/core";
import type { RequestLike } from "@real-router/ssr-utils";

/** How long a request waits for its store before the page goes out without what is missing. */
export const STORE_BUDGET_MS = 1000;

/** Never started: each request runs on a clone of it, made by `createRequestScope`. */
const baseRouter = createAppRouter({ api: catalog });

export interface RenderResult {
  html: string;
  /** The router state and the store snapshot, as a `<script>` for the client entry. */
  state: string;
  statusCode: number;
}

async function waitForStore(store: Store, routeName: string): Promise<void> {
  try {
    await withTimeout(routeName, STORE_BUDGET_MS, () => store.settled());
  } catch (error) {
    // Past the budget the page goes out with what the store holds; the
    // browser loads the rest when the hooks run on hydration.
    if (!(error instanceof LoaderTimeout)) {
      throw error;
    }
  }
}

/**
 * Renders `url` for `request`, or resolves `undefined` when the request is
 * closed — when its `signal` aborts: the client went away, and a closed
 * request gets neither a page nor an error.
 */
export async function render(
  url: string,
  request: RequestLike,
): Promise<RenderResult | undefined> {
  // A store of the request's own: one shared by the requests would put one
  // request's data into another's snapshot.
  const store = createStore();
  const scope = createRequestScope(request, baseRouter, { store });

  try {
    let state: State;

    try {
      // `start()` commits the route and runs its `onNavigate` hook, which
      // starts the load into the store.
      state = await scope.router.start(url);
    } catch (error) {
      // Closed already: `start()` rejects with `CANCELLED`.
      if (request.signal.aborted) {
        return undefined;
      }

      throw error;
    }

    await waitForStore(store, state.name);

    // Closed while the store waited: the request's router is stopped, and
    // the page is not rendered.
    if (request.signal.aborted) {
      return undefined;
    }

    // One snapshot for what the page renders and what it carries for the
    // client's store, so the two cannot differ.
    const snapshot = store.snapshot();
    const html = renderToString(
      <StoreProvider store={store} serverSnapshot={snapshot}>
        <RouterProvider router={scope.router}>
          <App />
        </RouterProvider>
      </StoreProvider>,
    );

    return {
      html,
      state: `<script>window.__SSR_STATE__=${serializeRouterState(state)};window.__STORE_STATE__=${serializeState(snapshot)}</script>`,
      statusCode: state.name === UNKNOWN_ROUTE ? 404 : 200,
    };
  } finally {
    await scope.dispose();
  }
}
