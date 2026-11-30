import { UNKNOWN_ROUTE } from "@real-router/core";
import { ssrDataPluginFactory } from "@real-router/ssr-data-plugin";
import {
  createRequestScope,
  serializeRouterState,
  type RequestLike,
} from "@real-router/ssr-utils";
import { RouterProvider } from "@real-router/vue";
import { createSSRApp, h } from "vue";
import { renderToWebStream } from "vue/server-renderer";

import App from "./App.vue";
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

  // Critical-data resolution can throw typed loader errors.
  // LOADER_NOT_FOUND comes back as a RenderResult with rawBody +
  // cleanup: the server answers a plain-text 404 and disposes the
  // scope in its `finally`. The server gets `cleanup` only from a resolved
  // render(), so a throw from anything below is answered in the `catch`: it
  // resolves with `cleanup` or disposes of the scope itself.
  try {
    const state = await scope.router.start(url);
    const statusCode = state.name === UNKNOWN_ROUTE ? 404 : 200;
    const ssrJson = serializeRouterState(state);

    const app = createSSRApp({
      render: () =>
        h(RouterProvider, { router: scope.router }, { default: () => h(App) }),
    });

    const stream = renderToWebStream(app);

    return {
      stream,
      ssrJson,
      statusCode,
      signal: scope.signal,
      cleanup: () => scope.dispose(),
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
      };
    }

    // Unknown error — clean up before propagating so the express
    // middleware's catch handler doesn't have to know about cleanup.
    await scope.dispose();

    throw error;
  }
}
