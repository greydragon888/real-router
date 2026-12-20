import { ssrDataPluginFactory } from "@real-router/ssr-data-plugin";
import {
  createRequestScope,
  serializeRouterState,
  type RequestLike,
} from "@real-router/ssr-utils";
import { createHttpStatusSink } from "@real-router/svelte/ssr";
import { render } from "svelte/server";

import App from "./App.svelte";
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
  head: string;
  serializedData: string;
  statusCode: number;
  redirect: string | null;
  /** Pre-rendered body without going through the App template — used for typed loader errors that surface as plain-text HTTP responses. */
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

function wrapInScript(json: string): string {
  return `<script>window.__SSR_STATE__=${json}</script>`;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function renderErrorPage(message: string): string {
  return `<div data-testid="server-error"><h1>Server Error</h1><p>${escapeHtml(message)}</p></div>`;
}

export async function renderPage(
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
  // (mounted by `App.svelte` when given a sink prop) into this sink during
  // render. After `render()` completes we read `sink.code ?? 200` and apply
  // it to the response — render-time decision (vs. inspecting
  // `state.name === UNKNOWN_ROUTE` server-side).
  const httpStatusSink = createHttpStatusSink();

  try {
    const state = await scope.router.start(url);

    // Svelte 5 RenderOutput is PromiseLike — `await` covers both sync
    // (no top-level await/no <svelte:boundary pending>) and async paths.
    const { head, body } = await render(App, {
      props: { router: scope.router, httpStatusSink },
    });

    const statusCode = httpStatusSink.code ?? 200;

    return {
      html: body,
      head,
      serializedData: wrapInScript(serializeRouterState(state)),
      statusCode,
      redirect: null,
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
        head: "",
        serializedData: "",
        statusCode: 302,
        redirect: "/",
      };
    }

    if (code === "LOADER_REDIRECT") {
      const redirect = error as MaybeRedirect;

      return {
        html: "",
        head: "",
        serializedData: "",
        statusCode: redirect.status ?? 302,
        redirect: redirect.target ?? "/",
      };
    }

    if (code === "LOADER_NOT_FOUND") {
      return {
        html: "",
        head: "",
        serializedData: "",
        statusCode: 404,
        redirect: null,
        rawBody: "Not Found",
        contentType: "text/plain; charset=utf-8",
      };
    }

    if (code === "LOADER_TIMEOUT") {
      return {
        html: "",
        head: "",
        serializedData: "",
        statusCode: 504,
        redirect: null,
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
      head: "",
      serializedData: "",
      statusCode: 500,
      redirect: null,
    };
  } finally {
    await scope.dispose();
  }
}
