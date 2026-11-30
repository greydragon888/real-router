import { UNKNOWN_ROUTE } from "@real-router/core";
import { RouterProvider } from "@real-router/react";
import { ssrDataPluginFactory } from "@real-router/ssr-data-plugin";
import {
  getDeferBootstrapScript,
  injectDeferredScripts,
} from "@real-router/ssr-data-plugin/server";
import {
  createRequestScope,
  serializeRouterState,
  type RequestLike,
} from "@real-router/ssr-utils";
import { renderToReadableStream } from "react-dom/server";

import { App } from "./App";
import { createAppRouter } from "./router/createAppRouter";
import { loaders } from "./router/loaders";

const baseRouter = createAppRouter();

export interface RenderContext {
  req: RequestLike;
}

export interface RenderResult {
  /** Streaming HTML pipeline. Absent when a typed loader error
   * short-circuits to a plain-text response (see rawBody). */
  stream?: ReadableStream<Uint8Array>;
  ssrJson: string;
  statusCode: number;
  /** The request's `signal` — the pump loop breaks early when the client
   * goes away, without buffering the rest of the stream. */
  signal: AbortSignal;
  cleanup: () => Promise<void>;
  /** Pre-rendered body that bypasses the streaming pipeline — used
   * for typed loader errors (LoaderNotFound) that surface as
   * text/plain HTTP responses. */
  rawBody?: string;
  /** Optional Content-Type override for rawBody responses. */
  contentType?: string;
  /** Inline `<script>` that installs the `__rrDeferRegistry__` + `__rrDefer__`
   * functions before any settle script lands in the body. Empty string when
   * the route has no deferred promises. Server inserts in `<head>` via
   * `<!--defer-bootstrap-->` template substitution. */
  deferBootstrap: string;
}

interface MaybeError {
  code?: string;
}

function readErrorCode(error: unknown): string | undefined {
  return (error as MaybeError | null)?.code;
}

export async function render(
  url: string,
  context: RenderContext,
): Promise<RenderResult | undefined> {
  // createRequestScope: cloneRouter with the request's `signal` as the
  // `abortSignal` dependency, a stop of the clone when that signal aborts, and
  // dispose — all in one. Cannot use `await using` here — the cloned router
  // must outlive this function for the streaming pipeline; instead we hand
  // `cleanup` (alias of scope.dispose) back to the server.
  const scope = createRequestScope(context.req, baseRouter);

  scope.router.usePlugin(ssrDataPluginFactory(loaders));

  // The server gets `cleanup` only from a resolved render(), so a throw from
  // anything below is answered in the `catch`: it resolves with `cleanup` or
  // disposes of the scope itself.
  try {
    const state = await scope.router.start(url);
    const statusCode = state.name === UNKNOWN_ROUTE ? 404 : 200;

    // Strip live promises from the JSON state — they don't survive
    // serialization. The deferred KEYS list (`ssrDataDeferredKeys`) IS shipped
    // so the client-side plugin can reconstruct registry-backed promises after
    // hydration. The ssrDataDeferred Map values are recovered from the inline
    // <script>__rrDefer__("key", json)</script> tags injected by
    // `injectDeferredScripts` below.
    const ssrJson = serializeRouterState(state, {
      excludeContext: ["ssrDataDeferred"],
    });

    const reactStream = await renderToReadableStream(
      <RouterProvider router={scope.router}>
        <App />
      </RouterProvider>,
      {
        onError(error: unknown) {
          // A client that disconnected cancels the stream, and React reports
          // the abort once per pending boundary — not an error of the render.
          if (scope.signal.aborted) {
            return;
          }

          console.error("[ssr] render error:", error);
        },
      },
    );

    const deferredMap =
      (state.context as { ssrDataDeferred?: Record<string, Promise<unknown>> })
        .ssrDataDeferred ?? {};
    const hasDeferred = Object.keys(deferredMap).length > 0;

    // Bootstrap goes in <head> (template substitution) so React's hydration
    // sees the pristine #root subtree it expects. The settle scripts emitted
    // by injectDeferredScripts during the body stream are tolerated by React
    // the same way as its own runtime instrumentation (`$RC`, `$RV`, etc.).
    const stream = injectDeferredScripts(reactStream, deferredMap, {
      bootstrap: false,
    });

    const deferBootstrap = hasDeferred
      ? `<script>${getDeferBootstrapScript()}</script>`
      : "";

    return {
      stream,
      ssrJson,
      statusCode,
      signal: scope.signal,
      cleanup: () => scope.dispose(),
      deferBootstrap,
    };
  } catch (error) {
    // The client went away: a closed request gets neither a page nor an
    // error. The sign is the request's aborted `signal`, not the code of
    // what `start()` or the render rejected with.
    if (context.req.signal.aborted) {
      await scope.dispose();

      return undefined;
    }

    const code = readErrorCode(error);

    if (code === "LOADER_NOT_FOUND") {
      return {
        ssrJson: "{}",
        statusCode: 404,
        signal: scope.signal,
        cleanup: () => scope.dispose(),
        rawBody: "Not Found",
        contentType: "text/plain; charset=utf-8",
        deferBootstrap: "",
      };
    }

    await scope.dispose();

    throw error;
  }
}
