import { ssrDataPluginFactory } from "@real-router/ssr-data-plugin";
import {
  createRequestScope,
  serializeRouterState,
  type RequestLike,
} from "@real-router/ssr-utils";
import { RouterProvider } from "@real-router/vue";
import { HttpStatusProvider, createHttpStatusSink } from "@real-router/vue/ssr";
import { createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";

import App from "./App.vue";
import { trackView } from "./directives/track-view";
import { createAppRouter } from "./router/createAppRouter";
import { loaders } from "./router/loaders";
import { getMetaForState, type PageMeta } from "./router/meta";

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
  serializedData: string;
  statusCode: number;
  redirect: string | null;
  /** Pre-rendered <head> markup (title + meta tags + canonical + og).
   * Spliced into the <!--ssr-meta--> placeholder by server/index.ts. */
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

function renderHeadFor(meta: PageMeta): string {
  return [
    `<title>${escapeHtml(meta.title)}</title>`,
    `<meta name="description" content="${escapeHtml(meta.description)}" />`,
    `<link rel="canonical" href="${escapeHtml(meta.canonical)}" />`,
    `<meta property="og:title" content="${escapeHtml(meta.ogTitle)}" />`,
    `<meta property="og:description" content="${escapeHtml(meta.ogDescription)}" />`,
    `<meta property="og:url" content="${escapeHtml(meta.canonical)}" />`,
  ].join("\n    ");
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
  // `<HttpStatusCode :code="404"/>` which writes through `<HttpStatusProvider>`
  // into this sink during render. After `renderToString` completes we read
  // `sink.code ?? 200` and apply it to the response — render-time decision
  // (vs. inspecting `state.name === UNKNOWN_ROUTE` server-side).
  const httpStatusSink = createHttpStatusSink();

  try {
    const state = await scope.router.start(url);

    const app = createSSRApp({
      render: () =>
        h(
          HttpStatusProvider,
          { sink: httpStatusSink },
          {
            default: () =>
              h(
                RouterProvider,
                { router: scope.router },
                { default: () => h(App) },
              ),
          },
        ),
    });

    // Register the same directive used by the client app so SSR
    // template references resolve. Vue skips directive hooks during
    // SSR — the registration only prevents "Failed to resolve
    // directive" warnings while keeping zero server-side overhead.
    app.directive("track-view", trackView);

    const html = await renderToString(app);

    const statusCode = httpStatusSink.code ?? 200;

    const meta = getMetaForState({
      name: state.name,
      params: state.params,
      search: state.search,
    });

    return {
      html,
      serializedData: wrapInScript(serializeRouterState(state)),
      statusCode,
      redirect: null,
      head: renderHeadFor(meta),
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
        serializedData: "",
        statusCode: redirect.status ?? 302,
        redirect: redirect.target ?? "/",
        head: "",
      };
    }

    if (code === "LOADER_NOT_FOUND") {
      return {
        html: "",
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
      serializedData: "",
      statusCode: 500,
      redirect: null,
      head: "",
    };
  } finally {
    await scope.dispose();
  }
}
