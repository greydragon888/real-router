import { RouterProvider } from "@real-router/solid";
import {
  HttpStatusProvider,
  createHttpStatusSink,
} from "@real-router/solid/ssr";
import { ssrDataPluginFactory } from "@real-router/ssr-data-plugin";
import {
  createRequestScope,
  serializeRouterState,
  type RequestLike,
} from "@real-router/ssr-utils";
import { generateHydrationScript, renderToStream } from "@solidjs/web";

import { App } from "./App";
import { createAppRouter } from "./router/createAppRouter";
import { loaders } from "./router/loaders";

import type { CurrentUser } from "./_known-users";

const baseRouter = createAppRouter();

interface RenderContext {
  currentUser: CurrentUser | null;
  /** The request: `createRequestScope` passes its `signal` to loaders as
   * the `abortSignal` dependency and stops the request router when it
   * aborts — when the client goes away. */
  req: RequestLike;
}

export interface RenderResult {
  html: string;
  hydrationScript: string;
  serializedData: string;
  statusCode: number;
  redirect: string | null;
  /** The <head> markup of the page (title + description), from `<AutoMeta />`.
   * Spliced into the <!--ssr-head--> placeholder by server/index.ts. */
  head: string;
  /** Pre-rendered body that bypasses the App template — used for typed
   * loader errors that surface as plain-text HTTP responses. */
  rawBody?: string;
  /** Optional Content-Type override for rawBody responses. */
  contentType?: string;
}

interface MaybeRedirect {
  code?: string;
  target?: string;
  status?: number;
}

interface MaybeError {
  code?: string;
}

function readErrorCode(error: unknown): string | undefined {
  return (error as MaybeError | null)?.code;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function wrapInScript(json: string): string {
  return `<script>window.__SSR_STATE__=${json}</script>`;
}

function renderErrorPage(message: string): string {
  return `<div data-testid="server-error"><h1>Server Error</h1><p>${escapeHtml(message)}</p></div>`;
}

export async function render(
  url: string,
  context: RenderContext,
): Promise<RenderResult | undefined> {
  // createRequestScope: cloneRouter with the request's `signal` as the
  // `abortSignal` dependency, a stop of the clone when that signal aborts, and
  // dispose — all in one. Explicit try/finally + await scope.dispose() is used
  // (instead of `await using`) so the example does not depend on how the
  // deployment toolchain lowers that syntax — see the `createRequestScope`
  // JSDoc in @real-router/ssr-utils.
  const scope = createRequestScope(context.req, baseRouter, {
    currentUser: context.currentUser,
  });

  scope.router.usePlugin(ssrDataPluginFactory(loaders));

  // Per-request HTTP status sink. The NotFound page mounts
  // `<HttpStatusCode code={404}/>` which writes through `<HttpStatusProvider>`
  // into this sink during render. Once the render is awaited we read
  // `sink.code ?? 200` and apply it to the response — render-time decision
  // (vs. inspecting `state.name === UNKNOWN_ROUTE` server-side).
  const httpStatusSink = createHttpStatusSink();

  try {
    const state = await scope.router.start(url);

    let head = "";

    // Awaited, `renderToStream` gives the whole HTML as one string, once
    // every <Loading> in the tree has its data. A page that waits for data in
    // one (e.g. /async-page) holds the response until then — useful for
    // CDN-cacheable async pages where you don't need progressive chunked
    // delivery. `../ssr-streaming/` sends the same render in chunks.
    const html = await renderToStream(
      () => (
        <HttpStatusProvider sink={httpStatusSink}>
          <RouterProvider router={scope.router}>
            <App />
          </RouterProvider>
        </HttpStatusProvider>
      ),
      {
        // What `<AutoMeta />` puts into the head: the document is this
        // server's own template, not a part of the render.
        onHead: (markup) => {
          head = markup;
        },
        // What an <Errored> has caught, too: in a production build nothing
        // else logs it, and the fallback gets a generic error in its place.
        onError: (error) => {
          console.error(error);
        },
      },
    );

    const statusCode = httpStatusSink.code ?? 200;

    return {
      html,
      hydrationScript: generateHydrationScript(),
      serializedData: wrapInScript(serializeRouterState(state)),
      statusCode,
      redirect: null,
      head,
    };
  } catch (error) {
    // The client went away: a closed request gets neither a page nor an
    // error. The sign is the request's aborted `signal`, not the code of
    // what `start()` or the render rejected with.
    if (context.req.signal.aborted) {
      return undefined;
    }

    const code = readErrorCode(error);

    if (code === "CANNOT_ACTIVATE") {
      return {
        html: "",
        hydrationScript: "",
        serializedData: "",
        statusCode: 302,
        redirect: "/",
        head: "",
      };
    }

    if (code === "LOADER_REDIRECT") {
      const redirect = error as MaybeRedirect;

      return {
        html: "",
        hydrationScript: "",
        serializedData: "",
        statusCode: redirect.status ?? 302,
        redirect: redirect.target ?? "/",
        head: "",
      };
    }

    if (code === "LOADER_NOT_FOUND") {
      return {
        html: "",
        hydrationScript: "",
        serializedData: "",
        statusCode: 404,
        redirect: null,
        head: "",
        rawBody: "Not Found",
        contentType: "text/plain; charset=utf-8",
      };
    }

    if (code === "LOADER_TIMEOUT") {
      return {
        html: "",
        hydrationScript: "",
        serializedData: "",
        statusCode: 504,
        redirect: null,
        head: "",
        rawBody: "Gateway Timeout",
        contentType: "text/plain; charset=utf-8",
      };
    }

    // The router logs nothing for an error this handler catches, so the
    // server's log gets it here.
    console.error(error);

    const message = error instanceof Error ? error.message : "Unknown error";

    return {
      html: renderErrorPage(message),
      hydrationScript: "",
      serializedData: "",
      statusCode: 500,
      redirect: null,
      head: "",
    };
  } finally {
    await scope.dispose();
  }
}
