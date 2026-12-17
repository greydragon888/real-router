import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  AngularNodeAppEngine,
  createNodeRequestHandler,
  isMainModule,
} from "@angular/ssr/node";
import { UNKNOWN_ROUTE } from "@real-router/core";
import {
  getSsrDataMode,
  ssrDataPluginFactory,
} from "@real-router/ssr-data-plugin";
import {
  createRequestScope,
  serializeRouterState,
} from "@real-router/ssr-utils";
import express, { static as serveStatic } from "express";

import { createBaseRouter } from "./router/createBaseRouter";
import { loaders } from "./router/loaders";

const serverDistFolder = path.dirname(fileURLToPath(import.meta.url));
const browserDistFolder = path.resolve(serverDistFolder, "../browser");

export const app = express();
const angularApp = new AngularNodeAppEngine();
const baseRouter = createBaseRouter();

app.disable("x-powered-by");

app.use(
  serveStatic(browserDistFolder, {
    maxAge: "1y",
    index: false,
    redirect: false,
  }),
);

function escapeHtmlAttribute(value: string): string {
  return value.replaceAll('"', "&quot;");
}

/**
 * Mode-branching middleware. Resolves the per-route SSR mode via the same
 * `ssrDataPluginFactory` used inside the Angular app, then short-circuits
 * non-`"full"` modes by emitting shell HTML directly (no Angular bootstrap).
 * `"full"` requests fall through to the AngularNodeAppEngine middleware
 * below, which runs the canonical SSR pipeline.
 */
app.use((request, nodeResponse, next) => {
  const url = request.originalUrl;
  // createRequestScope clones the base router with the request's `signal`
  // as the `abortSignal` dependency — loaders read getDep("abortSignal") for
  // cooperative cancellation — and stops the clone when that signal aborts,
  // when the client goes away mid-render.
  const scope = createRequestScope(request, baseRouter);

  scope.router.usePlugin(ssrDataPluginFactory(loaders));

  scope.router
    .start(url)
    .then((state) => {
      if (state.name === UNKNOWN_ROUTE) {
        // Let Angular render the not-found component on its UNKNOWN_ROUTE pass.
        next();

        return;
      }

      const mode = getSsrDataMode(state);

      if (mode === "full") {
        next();

        return;
      }

      const json = serializeRouterState(state);
      const shell = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <base href="/" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>SSR Mixed Mode (Angular)</title>
  </head>
  <body>
    <div data-ssr-shell data-ssr-mode="${escapeHtmlAttribute(mode)}">SSR mode: ${mode}</div>
    <script>window.__SSR_STATE__=${json}</script>
  </body>
</html>`;

      nodeResponse
        .status(200)
        .set("Content-Type", "text/html; charset=utf-8")
        .send(shell);
    })
    .catch((error: unknown) => {
      // The client went away: a closed request gets neither a page nor an
      // error. The sign is the request's aborted `signal`, not the code of
      // what `start()` rejected with.
      if (request.signal.aborted) {
        return;
      }

      next(error);
    })
    .finally(() => {
      void scope.dispose();
    });
});

// Angular SSR middleware — only reached when mode === "full" (or for the
// not-found pass).
app.use((request, nodeResponse, next) => {
  angularApp
    .handle(request)
    .then(async (response) => {
      if (!response) {
        next();

        return;
      }

      response.headers.forEach((value, key) => {
        nodeResponse.setHeader(key, value);
      });

      nodeResponse.statusCode = response.status;
      // Read inside the chain: the client going away mid-render aborts the
      // body, and the `.catch` below takes that rejection.
      nodeResponse.end(new Uint8Array(await response.arrayBuffer()));
    })
    .catch((error: unknown) => {
      // A closed request logs no error: the client went away.
      if (request.signal.aborted) {
        return;
      }

      next(error);
    });
});

if (isMainModule(import.meta.url)) {
  const port = Number(process.env.PORT) || 4173;

  app.listen(port, () => {
    console.log(`Angular SSR (mixed mode): http://localhost:${port}`);
  });
}

export const requestHandler = createNodeRequestHandler(app);
