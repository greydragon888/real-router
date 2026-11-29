import path from "node:path";
import { fileURLToPath } from "node:url";

import express, { static as serveStatic } from "express";

import { expressToFetchRequest, streamResponseToExpress } from "./_helpers";
import { getCachePolicy } from "../src/router/cache-policies";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

// For /__rsc?route=/:path requests, the CACHE policy follows the
// underlying route, not the /__rsc URL itself. This helper extracts
// the route param so getCachePolicy() resolves the right rule.
function effectivePathForCache(originalUrl: string): string {
  const u = new URL(originalUrl, "http://localhost");

  if (u.pathname === "/__rsc") {
    return u.searchParams.get("route") ?? "/";
  }

  return originalUrl;
}

async function startServer(): Promise<void> {
  const app = express();

  app.disable("x-powered-by");

  app.use(serveStatic(path.resolve(root, "dist/client"), { index: false }));

  const rscModule = (await import(path.resolve(root, "dist/rsc/index.js"))) as {
    default: { fetch: (request: Request) => Promise<Response> };
  };

  app.all(/.*/, async (request_, expressResponse, next) => {
    try {
      // The Node request's own `signal` aborts when the client goes away,
      // and only then. The Web Request built from it hands it to the RSC
      // handler, whose createRequestScope stops the request router on it.
      const request = expressToFetchRequest(request_, request_.signal);
      const response = await rscModule.default.fetch(request);

      // A closed request: the client went away, and there is nothing to send.
      // Cancelling the body ends the HTML or Flight render that writes it.
      if (request_.signal.aborted) {
        await response.body?.cancel();

        return;
      }

      // Per-route Cache-Control on top of whatever the RSC handler
      // already set. Note: ETag is intentionally absent — both HTML
      // and Flight responses are streamed; buffering for hashing
      // would defeat streaming. See cache-policies.ts header.
      const cacheControl = getCachePolicy(
        effectivePathForCache(request_.originalUrl),
      );

      if (cacheControl && !response.headers.has("Cache-Control")) {
        response.headers.set("Cache-Control", cacheControl);
      }

      await streamResponseToExpress(response, expressResponse, request_.signal);
    } catch (error) {
      // A closed request logs no error: the client went away.
      if (request_.signal.aborted) {
        return;
      }

      next(error);
    }
  });

  const port = Number(process.env.PORT) || 3000;

  app.listen(port, () => {
    console.log(`[prod] http://localhost:${port}`);
  });
}

void startServer();
