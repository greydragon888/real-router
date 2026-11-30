import { hydrateRouter } from "@real-router/ssr-utils";
import {
  createFromReadableStream,
  getClientEntryUrl,
} from "@vitejs/plugin-rsc/ssr";
import { renderToReadableStream } from "react-dom/server.edge";
import { injectRSCPayload } from "rsc-html-stream/server";

import { App } from "./App";
import { createAppRouter } from "./router/createAppRouter";

import type { RscPayload } from "@real-router/rsc-server-plugin";
import type { ReactFormState } from "react-dom/client";

// `RscPayload<TReturn, TFormState>` from @real-router/rsc-server-plugin
// is the canonical Flight payload shape. Same type used in
// entry.rsc.tsx (producer), App.tsx + entry.browser.tsx (consumers).
type AppPayload = RscPayload<unknown, ReactFormState>;

interface RenderHTMLOptions {
  ssrState: string;
  statusCode: number;
  /** The request's `signal`: once it aborts, `onError` prints nothing. */
  signal: AbortSignal;
}

export async function renderHTML(
  rscStream: ReadableStream<Uint8Array>,
  { ssrState, statusCode, signal }: RenderHTMLOptions,
): Promise<Response> {
  const [flightForSsr, flightForBrowser] = rscStream.tee();
  const payload = createFromReadableStream<AppPayload>(flightForSsr);

  const router = createAppRouter();

  // Disposed in `finally`, so a shell render that rejects disposes of it too.
  try {
    await hydrateRouter(router, ssrState);

    const htmlStream = await renderToReadableStream(
      <App router={router} payload={payload} />,
      {
        bootstrapScriptContent: `window.__SSR_STATE__=${ssrState};`,
        bootstrapModules: [getClientEntryUrl()],
        onError(error: unknown) {
          // A client that disconnected cancels the stream, and React reports
          // the abort once per pending boundary — not an error of the render.
          if (signal.aborted) {
            return;
          }

          console.error(error);
        },
      },
    );

    const finalStream = htmlStream.pipeThrough(
      injectRSCPayload(flightForBrowser),
    );

    return new Response(finalStream, {
      status: statusCode,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  } finally {
    router.dispose();
  }
}
